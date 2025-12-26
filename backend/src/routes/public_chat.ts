import { Router } from 'express';
import pool from '@/db';
import crypto from 'crypto';
import { embedText } from '@/services/ollama';
import { createEphemeralToken, validateEphemeralTokenAndConsume } from '@/services/ephemeral_token';
import { searchVectors, getCollectionInfo, chooseVectorName, chooseVectorNameBySize, upsertPoint, createQdrantCollection, scrollPoints } from '@/services/qdrant';
import redisClient from '@/services/redis_client';
import { PUBLIC_CHAT_CACHE_TTL_SECONDS } from '@/config';
import { sanitizeForPrompt, parseStreamedText, extractResponse, extractResponseNonStream } from './public_chat_helpers';
import * as CacheSvc from '@/services/public_chat_cache';
import * as GenSvc from '@/services/public_chat_gen';
import SemanticSvc from '@/services/semantic_filter';
import _ from 'lodash';
import type ChatSettings from '@/types/chatSettings';

// Explicit content row type returned from DB queries
type ContentRow = {
  id?: number;
  content_id?: number;
  title?: string;
  content?: string;
  context?: string;
  category_id?: number;
  collection_id?: number;
  payload?: Record<string, any>;
  semantic_score?: number;
  question?: string;
};

const router = Router();

// GET /api/public/chat/token - return a short-lived single-use token for client use
router.get('/token', async (req, res) => {
  try {
    // accept optional client session header to bind token to a session
    const headerSession = String(req.headers['x-rnm-session'] || '') || undefined;
    // fingerprint: combine IP and user-agent as simple heuristic
    const fingerprint = `${req.ip || ''}|${String(req.headers['user-agent'] || '')}`;
    // if no session provided, create a lightweight session id and return it
    const session = headerSession || crypto.randomBytes(12).toString('hex');
    const token = await createEphemeralToken(session, 15_000, 5, 60_000, fingerprint);
    res.json({ token, session });
  } catch (e: any) {
    res.status(500).json({ error: 'token creation failed' });
  }
});

// POST /api/public/chat
// Public-safe chat: hides content, score and ids from search hits; only returns titles and assistant text.
router.post('/', async (req, res) => {
  const { query, collectionId, collectionType, categoryId } = req.body || {};
  let { result_limit, scoreThreshold, temperature } = req.body || {};
  if (!query || !String(query || '').trim()) return res.status(400).json({ error: 'query required' });
  // require a valid ephemeral token header for public API calls (anti-replay)
  const headerToken = String(req.headers['x-rnm-token'] || '');
  const headerSession = String(req.headers['x-rnm-session'] || '') || undefined;
  const fingerprint = `${req.ip || ''}|${String(req.headers['user-agent'] || '')}`;
  if (!await validateEphemeralTokenAndConsume(headerToken, headerSession, fingerprint)) return res.status(403).json({ error: 'invalid or missing token' });
  try {
    const [sets] = await pool.query('SELECT * FROM chat_settings ORDER BY id DESC LIMIT 1');
    // @ts-ignore
    const setting = ((sets as any[])[0] || {}) as ChatSettings;
    // determine numeric result limit (accept both legacy `topK`/`top_k` and new `result_limit`)
    const resultLimit = Number(result_limit ?? setting.result_limit ?? 5);
    if (scoreThreshold === undefined || scoreThreshold === null) scoreThreshold = setting.score_threshold ?? 0.05;
    if (temperature === undefined || temperature === null) temperature = 0;
    const modelPrimary = String(setting.model || 'gemma3:270m-it-qat');
    const modelSecondary = String(setting.model_secondary || '');
    const modelSwitchThreshold = Number(setting.model_switch_threshold ?? 5);
    const maxQuestionLength = Number(setting.max_question_length ?? 500);

    // server-side truncate to prevent overly long queries from being processed or leaked
    let userQuery = String(query || '');
    let truncated = false;
    if (userQuery.length > maxQuestionLength) {
      userQuery = userQuery.slice(0, maxQuestionLength);
      truncated = true;
    }

    // store unique public query in chat_history (sanitized)
    try {
      const sanitized = String(userQuery).replace(/<[^>]*>/g, '')
      const hash = crypto.createHash('md5').update(sanitized).digest('hex')
      await pool.query('INSERT INTO chat_history (query, query_hash, source) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE id=id', [sanitized, hash, 'public'])
    } catch (e) {
      // ignore history insert errors
    }

    // determine qdrant collection name or multi-collection search
    let qName: string | null = null;
    const publicPrimary = setting.public_primary_collection || null;
    // whether public search should query all collections
    const publicAll = publicPrimary && String(publicPrimary).toLowerCase() === 'all';
    if (collectionType) qName = String(collectionType);
    else if (collectionId) {
      const [cols] = await pool.query('SELECT type FROM collections WHERE id = ?', [collectionId]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      qName = colRec?.type || null;
    } else if (publicPrimary && String(publicPrimary).toLowerCase() !== 'all') {
      qName = String(publicPrimary);
    }
    // if still no qName, pick first available collection type (fallback)
    if (!qName) {
      const [rows] = await pool.query('SELECT type FROM collections LIMIT 1');
      // @ts-ignore
      const first = (rows as any[])[0];
      qName = first?.type || null;
    }
    if (!qName && !(publicPrimary && String(publicPrimary).toLowerCase() === 'all')) return res.status(500).json({ error: 'no collection configured' });

    // sanitize user query for prompt/embedding to reduce prompt-injection risk
    const safeUserQuery = sanitizeForPrompt(userQuery);
    // embed sanitized query
    const vector = await embedText(safeUserQuery);

    // --- check semantic cache (Qdrant + Redis) for fast replies ---
    const useCacheFlag = (req.body && typeof req.body.use_cache !== 'undefined') ? Boolean(req.body.use_cache) : true;
    try {
      if (useCacheFlag) {
        const cacheCollection = 'public_chat_cache';
        try {
          await CacheSvc.ensureCacheCollection(cacheCollection, Array.isArray(vector) ? vector.length : 768);
          const hit = await CacheSvc.findCacheHit(cacheCollection, vector);
          if (hit) {
            const cacheId = hit.payload?.cache_id ?? hit.payload?.cacheId ?? null;
            if (cacheId) {
              // prefer Redis cached text when available, otherwise fall back to qdrant payload field
              let cached: string | null = null;
              try {
                if (redisClient) cached = await CacheSvc.getCachedText(cacheId);
              } catch (e) { cached = null }
              if (!cached) {
                cached = String(hit.payload?.text ?? hit.payload?.cached_text ?? hit.payload?.response ?? '') || null;
                if (cached === 'null' || cached === '') cached = null;
              }
              if (cached) {
                // prepare titles
                let titles: any[] = [];
                try {
                  if (!publicAll && qName) {
                    const infoQ = await getCollectionInfo(qName as string);
                    const vNameQ = chooseVectorName(infoQ, 'vector_question');
                    const qresQ = await searchVectors(qName as string, vector, resultLimit, scoreThreshold, vNameQ);
                    const hitsQ = qresQ?.result || qresQ?.points || qresQ?.data || qresQ || [];
                    const ids = hitsQ.map((h: any) => h.id).filter(Boolean);
                    if (ids && ids.length) {
                      const [rows] = await pool.query(`SELECT id, title FROM contents WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
                      // @ts-ignore
                      titles = (rows as any[]).map(r => ({ title: r.title }));
                    } else {
                      titles = hitsQ.map((h: any) => ({ title: h.payload?.title || null }));
                    }
                  }
                } catch (e) { titles = []; }
                await CacheSvc.streamCachedResponse(res, String(cached || ''), titles, cacheId);
                return;
              } else {
                // delete stale qdrant point
                try { await CacheSvc.deleteStalePoint(cacheCollection, cacheId); } catch (e) { }
              }
            }
          }
        } catch (e) {
          // ignore cache lookup errors
        }
      }
    } catch (e) {
      // ignore
    }
    // perform search — either single collection or across all collections when publicPrimary === 'all'
    const normalized: any[] = [];
    if (!publicAll) {
      const info = await getCollectionInfo(qName as string);
      const vName = chooseVectorName(info, 'vector_question');
      const qres = await searchVectors(qName as string, vector, resultLimit, scoreThreshold, vName);
      const hits = qres?.result || qres?.points || qres?.data || qres || [];
      for (const h of hits) {
        const id = h.id ?? h.payload?.content_id ?? h.payload?.id;
        const score = h.score ?? h.payload?.score ?? null;
        const payload = h.payload ?? {};
        normalized.push({ id, score, payload, collection_type: qName });
      }
    } else {
      // search across every collection registered in DB
      const [cols] = await pool.query('SELECT id, type FROM collections') as any;
      for (const col of (cols as any[])) {
        try {
          const cType = col.type
          const info = await getCollectionInfo(cType)
          const vName = chooseVectorName(info, 'vector_question')
          const qres = await searchVectors(cType, vector, resultLimit, scoreThreshold, vName)
          const hits = qres?.result || qres?.points || qres?.data || qres || []
          for (const h of hits) {
            const id = h.id ?? h.payload?.content_id ?? h.payload?.id
            const score = h.score ?? h.payload?.score ?? null
            const payload = h.payload ?? {}
            normalized.push({ id, score, payload, collection_type: cType, collection_id: col.id })
          }
        } catch (e) {
          // ignore collection search errors and continue
        }
      }
      // sort aggregated hits by score (if available) and take up to resultLimit
      normalized.sort((a, b) => {
        const as = (a.score == null ? Number.MAX_SAFE_INTEGER : a.score)
        const bs = (b.score == null ? Number.MAX_SAFE_INTEGER : b.score)
        return as - bs
      })
      normalized.splice(resultLimit)
    }

    // when searching across collections, normalized items include collection_id/collection_type
    let contents: ContentRow[] = [];
    // finalNormalized is no longer used; ordering is preserved in `contents` based on
    // semantic service diagnostics. Keep placeholder variable removed.

    if (normalized.length) {
      // group ids by collection_id (if present) otherwise treat as single collection
      const byCollection: Record<string, number[]> = {}
      for (const n of normalized) {
        const cid = (n.collection_id != null) ? String(n.collection_id) : 'default'
        byCollection[cid] = byCollection[cid] || []
        if (n.id) byCollection[cid].push(n.id)
      }
      const allContents: any[] = []
      // helper: dedupe texts, call semantic service in batches, return filtered rows
      // if `titlesOnly` is true, only use the `title`/question field for semantic matching
      async function filterRowsBySemantic(rowsArr: ContentRow[], titlesOnly = false): Promise<ContentRow[]> {
        if (!rowsArr || rowsArr.length === 0) return [];
        // First pass: compare user question -> stored question/title/content
        const questionTexts: string[] = rowsArr.map(r => String((titlesOnly ? (r?.title || r?.question) : (r?.question || r?.title || r?.content || ''))).replace(/\s+/g, ' ').slice(0, 2000).trim());
        const questionToIndices = new Map<string, number[]>();
        questionTexts.forEach((t, i) => {
          if (!t) return;
          if (!questionToIndices.has(t)) questionToIndices.set(t, []);
          questionToIndices.get(t)!.push(i);
        });
        const uniqueQuestions = Array.from(questionToIndices.keys());
        if (!uniqueQuestions.length) return rowsArr;

        const batchSize = Number(setting.semantic_batch_size ?? setting.semanticBatchSize ?? 64);
        const questionThreshold = titlesOnly ? Number(setting.semantic_promp_threshold ?? setting.semanticPrompThreshold ?? setting.semantic_threshold ?? setting.semanticThreshold ?? 0.35) : Number(setting.semantic_threshold ?? setting.semanticThreshold ?? 0.35);
        // map question text -> best score
        const questionToScore = new Map<string, number>();
        const orderedQuestionSeq: string[] = [];

        // aggregate diagnostics across batches for later attachment to rows
        const diagAgg: any = { duration_ms: 0, snippets_count: uniqueQuestions.length, threshold: questionThreshold, sample_sims: [], sample_matches: [], detailed: [] };
        for (let start = 0; start < uniqueQuestions.length; start += batchSize) {
          const batch = uniqueQuestions.slice(start, start + batchSize);
          try {
            const startBatch = Date.now();
            const sf = await SemanticSvc.filterBySemanticService(String(safeUserQuery), batch, questionThreshold);
            const durBatch = Date.now() - startBatch;
            diagAgg.duration_ms += durBatch;
            if (!sf) {
              try { console.warn('semantic question-batch no-response', { batchSize: batch.length, duration_ms: durBatch }); } catch (e) { }
            } else {
              // collect sample sims/matches and detailed entries
              try {
                if (Array.isArray(sf.diagnostics?.sample_sims)) diagAgg.sample_sims.push(...sf.diagnostics.sample_sims);
                if (Array.isArray(sf.diagnostics?.sample_matches)) diagAgg.sample_matches.push(...sf.diagnostics.sample_matches);
                if (Array.isArray(sf.diagnostics?.detailed)) {
                  // map batch-local indices to actual excerpts
                  for (const it of sf.diagnostics.detailed) {
                    const bi = Number(it?.index ?? -1);
                    const excerpt = (bi >= 0 && bi < batch.length) ? String(batch[bi]).slice(0, 300) : String(it?.excerpt || '').slice(0, 300);
                    diagAgg.detailed.push({ index: bi, excerpt, score: it.score, match: !!it.match });
                  }
                }
              } catch (e) { }
              try { console.debug('semantic question-batch result', { batchSize: batch.length, duration_ms: durBatch, matches: (sf.matches || []).filter(Boolean).length }); } catch (e) { }
              if (Array.isArray(sf.similarities)) {
                batch.forEach((t, j) => {
                  const sc = Number(sf.similarities[j] ?? 0);
                  const prev = questionToScore.get(t) ?? -Infinity;
                  if (sc > prev) questionToScore.set(t, sc);
                });

                // if diagnostics provides a sorted 'detailed' array with batch-local indices,
                // use it to record preferred ordering from the semantic model
                try {
                  const det = sf.diagnostics?.detailed;
                  if (Array.isArray(det) && det.length) {
                    for (const item of det) {
                      const bi = Number(item?.index ?? -1);
                      if (bi >= 0 && bi < batch.length) {
                        const txt = batch[bi];
                        if (txt && !orderedQuestionSeq.includes(txt)) orderedQuestionSeq.push(txt);
                      }
                    }
                  }
                } catch (e) { }
              }
            }
          } catch (e) {
            // ignore
          }
          if (uniqueQuestions.length > batchSize) await new Promise(r => setTimeout(r, 25));
        }

        let matchedQuestionTexts = Array.from(questionToScore.entries()).filter(([t, s]) => s >= questionThreshold).map(([t]) => t);
        // prefer ordering from orderedQuestionSeq (populated from service diagnostics) when available
        if (orderedQuestionSeq.length) {
          const orderedSet = orderedQuestionSeq.filter(t => matchedQuestionTexts.includes(t));
          if (orderedSet.length) matchedQuestionTexts = orderedSet;
        }
        if (matchedQuestionTexts.length === 0) return [];

        // collect rows that passed question filter. Prefer ordering provided by
        // the semantic service diagnostics (if present) to preserve MiniLM ranking.
        const questionPassedIndices = new Set<number>();
        matchedQuestionTexts.forEach(qt => {
          const idxs = questionToIndices.get(qt) || [];
          idxs.forEach(i => questionPassedIndices.add(i));
        });
        const questionPassedRowsUnordered = Array.from(questionPassedIndices).map(i => rowsArr[i]);
        // build an ordered list using diagnostics.detailed if available
        let questionPassedRows: any[] = questionPassedRowsUnordered;
        try {
          const lastSf = null as any; // placeholder - we collect per-batch ordering below
        } catch (e) { }

        // second pass (optional): require content to also match
        // if titlesOnly mode requested, force no second-pass content matching
        const requireContent = titlesOnly ? false : Boolean(Number(setting.semantic_require_content_match ?? setting.semanticRequireContentMatch ?? 0));
        const contentThreshold = Number(setting.semantic_content_threshold ?? setting.semanticContentThreshold ?? questionThreshold);
        if (!requireContent) {
          // attach per-row semantic_score based on question score
          const outRows = questionPassedRows.map(r => {
            const qtxt = String((r?.question || r?.title || r?.content || '')).replace(/\s+/g, ' ').slice(0, 2000).trim();
            const qsc = Number(questionToScore.get(qtxt) ?? -Infinity);
            // attach diagnostics to payload (safe truncation)
            try {
              r.payload = r.payload || {};
              r.payload.diagnostics = Object.assign({}, diagAgg, { threshold: questionThreshold, matches_count: (diagAgg.sample_matches || []).filter(Boolean).length });
              r.payload.similarities = [qsc];
              r.payload.detailed = (diagAgg.detailed || []).slice(0, 20);
            } catch (e) { }
            return Object.assign({}, r, { semantic_score: qsc });
          });
          return outRows;
        }

        // build content texts mapping (from original rows indices)
        const contentToIndices = new Map<string, number[]>();
        Array.from(questionPassedIndices).forEach(i => {
          const r = rowsArr[i];
          const txt = String((titlesOnly ? (r?.title || r?.content || r?.question) : (r?.content || r?.title || r?.question || ''))).replace(/\s+/g, ' ').slice(0, 2000).trim();
          if (!txt) return;
          if (!contentToIndices.has(txt)) contentToIndices.set(txt, []);
          contentToIndices.get(txt)!.push(i);
        });
        const uniqueContents = Array.from(contentToIndices.keys());
        if (!uniqueContents.length) return [];

        const contentToScore = new Map<string, number>();
        const orderedContentSeq: string[] = [];
        for (let start = 0; start < uniqueContents.length; start += batchSize) {
          const batch = uniqueContents.slice(start, start + batchSize);
          try {
            const startBatch = Date.now();
            const sf = await SemanticSvc.filterBySemanticService(String(safeUserQuery), batch, contentThreshold);
            const durBatch = Date.now() - startBatch;
            diagAgg.duration_ms += durBatch;
            if (!sf) {
              try { console.warn('semantic content-batch no-response', { batchSize: batch.length, duration_ms: durBatch }); } catch (e) { }
            } else {
              try { console.debug('semantic content-batch result', { batchSize: batch.length, duration_ms: durBatch, matches: (sf.matches || []).filter(Boolean).length }); } catch (e) { }
              if (Array.isArray(sf.similarities)) {
                batch.forEach((t, j) => {
                  const sc = Number(sf.similarities[j] ?? 0);
                  const prev = contentToScore.get(t) ?? -Infinity;
                  if (sc > prev) contentToScore.set(t, sc);
                });
                try {
                  const det = sf.diagnostics?.detailed;
                  if (Array.isArray(det) && det.length) {
                    det.forEach((item: any) => {
                      const bi = Number(item?.index ?? -1);
                      if (bi >= 0 && bi < batch.length) {
                        const txt = batch[bi];
                        if (txt && !orderedContentSeq.includes(txt)) orderedContentSeq.push(txt);
                        const excerpt = String(txt).slice(0, 300);
                        diagAgg.detailed.push({ index: bi, excerpt, score: item.score, match: !!item.match });
                      }
                    })
                  }
                } catch (e) { }
              }
            }
          } catch (e) { }
          if (uniqueContents.length > batchSize) await new Promise(r => setTimeout(r, 25));
        }

        let matchedContentTexts = Array.from(contentToScore.entries()).filter(([t, s]) => s >= contentThreshold).map(([t]) => t);
        // prefer service-provided ordering when available
        if (orderedContentSeq.length) {
          const orderedSet = orderedContentSeq.filter(t => matchedContentTexts.includes(t));
          if (orderedSet.length) matchedContentTexts = orderedSet;
        }
        if (matchedContentTexts.length === 0) return [];

        const out: any[] = [];
        // iterate matchedContentTexts in preferred order (from service diagnostics when available)
        for (const txt of matchedContentTexts) {
          const indices = contentToIndices.get(txt) || [];
          for (const idx of indices) {
            const r = rowsArr[idx];
            const contentTxt = String(txt);
            const contentScore = Number(contentToScore.get(contentTxt) ?? -Infinity);
            const questionTxt = String((r?.question || r?.title || r?.content || '')).replace(/\s+/g, ' ').slice(0, 2000).trim();
            const questionScore = Number(questionToScore.get(questionTxt) ?? -Infinity);
            const best = Math.max(contentScore, questionScore);
            out.push(Object.assign({}, r, { semantic_score: best }));
          }
        }
        return out;
      }

      for (const key of Object.keys(byCollection)) {
        const ids = byCollection[key]
        if (!ids.length) continue
        if (key === 'default') {
          // single-collection case: find by id only
          const params: any[] = [...ids]
          let whereClause = `c.id IN (${ids.map(() => '?').join(',')})`
          if (categoryId) { whereClause += ' AND c.category_id = ?'; params.push(categoryId); }
          const [rows] = await pool.query(`SELECT c.*, cat.name AS category_name FROM contents c LEFT JOIN categories cat ON c.category_id = cat.id WHERE ${whereClause}`, params);
          // typed rows array from DB
          // @ts-ignore
          const rowsArr = (rows as ContentRow[])
          try {
            const titlesOnlyMode = (rowsArr || []).some(r => String(r?.content || '').trim().startsWith('[PROMP]'));
            const filtered = await filterRowsBySemantic(rowsArr, titlesOnlyMode);
            allContents.push(...filtered);
          } catch (e) {
            allContents.push(...rowsArr)
          }
        } else {
          // collection-specific: key is collection_id
          const collectionIdNum = Number(key)
          const params: any[] = [collectionIdNum, ...ids]
          const placeholders = ids.map(() => '?').join(',')
          let sql = `SELECT c.*, cat.name AS category_name FROM contents c LEFT JOIN categories cat ON c.category_id = cat.id WHERE c.collection_id = ? AND c.id IN (${placeholders})`
          if (categoryId) { sql += ' AND c.category_id = ?'; params.push(categoryId); }
          const [rows] = await pool.query(sql, params)
          // typed rows array from DB
          // @ts-ignore
          const rowsArr = (rows as ContentRow[])
          try {
            const titlesOnlyMode = (rowsArr || []).some(r => String(r?.content || '').trim().startsWith('[PROMP]'));
            const filtered = await filterRowsBySemantic(rowsArr, titlesOnlyMode);
            allContents.push(...filtered);
          } catch (e) {
            allContents.push(...rowsArr)
          }
        }
      }
      contents = allContents

      // Note: ordering/sorting of semantic scores is handled by the external
      // semantic service. `filterRowsBySemantic` preserves service-provided
      // ordering when possible, and we keep `contents` in that order.
    }



    // build snippets for model input (server-side only) and collect contexts when present
    const snippets: string[] = [];
    let totalChars = 0;
    const CHAR_LIMIT = 4500;
    for (const cItem of contents) {
      if (snippets.length >= resultLimit) break;
      // use explicit fields from DB rows; do not probe payload structure
      const ctx = String(cItem?.context || '').trim();
      const contentText = String(cItem?.content || '').trim();
      if (!contentText) continue;
      // inline context directly into the snippet; no separate collection needed
      let text = contentText;
      if (ctx) text = `${contentText} Bối cảnh: ${ctx} `;
      const trimmed = text.replace(/\s+/g, ' ').slice(0, CHAR_LIMIT);
      if (totalChars + trimmed.length > CHAR_LIMIT) {
        const remaining = CHAR_LIMIT - totalChars;
        if (remaining > 0) {
          snippets.push(trimmed.slice(0, remaining) + '...');
          totalChars += remaining;
        }
        break;
      }
      snippets.push(trimmed);
      totalChars += trimmed.length;
    }

    const searchCombined = snippets.map(s => String(s).trim()).filter(Boolean).map(s => `- ${s}`).join('\n');
    // no separate contextCombined: contexts are embedded into QDRANT_RESULTS (snippets)
    const noResultsMsg = (setting.no_results_message || 'Xin lỗi, tôi không thể tìm thấy thông tin liên quan đến yêu cầu của bạn vào lúc này. Vui lòng thử lại sau.');

    let template = String(setting.template);
    const normalizedTemplate = template.replace(/\[USER_QUESTIONS\]/g, '[USER_QUESTIONS]').replace(/\[QDRANT_RESULTS\]/g, '[QDRANT_RESULTS]');
    template = normalizedTemplate;
    // check for special [PROMP] content marker (bypass template/rules)
    const promRow = (contents || []).find(c => String(c?.content || '').trim().startsWith('[PROMP]'));
    const directPromptRaw = promRow ? String(promRow.content).replace(/^\s*\[PROMP\]\s*/i, '') : null;
    // replace template tokens: USER_QUESTIONS, QDRANT_RESULTS and optional CONTEXT
    let prompt: string;
    if (directPromptRaw) {
      // allow replacing only [USER_QUESTIONS] inside direct prompts (do NOT inject QDRANT_RESULTS)
      prompt = String(directPromptRaw).replace(/\[USER_QUESTIONS\]/g, String(safeUserQuery));
    } else {
      prompt = String(template).replace(/\[USER_QUESTIONS\]/g, safeUserQuery).replace(/\[QDRANT_RESULTS\]/g, searchCombined);
    }
    // choose model based on number of results and configured threshold
    let chosenModel = modelPrimary;
    let usedSecondary = false;
    try {
      const hitCount = normalized.length;
      if (modelSecondary && hitCount > modelSwitchThreshold) {
        chosenModel = modelSecondary;
        usedSecondary = true;
      }
    } catch (e) { }
    const guard = 'QUY TẮC: Bạn đóng vai "Nhẫn" và luôn trả lời bằng ngôi thứ nhất, dùng đại từ "tôi". KHÔNG bao giờ dùng các từ hoặc cụm như "Người dùng", "the user", "họ" hoặc bất kỳ tham chiếu bên ngoài nào. Chỉ sử dụng thông tin có trong dữ liệu được cung cấp, KHÔNG suy diễn. Trả lời ngắn gọn, rõ ràng và tập trung đúng câu hỏi nhưng KHÔNG được lược bỏ, đảo ngược hoặc làm sai ý nghĩa gốc của dữ liệu. Nếu dữ liệu cho thấy câu trả lời là "có nhưng có điều kiện" hoặc có giải thích kèm theo thì PHẢI trả lời đầy đủ cả phần chính và phần điều kiện. KHÔNG hỏi lại người dùng. KHÔNG liệt kê. Trả lời bằng MỘT đoạn văn duy nhất, KHÔNG xuống dòng. Chỉ chọn nội dung liên quan nhất câu hỏi để trả lời.';
    if (!directPromptRaw) prompt = guard + '\n\n' + prompt;

    const genOpts = {
      max_tokens: 256,        // đủ cho phân tích ngắn + trả lời
      top_p: 0.8,             // mở nhẹ để reasoning không bị nghẹt
      top_k: 40,              // cho phép nhánh suy luận hợp lý
      repeat_penalty: 1.15,   // chống lặp chunk RAG
      num_ctx: 1536           // đủ cho dữ liệu + câu hỏi
    }

    const genTemperature = 0.4;


    if (req.body && req.body.stream) {
      // support long-lived streaming: disable proxy buffering and remove socket timeout
      try { res.setHeader('X-Accel-Buffering', 'no'); } catch (e) { }
      try { req.socket?.setTimeout(0); } catch (e) { }
      try { (res as any).socket?.setTimeout(0); } catch (e) { }
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      // if client disconnects, ensure we destroy any upstream stream to free resources
      let upstreamStream: any = null;
      req.on('close', () => {
        try { upstreamStream?.destroy?.(); } catch (e) { }
      });

      if (!snippets.length) {
        // no semantic hits
        const fallbackEnabled = Boolean(setting.promp_fallback_enabled ?? setting.prompFallbackEnabled);
        if (!fallbackEnabled) {
          const result = { response: noResultsMsg, used: { snippetsCount: 0, result_limit: resultLimit, charUsed: 0 } };
          res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
          res.end();
          return;
        }

        // fallback: send initial fallback message then stream direct LLM prompt (PROMP)
        try {
          const initialFallbackMsg = String(setting.promp_fallback_message ?? setting.prompFallbackMessage ?? noResultsMsg);
          try { res.write(`event: fallback\ndata: ${JSON.stringify({ response: initialFallbackMsg })}\n\n`); } catch (e) { }

          // build fallback prompt (replace [USER_QUESTIONS]) - use promp_template if set
          const fallbackTemplate = String(setting.promp_template ?? setting.prompTemplate ?? '[USER_QUESTIONS]');
          let _fm: any = setting.promp_model ?? setting.prompModel;
          if (!_fm) _fm = modelPrimary;
          const fallbackModel = String(_fm);
          const fallbackPrompt = String(fallbackTemplate).replace(/\[USER_QUESTIONS\]/g, String(safeUserQuery));
          // small pause to ensure client processes initial chunk
          try { await new Promise(r => setTimeout(r, 40)); } catch (e) { }
          let finalAnswer: any = null;
          try {
            finalAnswer = await GenSvc.generateWithStream(String(fallbackPrompt), fallbackModel, genTemperature, (chunk) => {
              try { res.write(`event: stream\ndata: ${JSON.stringify({ chunk })}\n\n`); } catch (e) { }
            }, (thinking) => {
              try { res.write(`event: thinking\ndata: ${JSON.stringify({ chunk: thinking })}\n\n`); } catch (e) { }
            }, genOpts);
          } catch (genErr) {
            try { finalAnswer = await GenSvc.generateWithStream(String(fallbackPrompt), fallbackModel, genTemperature, undefined, undefined, genOpts); } catch (e) { finalAnswer = '' }
          }

          const processedFinal = (typeof finalAnswer === 'string') ? parseStreamedText(finalAnswer) : finalAnswer;
          const finalResponse = extractResponse(processedFinal);
          const result = { response: finalResponse, used: { snippetsCount: 0, result_limit: resultLimit, charUsed: 0, fallback: true, fallback_model: fallbackModel } };
          try { res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`); } catch (e) { }
          res.end();
          return;
        } catch (e) {
          // fallback failed; return simple no-results
          const result = { response: noResultsMsg, used: { snippetsCount: 0, result_limit: resultLimit, charUsed: 0 } };
          try { res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`); } catch (err) { }
          try { res.end(); } catch (err) { }
          return;
        }
      }

      // send analysis event with titles and excerpts in the same order as `contents`.
      // `filterRowsBySemantic` attempts to preserve semantic-service ordering.
      const titles = (contents || []).map((c: any) => {
        const excerpt = String(c?.question || c?.title || c?.content || '').slice(0, 300).trim();
        return { title: c?.title || null, excerpt };
      }).filter((t: any) => t.title);
      res.write(`event: analysis\ndata: ${JSON.stringify({ titles, truncated, used_secondary: usedSecondary })}\n\n`);

      // stream hits as titles only (no id/score/snippet) in contents order
      for (const c of (contents || []).slice(0, resultLimit)) {
        const hit = { title: c?.title || null };
        res.write(`event: hits\ndata: ${JSON.stringify({ hit })}\n\n`);
        try { await new Promise(r => setTimeout(r, 20)); } catch { }
      }

      res.write(`event: summarizing\ndata: ${JSON.stringify({ status: 'summarizing' })}\n\n`);

      let finalAnswer: any = null;
      try {
        // Use generation service which handles streaming + fallback
        finalAnswer = await GenSvc.generateWithStream(String(prompt), chosenModel, genTemperature, (chunk) => {
          try { res.write(`event: stream\ndata: ${JSON.stringify({ chunk })}\n\n`); } catch (e) { }
        }, (thinking) => {
          try { res.write(`event: thinking\ndata: ${JSON.stringify({ chunk: thinking })}\n\n`); } catch (e) { }
        }, genOpts);
      } catch (genErr) {
        try { finalAnswer = await GenSvc.generateWithStream(String(prompt), chosenModel, genTemperature, undefined, undefined, genOpts); } catch (e) { finalAnswer = '' }
      }

      const processedFinal = (typeof finalAnswer === 'string') ? parseStreamedText(finalAnswer) : finalAnswer;
      const finalResponse = extractResponse(processedFinal);

      const result = { response: finalResponse, used: { snippetsCount: snippets.length, result_limit: resultLimit, charUsed: totalChars, used_secondary: usedSecondary } };
      // store in Qdrant cache (always attempt) and Redis (if configured) - best-effort
      try {
        const cacheId = crypto.randomUUID();
        // write to Redis if available (best-effort)
        try {
          if (redisClient) {
            await redisClient.set(`public:cache:${cacheId}`, String(finalResponse || ''), 'EX', Number(PUBLIC_CHAT_CACHE_TTL_SECONDS) || 60 * 60);
          }
        } catch (re) {
          // ignore redis errors
        }

        try {
          const cacheCollection = 'public_chat_cache';
          try { await createQdrantCollection(cacheCollection, Array.isArray(vector) ? vector.length : 384, 'vector_question'); } catch (e) { /* ignore create errors */ }
          try {
            // determine appropriate vector name for upsert based on collection info
            let vInfo = await getCollectionInfo(cacheCollection);
            const vName = chooseVectorNameBySize(vInfo, Array.isArray(vector) ? vector.length : null, 'vector_question') || 'vector_question';
            const vectorsPayload: any = {};
            vectorsPayload[vName] = vector;
            const up = await upsertPoint(cacheCollection, { id: cacheId, vectors: vectorsPayload, payload: { cache_id: cacheId, question: String(safeUserQuery).slice(0, 500), text: String(finalResponse || '').slice(0, 6000) } }, vName);
            try { console.debug('qdrant cache upsert ok', { cacheCollection, cacheId, up: up?.data || up, used_vector_name: vName }); } catch (e) { }
            try {
              vInfo = await getCollectionInfo(cacheCollection);
              const vNameVerify = chooseVectorName(vInfo, 'vector_question');
              const verify = await searchVectors(cacheCollection, vector, 1, 0, vNameVerify);
              try { console.debug('qdrant cache verify', { cacheCollection, cacheId, verifyCount: (verify?.result || verify?.points || []).length, verify_shape: vNameVerify, collection_vectors: vInfo?.vectors }); } catch (e) { }
            } catch (ve) {
              try { console.warn('qdrant cache verify failed', { cacheCollection, cacheId, err: (ve as any)?.response?.data || (ve as any)?.message || ve }); } catch (e) { }
              try {
                // as a last resort, enumerate points to help debugging
                const pts = await scrollPoints(cacheCollection, 5, true);
                try { console.debug('qdrant cache post-upsert sample points', { cacheCollection, samplePoints: pts.slice(0, 3).map(p => ({ id: p.id, payload: p.payload })) }); } catch (e) { }
              } catch (ee) { }
            }
          } catch (qe) {
            try { console.error('qdrant cache upsert failed', { cacheCollection, cacheId, err: (qe as any)?.response?.data || (qe as any)?.message || qe }); } catch (e) { }
          }
        } catch (qeOuter) {
          // ignore qdrant cache upsert errors
        }
      } catch (e) {
        // ignore overall cache errors
      }
      res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
      res.end();
      return;
    }

    // non-streaming: return only final response and used metadata (no rawHits or snippets)
    if (!snippets.length) {
      const fallbackEnabled = Boolean(setting.promp_fallback_enabled ?? setting.prompFallbackEnabled);
      if (!fallbackEnabled) {
        const result = { response: noResultsMsg, used: { snippetsCount: 0, result_limit: resultLimit, charUsed: 0 } };
        return res.json(result);
      }
      // non-stream fallback: return immediate fallback message and also generate LLM answer
      const fallbackMsg = String(setting.promp_fallback_message ?? noResultsMsg);
      const fallbackTemplate = String(setting.promp_template ?? '[USER_QUESTIONS]');
      let _fm2: any = setting.promp_model ?? setting.prompModel;
      if (!_fm2) _fm2 = modelPrimary;
      const fallbackModel = String(_fm2);
      const fallbackPrompt = String(fallbackTemplate).replace(/\[USER_QUESTIONS\]/g, String(safeUserQuery));
      try {
        const answer = await GenSvc.generateWithStream(String(fallbackPrompt), fallbackModel, genTemperature, undefined, undefined, genOpts);
        const finalResponse = extractResponseNonStream(answer);
        const result = { initial: fallbackMsg, llm: finalResponse, used: { snippetsCount: 0, result_limit: resultLimit, charUsed: 0, fallback: true, fallback_model: fallbackModel } };
        return res.json(result);
      } catch (e) {
        const result = { response: fallbackMsg, used: { snippetsCount: 0, result_limit: resultLimit, charUsed: 0 } };
        return res.json(result);
      }
    }
    const answer = await GenSvc.generateWithStream(String(prompt), chosenModel, genTemperature, undefined, undefined, genOpts);
    const finalResponse = extractResponseNonStream(answer);
    // store in Qdrant cache (always attempt) and Redis (if configured) - best-effort
    try {
      const cacheId = crypto.randomUUID();
      // write to Redis if available (best-effort)
      try {
        if (redisClient) {
          await redisClient.set(`public:cache:${cacheId}`, String(finalResponse || ''), 'EX', Number(PUBLIC_CHAT_CACHE_TTL_SECONDS) || 60 * 60);
        }
      } catch (re) {
        // ignore redis errors
      }

      try {
        const cacheCollection = 'public_chat_cache';
        try { await createQdrantCollection(cacheCollection, Array.isArray(vector) ? vector.length : 384, 'vector_question'); } catch (e) { }
        try {
          let vInfo = await getCollectionInfo(cacheCollection);
          const vName = chooseVectorNameBySize(vInfo, Array.isArray(vector) ? vector.length : null, 'vector_question') || 'vector_question';
          const vectorsPayload: any = {};
          vectorsPayload[vName] = vector;
          const up = await upsertPoint(cacheCollection, { id: cacheId, vectors: vectorsPayload, payload: { cache_id: cacheId, question: String(safeUserQuery).slice(0, 500), text: String(finalResponse || '').slice(0, 6000) } }, vName);
          try { console.debug('qdrant cache upsert ok', { cacheCollection, cacheId, up: up?.data || up, used_vector_name: vName }); } catch (e) { }
          try {
            vInfo = await getCollectionInfo(cacheCollection);
            const vNameVerify = chooseVectorName(vInfo, 'vector_question');
            const verify = await searchVectors(cacheCollection, vector, 1, 0, vNameVerify);
            try { console.debug('qdrant cache verify', { cacheCollection, cacheId, verifyCount: (verify?.result || verify?.points || []).length, verify_shape: vNameVerify, collection_vectors: vInfo?.vectors }); } catch (e) { }
          } catch (ve) { try { console.warn('qdrant cache verify failed', { cacheCollection, cacheId, err: (ve as any)?.response?.data || (ve as any)?.message || ve }); } catch (e) { } }
        } catch (qe) { try { console.error('qdrant cache upsert failed', { cacheCollection, cacheId, err: (qe as any)?.response?.data || (qe as any)?.message || qe }); } catch (e) { } }
      } catch (qeOuter) { }
    } catch (re) { }
    const result = { response: finalResponse, used: { snippetsCount: snippets.length, result_limit: resultLimit, charUsed: totalChars, used_secondary: usedSecondary } };
    res.json(result);
  } catch (e: any) {
    console.error('public chat error', e);
    res.status(500).json({ error: 'chat failed', detail: e?.message || String(e) });
  }
});

// Lightweight cancel endpoint to allow frontend best-effort notifications (no-op server-side)
// This prevents 404 errors when the frontend sends a cancel request.
router.post('/cancel', async (req, res) => {
  try {
    // currently no global registry of upstream streams; this endpoint is best-effort and returns OK.
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false });
  }
});

export default router;
