import { Router } from 'express';
import pool from '@/db';
import crypto from 'crypto';
import { embedText } from '@/services/ollama';
import { createEphemeralToken, validateEphemeralTokenAndConsume } from '@/services/ephemeral_token';
import { searchVectors, getCollectionInfo, chooseVectorName, upsertPoint, createQdrantCollection } from '@/services/qdrant';
import redisClient from '@/services/redis_client';
import { generateText } from '@/services/ollama_gen';
import axios from 'axios';
import { OLLAMA_HOST, PUBLIC_CHAT_CACHE_TTL_SECONDS, PUBLIC_CHAT_CACHE_CHUNK_SIZE, PUBLIC_CHAT_CACHE_CHUNK_DELAY_MS, PUBLIC_CHAT_CACHE_MIN_SCORE } from '@/config';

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
  } catch (e:any) {
    res.status(500).json({ error: 'token creation failed' });
  }
});

// POST /api/public/chat
// Public-safe chat: hides content, score and ids from search hits; only returns titles and assistant text.
router.post('/', async (req, res) => {
  const { query, collectionId, collectionType, categoryId } = req.body || {};
  let { topK, scoreThreshold, temperature } = req.body || {};
  if (!query || !String(query || '').trim()) return res.status(400).json({ error: 'query required' });
  // require a valid ephemeral token header for public API calls (anti-replay)
  const headerToken = String(req.headers['x-rnm-token'] || '');
  const headerSession = String(req.headers['x-rnm-session'] || '') || undefined;
  const fingerprint = `${req.ip || ''}|${String(req.headers['user-agent'] || '')}`;
  if (!await validateEphemeralTokenAndConsume(headerToken, headerSession, fingerprint)) return res.status(403).json({ error: 'invalid or missing token' });
  try {
    const [sets] = await pool.query('SELECT * FROM chat_settings ORDER BY id DESC LIMIT 1');
    // @ts-ignore
    const setting = (sets as any[])[0] || {};
    if (!topK) topK = setting.top_k || 5;
    if (scoreThreshold === undefined || scoreThreshold === null) scoreThreshold = setting.score_threshold ?? 0.05;
    if (temperature === undefined || temperature === null) temperature = 0;
    const modelPrimary = String(setting.model || 'gemma3:270m-it-qat');
    const modelSecondary = String(setting.model_secondary || setting.modelSecondary || setting.model_two || '');
    const modelSwitchThreshold = Number(setting.model_switch_threshold ?? setting.modelSwitchThreshold ?? 5);
    const maxQuestionLength = Number(setting.max_question_length ?? setting.maxQuestionLength ?? 500);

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
    const publicPrimary = setting.public_primary_collection || setting.publicPrimaryCollection || null;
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
    function sanitizeForPrompt(s: any){
      try{
        return String(s || '')
          .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
          .replace(/<[^>]*>/g, '')
          .replace(/[\u0000-\u001F\u007F]+/g, '')
          .trim();
      }catch{ return String(s || '') }
    }
    const safeUserQuery = sanitizeForPrompt(userQuery);
    // embed sanitized query
    const vector = await embedText(safeUserQuery);

    // --- check semantic cache (Qdrant + Redis) for fast replies ---
    try {
      if (redisClient) {
        const cacheCollection = 'public_chat_cache';
        try {
            // ensure cache collection exists (best-effort) so search won't fail with 404
            try { await createQdrantCollection(cacheCollection, Array.isArray(vector) ? vector.length : 768, 'vector_text'); } catch (e) { /* ignore */ }
            const info = await getCollectionInfo(cacheCollection);
            const vName = chooseVectorName(info, 'vector_text');
            const qres = await searchVectors(cacheCollection, vector, 1, Number(PUBLIC_CHAT_CACHE_MIN_SCORE) || 0.8, vName);
            const hits = qres?.result || qres?.points || qres?.data || qres || [];
            // require a strictly greater similarity than the configured minimum to accept cached response
            const acceptedHit = (hits && hits.length) ? hits[0] : null;
            if (acceptedHit) {
              const scoreVal = (typeof acceptedHit.score === 'number') ? acceptedHit.score : (acceptedHit.payload?.score ?? acceptedHit.payload?.vector_score ?? null);
              if (typeof scoreVal === 'number') {
                if (!(scoreVal > Number(PUBLIC_CHAT_CACHE_MIN_SCORE))) {
                  // treat as no cache hit
                  // continue to perform live search later
                  // skip cached-response fast path
                  // (do nothing here)
                } else {
                  // proceed with cache flow using this hit
                }
              }
            }
          if (hits && hits.length) {
            const hit = hits[0];
            const cacheId = hit.payload?.cache_id ?? hit.payload?.cacheId ?? null;
            if (cacheId) {
              const cached = await redisClient.get(`public:cache:${cacheId}`);
              if (cached) {
                // fast path: return cached response — fetch titles from the relevant collections
                // and simulate streaming so frontend sees analysis/hits/summarizing/stream events
                let titles: any[] = [];
                try {
                  if (!publicAll && qName) {
                    try {
                      const infoQ = await getCollectionInfo(qName as string);
                      const vNameQ = chooseVectorName(infoQ, 'vector_text');
                      const qresQ = await searchVectors(qName as string, vector, Number(topK) || 5, scoreThreshold, vNameQ);
                      const hitsQ = qresQ?.result || qresQ?.points || qresQ?.data || qresQ || [];
                      const ids = hitsQ.map((h:any)=>h.id).filter(Boolean);
                      if (ids && ids.length) {
                        const [rows] = await pool.query(`SELECT id, title FROM contents WHERE id IN (${ids.map(()=>'?').join(',')})`, ids);
                        // @ts-ignore
                        titles = (rows as any[]).map(r => ({ title: r.title }));
                      } else {
                        titles = hitsQ.map((h:any)=>({ title: h.payload?.title || null }));
                      }
                    } catch (e) {
                      titles = [];
                    }
                  } else {
                    // publicAll case: best-effort use payload titles from cache search hit
                    titles = [];
                  }
                } catch (e) { titles = []; }
                // force simulate stream for cached responses so UI sees streaming events
                const wantStream = true;
                if (wantStream) {
                  try { res.setHeader('X-Accel-Buffering', 'no'); } catch (e) {}
                  try { req.socket?.setTimeout(0); } catch (e) {}
                  try { (res as any).socket?.setTimeout(0); } catch (e) {}
                  res.setHeader('Content-Type', 'text/event-stream');
                  res.setHeader('Cache-Control', 'no-cache');
                  res.setHeader('Connection', 'keep-alive');
                  res.flushHeaders?.();

                  // analysis event (cached) — include discovered titles
                  res.write(`event: analysis\ndata: ${JSON.stringify({ titles: titles || [], cached: true, cache_id: cacheId })}\n\n`);
                  // summarizing event
                  res.write(`event: summarizing\ndata: ${JSON.stringify({ status: 'summarizing', cached: true })}\n\n`);
                  // stream cached response in small chunks to simulate streaming
                  const text = String(cached || '');
                  const CHUNK = Number(PUBLIC_CHAT_CACHE_CHUNK_SIZE) || 256;
                  const DELAY = Number(PUBLIC_CHAT_CACHE_CHUNK_DELAY_MS) || 15;
                  for (let i = 0; i < text.length; i += CHUNK) {
                    const part = text.slice(i, i + CHUNK);
                    try { res.write(`event: stream\ndata: ${JSON.stringify({ chunk: part })}\n\n`) } catch (e) {}
                    // small pause to simulate streaming
                    // eslint-disable-next-line no-await-in-loop
                    await new Promise(r => setTimeout(r, DELAY));
                  }
                  // done
                  const result = { response: text, used: { cached: true, cache_id: cacheId } };
                  res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
                  res.end();
                  return;
                } else {
                  return res.json({ response: cached, used: { cached: true, cache_id: cacheId } });
                }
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
    const publicAll = publicPrimary && String(publicPrimary).toLowerCase() === 'all';
    if (!publicAll) {
      const info = await getCollectionInfo(qName as string);
      const vName = chooseVectorName(info, 'vector_text');
      const qres = await searchVectors(qName as string, vector, Number(topK) || 5, scoreThreshold, vName);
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
          const vName = chooseVectorName(info, 'vector_text')
          const qres = await searchVectors(cType, vector, Number(topK) || 5, scoreThreshold, vName)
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
      // sort aggregated hits by score (if available) and take topK
      normalized.sort((a,b) => {
        const as = (a.score == null ? Number.MAX_SAFE_INTEGER : a.score)
        const bs = (b.score == null ? Number.MAX_SAFE_INTEGER : b.score)
        return as - bs
      })
      normalized.splice(Number(topK) || 5)
    }

    // when searching across collections, normalized items include collection_id/collection_type
    let contents: any[] = [];
    if (normalized.length) {
      // group ids by collection_id (if present) otherwise treat as single collection
      const byCollection: Record<string, number[]> = {}
      const defaultCollectionId = null
      for (const n of normalized) {
        const cid = (n.collection_id != null) ? String(n.collection_id) : 'default'
        byCollection[cid] = byCollection[cid] || []
        if (n.id) byCollection[cid].push(n.id)
      }
      const allContents: any[] = []
      for (const key of Object.keys(byCollection)) {
        const ids = byCollection[key]
        if (!ids.length) continue
        if (key === 'default') {
          // single-collection case: find by id only
          const params: any[] = [...ids]
          let whereClause = `c.id IN (${ids.map(()=>'?').join(',')})`
          if (categoryId) { whereClause += ' AND c.category_id = ?'; params.push(categoryId); }
          const [rows] = await pool.query(`SELECT c.*, cat.name AS category_name FROM contents c LEFT JOIN categories cat ON c.category_id = cat.id WHERE ${whereClause}`, params);
          // @ts-ignore
          allContents.push(...(rows as any[]))
        } else {
          // collection-specific: key is collection_id
          const collectionIdNum = Number(key)
          const params: any[] = [collectionIdNum, ...ids]
          const placeholders = ids.map(()=>'?').join(',')
          let sql = `SELECT c.*, cat.name AS category_name FROM contents c LEFT JOIN categories cat ON c.category_id = cat.id WHERE c.collection_id = ? AND c.id IN (${placeholders})`
          if (categoryId) { sql += ' AND c.category_id = ?'; params.push(categoryId); }
          const [rows] = await pool.query(sql, params)
          // @ts-ignore
          allContents.push(...(rows as any[]))
        }
      }
      contents = allContents
    }

    // build snippets for model input (server-side only) but do not expose them to client
    const snippets: string[] = [];
    let totalChars = 0;
    const CHAR_LIMIT = 9500;
    for (const n of normalized) {
      if (snippets.length >= topK) break;
      const c = contents.find((x:any)=>x.id === n.id);
      const text = (c?.content || n.payload?.text || n.payload?.description || n.payload?.vector_text || '').toString().trim();
      if (!text) continue;
      const trimmed = text.replace(/\s+/g,' ').slice(0, CHAR_LIMIT);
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
    const noResultsMsg = (setting.no_results_message || setting.noResultsMessage || 'Xin lỗi, tôi không thể tìm thấy thông tin liên quan đến yêu cầu của bạn vào lúc này. Vui lòng thử lại sau.');

    let template = String(setting.template || 'Bạn là một trợ lý...\n\nCâu hỏi: [USER_QUESTIONS]\nKết quả tìm kiếm:\n[QDRANT_RESULTS]');
    const normalizedTemplate = template.replace(/\[USER_QUESTIONS\]/g, '[USER_QUESTIONS]').replace(/\[QDRANT_RESULTS\]/g, '[QDRANT_RESULTS]');
    template = normalizedTemplate;
    let prompt = String(template).replace(/\[USER_QUESTIONS\]/g, safeUserQuery).replace(/\[QDRANT_RESULTS\]/g, searchCombined);
    // choose model based on number of results and configured threshold
    let chosenModel = modelPrimary;
    let usedSecondary = false;
    try {
      const hitCount = normalized.length;
      if (modelSecondary && hitCount > modelSwitchThreshold) {
        chosenModel = modelSecondary;
        usedSecondary = true;
      }
    } catch (e) {}
    const guard = 'QUY TẮC: Chỉ trả về câu trả lời ngắn gọn, trực tiếp và liên quan. KHÔNG lặp lại câu hỏi hoặc nội dung của các kết quả tìm kiếm.';
    prompt = guard + '\n\n' + prompt;

    if (req.body && req.body.stream) {
      // support long-lived streaming: disable proxy buffering and remove socket timeout
      try { res.setHeader('X-Accel-Buffering', 'no'); } catch (e) {}
      try { req.socket?.setTimeout(0); } catch (e) {}
      try { (res as any).socket?.setTimeout(0); } catch (e) {}
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      // if client disconnects, ensure we destroy any upstream stream to free resources
      let upstreamStream: any = null;
      req.on('close', () => {
        try { upstreamStream?.destroy?.(); } catch (e) {}
      });

      if (!snippets.length) {
        const result = { response: noResultsMsg, used: { snippetsCount: 0, topK: topK, charUsed: 0 } };
        res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
        res.end();
        return;
      }

      // send analysis event with titles ONLY (no ids, no query/requestId)
      const titles = (contents || []).map((c:any)=>({ title: c.title }));
      res.write(`event: analysis\ndata: ${JSON.stringify({ titles, truncated, used_secondary: usedSecondary })}\n\n`);

      // stream hits as titles only (no id/score/snippet)
      for (const n of normalized.slice(0, Number(topK) || 5)) {
        const c = contents.find((x:any)=>x.id === n.id) || {};
        const hit = { title: c?.title || n.payload?.title || null };
        res.write(`event: hits\ndata: ${JSON.stringify({ hit })}\n\n`);
        try { await new Promise(r=>setTimeout(r,20)); } catch {}
      }

      res.write(`event: summarizing\ndata: ${JSON.stringify({ status: 'summarizing' })}\n\n`);

      let finalAnswer: any = null;
      try {
        const genUrlCandidates = [`${OLLAMA_HOST}/api/generate`, `${OLLAMA_HOST}/generate`];
        let genRes: any = null;
        for (const url of genUrlCandidates) {
          try {
            genRes = await axios.post(url, { prompt, model: chosenModel, temperature, stream: true }, { responseType: 'stream', timeout: 0 });
            if (genRes && genRes.data) {
              upstreamStream = genRes.data;
              break
            }
          } catch (err) { genRes = null }
        }
        if (!genRes || !genRes.data) {
          finalAnswer = await generateText(prompt, chosenModel, Number(temperature) || 0, false);
        } else {
          const stream = genRes.data as any;
          let acc = '';
          function sanitizeChunk(s: string) {
            try {
              const lines = String(s || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
              let out = ''
              for (const ln of lines) {
                let parsed: any = null
                try { parsed = JSON.parse(ln) } catch { parsed = ln }
                // if parsed is a JSON-encoded string, attempt to decode repeatedly
                let safetyGuard = 0
                while (typeof parsed === 'string' && safetyGuard < 5) {
                  try { parsed = JSON.parse(parsed); } catch { break }
                  safetyGuard++
                }
                if (parsed && typeof parsed === 'object') {
                  // prefer explicit response/text fields
                  if (typeof parsed.response === 'string' && parsed.response.trim()) out += parsed.response
                  else if (typeof parsed.text === 'string' && parsed.text.trim()) out += parsed.text
                  else if (typeof parsed.chunk === 'string' && parsed.chunk.trim()) {
                    // nested chunk: recurse
                    out += sanitizeChunk(parsed.chunk)
                  } else {
                    // no textual fields found — skip to avoid leaking internal metadata
                  }
                } else if (typeof parsed === 'string') {
                  // skip numeric-heavy fragments or internal metadata fragments
                  const numericLike = /^[-\d,\s\[\]]+$/.test(parsed)
                  const manyCommas = (parsed.match(/,/g) || []).length > 30
                  const containsMetaKeys = /\b(context|total_duration|prompt_eval|eval_count|load_duration)\b/i.test(parsed)
                  if (numericLike || manyCommas || containsMetaKeys) {
                    // skip potentially sensitive numeric/vector fragments
                  } else {
                    out += parsed
                  }
                }
              }
              return out
            } catch (e) {
              return ''
            }
          }
          stream.on('data', (chunk: any) => {
            try {
              const s = chunk instanceof Buffer ? chunk.toString('utf8') : String(chunk);
              acc += s;
              const extracted = sanitizeChunk(s)
              if (extracted && extracted.length > 0) {
                try { res.write(`event: stream\ndata: ${JSON.stringify({ chunk: extracted })}\n\n`) } catch (e) {}
              }
            } catch (e) {}
          })
          await new Promise<void>((resolve, reject) => { stream.on('end', () => resolve()); stream.on('close', () => resolve()); stream.on('error', (err: any) => reject(err)); })
          finalAnswer = acc;
        }
      } catch (genErr) {
        try { finalAnswer = await generateText(prompt, chosenModel, Number(temperature) || 0, false) } catch (e) { finalAnswer = '' }
      }

      function extractResponse(a: any): string {
        if (a === null || a === undefined) return '';
        if (typeof a === 'string') {
          try { const parsed = JSON.parse(a); return extractResponse(parsed); } catch (e) { return a; }
        }
        if (Array.isArray(a)) { return a.map(item => typeof item === 'string' ? item : JSON.stringify(item)).join('\n'); }
        if (typeof a === 'object') {
          if (typeof a.response === 'string') return a.response;
          if (typeof a.text === 'string') return a.text;
          if (Array.isArray(a.generations) && a.generations[0]?.text) return a.generations[0].text;
          if (Array.isArray(a.results) && a.results[0]?.text) return a.results[0].text;
          try { return JSON.stringify(a); } catch { return String(a); }
        }
        return String(a);
      }
      function parseStreamedText(raw: string): string {
        try {
          const lines = String(raw || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
          let out = ''
          for (const ln of lines) {
            try { const j = JSON.parse(ln); if (j.response) out += String(j.response); else if (j.text) out += String(j.text); else if (typeof j === 'string') out += j } catch { out += ln }
          }
          return out
        } catch (e) { return String(raw || '') }
      }
      const processedFinal = (typeof finalAnswer === 'string') ? parseStreamedText(finalAnswer) : finalAnswer
      const finalResponse = extractResponse(processedFinal);

      const result = { response: finalResponse, used: { snippetsCount: snippets.length, topK: topK, charUsed: totalChars, used_secondary: usedSecondary } };
      // store in Redis + Qdrant cache (best-effort)
      try {
        if (redisClient) {
          const cacheId = crypto.randomUUID();
          // cache TTL (configurable)
          await redisClient.set(`public:cache:${cacheId}`, String(finalResponse || ''), 'EX', Number(PUBLIC_CHAT_CACHE_TTL_SECONDS) || 60 * 60);
            try {
              const cacheCollection = 'public_chat_cache';
              // ensure collection exists (best-effort) with detected vector size
              try { await createQdrantCollection(cacheCollection, Array.isArray(vector) ? vector.length : 768, 'vector_text'); } catch (e) { /* ignore create errors */ }
              // upsert into qdrant cache collection so semantic lookup can find this response for similar queries
              try {
                const up = await upsertPoint(cacheCollection, { id: cacheId, vector, payload: { cache_id: cacheId, question: String(safeUserQuery).slice(0, 500) } }, 'vector_text');
                try { console.debug('qdrant cache upsert ok', { cacheCollection, cacheId, up: up?.data || up }); } catch (e) {}
                // quick verification search (best-effort)
                try {
                  const vInfo = await getCollectionInfo(cacheCollection);
                  const vName = chooseVectorName(vInfo, 'vector_text');
                  const verify = await searchVectors(cacheCollection, vector, 1, 0, vName);
                  try { console.debug('qdrant cache verify', { cacheCollection, cacheId, verifyCount: (verify?.result || verify?.points || []).length }); } catch (e) {}
                } catch (ve) {
                  try { console.warn('qdrant cache verify failed', { cacheCollection, cacheId, err: ve?.response?.data || ve?.message || ve }); } catch (e) {}
                }
              } catch (qe) {
                try { console.error('qdrant cache upsert failed', { cacheCollection, cacheId, err: qe?.response?.data || qe?.message || qe }); } catch (e) {}
              }
            } catch (qeOuter) {
              // ignore qdrant cache upsert errors
            }
        }
      } catch (re) {
        // ignore redis errors
      }
      res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
      res.end();
      return;
    }

    // non-streaming: return only final response and used metadata (no rawHits or snippets)
    if (!snippets.length) {
      const result = { response: noResultsMsg, used: { snippetsCount: 0, topK: topK, charUsed: 0 } };
      return res.json(result);
    }
    const answer = await generateText(prompt, chosenModel, Number(temperature) || 0, false);
    function extractResponseNonStream(a: any): string {
      if (a === null || a === undefined) return '';
      if (typeof a === 'string') { try { const parsed = JSON.parse(a); return typeof parsed === 'string' ? parsed : JSON.stringify(parsed); } catch (e) { return a; } }
      if (Array.isArray(a)) return a.map(item => typeof item === 'string' ? item : JSON.stringify(item)).join('\n');
      if (typeof a === 'object') {
        if (typeof a.response === 'string') return a.response;
        if (typeof a.text === 'string') return a.text;
        if (Array.isArray(a.generations) && a.generations[0]?.text) return a.generations[0].text;
        if (Array.isArray(a.results) && a.results[0]?.text) return a.results[0].text;
        try { return JSON.stringify(a); } catch { return String(a); }
      }
      return String(a);
    }
    const finalResponse = extractResponseNonStream(answer);
    // store in Redis + Qdrant cache (best-effort)
    try {
      if (redisClient) {
      const cacheId = crypto.randomUUID();
      // cache TTL (configurable)
      await redisClient.set(`public:cache:${cacheId}`, String(finalResponse || ''), 'EX', Number(PUBLIC_CHAT_CACHE_TTL_SECONDS) || 60 * 60);
        try {
          const cacheCollection = 'public_chat_cache';
          try { await createQdrantCollection(cacheCollection, Array.isArray(vector) ? vector.length : 768, 'vector_text'); } catch (e) {}
          try {
            const up = await upsertPoint(cacheCollection, { id: cacheId, vector, payload: { cache_id: cacheId, question: String(safeUserQuery).slice(0, 500) } }, 'vector_text');
            try { console.debug('qdrant cache upsert ok', { cacheCollection, cacheId, up: up?.data || up }); } catch (e) {}
            try {
              const vInfo = await getCollectionInfo(cacheCollection);
              const vName = chooseVectorName(vInfo, 'vector_text');
              const verify = await searchVectors(cacheCollection, vector, 1, 0, vName);
              try { console.debug('qdrant cache verify', { cacheCollection, cacheId, verifyCount: (verify?.result || verify?.points || []).length }); } catch (e) {}
            } catch (ve) { try { console.warn('qdrant cache verify failed', { cacheCollection, cacheId, err: ve?.response?.data || ve?.message || ve }); } catch (e) {} }
          } catch (qe) { try { console.error('qdrant cache upsert failed', { cacheCollection, cacheId, err: qe?.response?.data || qe?.message || qe }); } catch (e) {} }
        } catch (qeOuter) {}
      }
    } catch (re) {}
    const result = { response: finalResponse, used: { snippetsCount: snippets.length, topK: topK, charUsed: totalChars, used_secondary: usedSecondary } };
    res.json(result);
  } catch (e:any) {
    console.error('public chat error', e);
    res.status(500).json({ error: 'chat failed', detail: e?.message || String(e) });
  }
});

export default router;

// Lightweight cancel endpoint to allow frontend best-effort notifications (no-op server-side)
// This prevents 404 errors when the frontend sends a cancel request.
router.post('/cancel', async (req, res) => {
  try {
    // currently no global registry of upstream streams; this endpoint is best-effort and returns OK.
    res.json({ ok: true });
  } catch (e:any) {
    res.status(500).json({ ok: false });
  }
});
