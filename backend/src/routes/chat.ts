import { Router } from 'express';
import pool from '@/db';
import { embedText } from '@/services/ollama';
import { searchVectors, getCollectionInfo, chooseVectorName } from '@/services/qdrant';
import { generateText } from '@/services/ollama_gen';
import axios from 'axios';
import { OLLAMA_HOST } from '@/config';

const router = Router();

// POST /api/chat
// body: { query, collectionId?, collectionType?, categoryId?, topK?, scoreThreshold?, temperature? }
router.post('/', async (req, res) => {
  const { query, collectionId, collectionType, categoryId } = req.body || {};
  let { topK, result_limit, scoreThreshold, temperature } = req.body || {};
  if (!query || !String(query || '').trim()) return res.status(400).json({ error: 'query required' });
  try {
    // load settings
    const [sets] = await pool.query('SELECT * FROM chat_settings ORDER BY id DESC LIMIT 1');
    // @ts-ignore
    const setting = (sets as any[])[0] || {};
    const resultLimit = Number(result_limit ?? topK ?? setting.result_limit ?? setting.top_k ?? 5);
    if (scoreThreshold === undefined || scoreThreshold === null) scoreThreshold = setting.score_threshold ?? 0.05;
    if (temperature === undefined || temperature === null) temperature = 0;
    const model = setting.model || 'gemma3:270m-it-qat';
    const maxQuestionLength = Number(setting.max_question_length ?? setting.maxQuestionLength ?? 500);

    // enforce max question length
    if (String(query).length > maxQuestionLength) {
      return res.status(400).json({ error: `query too long; max length is ${maxQuestionLength} characters` });
    }

    // determine qdrant collection name
    let qName: string | null = null;
    if (collectionType) qName = String(collectionType);
    else if (collectionId) {
      const [cols] = await pool.query('SELECT type FROM collections WHERE id = ?', [collectionId]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      qName = colRec?.type || null;
    }
    if (!qName) {
      const [rows] = await pool.query('SELECT type FROM collections LIMIT 1');
      // @ts-ignore
      const first = (rows as any[])[0];
      qName = first?.type || null;
    }
    if (!qName) return res.status(500).json({ error: 'no collection configured' });

    // embed query
    const vector = await embedText(String(query));
    const info = await getCollectionInfo(qName);
    const vName = chooseVectorName(info, 'vector_text');
    // search qdrant
    const qres = await searchVectors(qName, vector, resultLimit, scoreThreshold, vName);
    const hits = qres?.result || qres?.points || qres?.data || qres || [];
    const normalized: any[] = [];
    for (const h of hits) {
      const id = h.id ?? h.payload?.content_id ?? h.payload?.id;
      const score = h.score ?? h.payload?.score ?? null;
      const payload = h.payload ?? {};
      normalized.push({ id, score, payload });
    }
    const contentIds = normalized.map(n=>n.id).filter(Boolean);
    let contents: any[] = [];
    if (contentIds.length) {
      const params: any[] = [...contentIds];
      let whereClause = `c.id IN (${contentIds.map(()=>'?').join(',')})`;
      if (categoryId) { whereClause += ' AND c.category_id = ?'; params.push(categoryId); }
      const [rows] = await pool.query(`SELECT c.*, cat.name AS category_name FROM contents c LEFT JOIN categories cat ON c.category_id = cat.id WHERE ${whereClause}`, params);
      // @ts-ignore
      contents = rows as any[];
    }

    // assemble search snippets in order until char limit and topK
    const snippets: string[] = [];
    let totalChars = 0;
    const CHAR_LIMIT = 9500;
    for (const n of normalized) {
      if (snippets.length >= resultLimit) break;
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

    // combine snippets so each result is on its own bullet line (each snippet on a separate line)
    const searchCombined = snippets
      .map(s => String(s).trim())
      .filter(Boolean)
      .map(s => `- ${s}`)
      .join('\n');
    const noResultsMsg = (setting.no_results_message || setting.noResultsMessage || 'Xin lỗi, tôi không thể tìm thấy thông tin liên quan đến yêu cầu của bạn vào lúc này. Vui lòng thử lại sau.');
    // fetch template
    // normalize stored template placeholders to new standard [USER_QUESTIONS] and [QDRANT_RESULTS]
    let template = String(setting.template || 'Bạn là một trợ lý thông minh, ngắn gọn và súc tích. Dựa trên câu hỏi của người dùng và các kết quả tìm kiếm dưới đây (mỗi kết quả trên một dòng riêng), hãy tóm tắt những thông tin quan trọng nhất liên quan trực tiếp đến câu hỏi. Loại bỏ thông tin thừa, chỉ giữ nội dung liên quan, và trả về một đoạn văn ngắn, rõ ràng, dễ hiểu.\n\nCâu hỏi: [USER_QUESTIONS]\nKết quả tìm kiếm:\n[QDRANT_RESULTS]');
    const normalizedTemplate = template
      .replace(/\[USER_QUESTIONS\]/g, '[USER_QUESTIONS]')
      .replace(/\[QDRANT_RESULTS\]/g, '[QDRANT_RESULTS]')
    // if normalized differs, persist update back to chat_settings to migrate old templates
    if (normalizedTemplate !== template && setting.id) {
      try {
        await pool.query('UPDATE chat_settings SET template = ? WHERE id = ?', [normalizedTemplate, setting.id]);
        template = normalizedTemplate;
      } catch (err) {
        // ignore migration error; continue with normalized template in-memory
        template = normalizedTemplate;
      }
    } else {
      template = normalizedTemplate;
    }

    // check for special [PROMP] content marker (bypass template/rules)
    const promRow = (contents || []).find(c => String(c?.content || '').trim().startsWith('[PROMP]'));
    const directPromptRaw = promRow ? String(promRow.content).replace(/^\s*\[PROMP\]\s*/i, '') : null;
    // replace placeholders with actual values (unless overridden by directPrompt)
    let prompt: string;
    if (directPromptRaw) {
      // allow replacing only [USER_QUESTIONS] inside direct prompts (do NOT inject QDRANT_RESULTS)
      prompt = String(directPromptRaw).replace(/\[USER_QUESTIONS\]/g, String(query));
    } else {
      prompt = String(template);
      prompt = prompt.replace(/\[USER_QUESTIONS\]/g, String(query));
      prompt = prompt.replace(/\[QDRANT_RESULTS\]/g, searchCombined);
      // guard: enforce concise-only output and forbid repeating question or search results
      const guard = 'QUY TẮC: Chỉ trả về câu trả lời ngắn gọn, trực tiếp và liên quan. KHÔNG lặp lại câu hỏi hoặc nội dung của các kết quả tìm kiếm, KHÔNG chèn nhãn hoặc trích dẫn. Trả về tối đa một câu hoặc một đoạn rất ngắn.';
      prompt = guard + '\n\n' + prompt;
    }

    // support optional streaming via SSE if requested
    if (req.body && req.body.stream) {
      try { res.setHeader('X-Accel-Buffering', 'no'); } catch (e) {}
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      // if no snippets found, return the no-results message immediately
      if (!snippets.length) {
        const result = {
          model,
          created_at: new Date().toISOString(),
          response: noResultsMsg,
          used: { snippetsCount: 0, result_limit: resultLimit, charUsed: 0 },
          rawHits: [],
          snippets: [],
        };
        // send a single done event with the no-results message
        res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
        res.end();
        return;
      }

      // send analysis event with titles
      const titles = (contents || []).map((c:any)=>({ id: c.id, title: c.title }));
      res.write(`event: analysis\ndata: ${JSON.stringify({ requestId: String(Date.now()), query: String(query), titles })}\n\n`);

      // stream hits incrementally
      for (const n of normalized.slice(0, resultLimit)) {
        const c = contents.find((x:any)=>x.id === n.id) || {};
        const hitSnippet = (c?.content || n.payload?.text || n.payload?.description || '').toString().replace(/\s+/g,' ').slice(0, 300);
        const hit = { id: n.id, score: n.score, title: c?.title || n.payload?.title || null, snippet: hitSnippet };
        res.write(`event: hits\ndata: ${JSON.stringify({ hit })}\n\n`);
        // tiny pause hint — not required but helps some clients render progressively
        try { await new Promise(r=>setTimeout(r,20)); } catch {}
      }

      // send summarizing event
      res.write(`event: summarizing\ndata: ${JSON.stringify({ status: 'summarizing' })}\n\n`);

      // now call ollama generate with streaming and forward chunks to client
      let finalAnswer: any = null
      try {
        const genUrlCandidates = [`${OLLAMA_HOST}/api/generate`, `${OLLAMA_HOST}/generate`]
        let genRes: any = null
        for (const url of genUrlCandidates) {
          try {
            genRes = await axios.post(url, { prompt, model, temperature, stream: true }, { responseType: 'stream', timeout: 0 })
            if (genRes && genRes.data) break
          } catch (err) {
            genRes = null
          }
        }
        if (!genRes || !genRes.data) {
          // fallback to non-stream generate
          finalAnswer = await generateText(prompt, model, Number(temperature) || 0, false);
        } else {
          const stream = genRes.data as any
          const decoder = new (require('util').TextDecoder)('utf-8')
          let acc = ''
          stream.on('data', (chunk: any) => {
            try {
              const s = chunk instanceof Buffer ? chunk.toString('utf8') : String(chunk)
              acc += s
              // attempt to parse JSON lines and emit 'thinking' separately when present
              const lines = String(s || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
              for (const ln of lines) {
                try {
                  const j = JSON.parse(ln)
                  const thinking = j.thinking || j.thoughts || j.internal_thoughts || j.reasoning
                  if (typeof thinking === 'string' && thinking.trim()) {
                    try { res.write(`event: thinking\ndata: ${JSON.stringify({ chunk: thinking })}\n\n`) } catch (e) {}
                  }
                  const resp = j.response ?? j.text ?? j.chunk ?? null
                  if (resp) {
                    try { res.write(`event: stream\ndata: ${JSON.stringify({ chunk: resp })}\n\n`) } catch (e) {}
                  }
                } catch (e) {
                  // not JSON, forward as stream
                  try { res.write(`event: stream\ndata: ${JSON.stringify({ chunk: ln })}\n\n`) } catch (err) {}
                }
              }
            } catch (e) {
              // ignore
            }
          })
          await new Promise<void>((resolve, reject) => {
            stream.on('end', () => resolve())
            stream.on('close', () => resolve())
            stream.on('error', (err: any) => reject(err))
          })
          finalAnswer = acc
        }
      } catch (genErr) {
        console.warn('streaming generate failed, falling back', genErr)
        try { finalAnswer = await generateText(prompt, model, Number(temperature) || 0, false) } catch (e) { finalAnswer = '' }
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
      // If we streamed from Ollama, `finalAnswer` may be many JSON objects or lines; extract only textual `response`/`text` parts.
      function parseStreamedText(raw: string): string {
        try {
          const lines = String(raw || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
          let out = ''
          for (const ln of lines) {
            try {
              const j = JSON.parse(ln)
              if (j.response) out += String(j.response)
              else if (j.text) out += String(j.text)
              else if (typeof j === 'string') out += j
            } catch (e) {
              // not JSON, append raw
              out += ln
            }
          }
          return out
        } catch (e) {
          return String(raw || '')
        }
      }
      const processedFinal = (typeof finalAnswer === 'string') ? parseStreamedText(finalAnswer) : finalAnswer
      const finalResponse = extractResponse(processedFinal);

      const result = {
        model,
        created_at: new Date().toISOString(),
        response: finalResponse,
        used: { snippetsCount: snippets.length, result_limit: resultLimit, charUsed: totalChars },
        rawHits: normalized.slice(0, resultLimit),
        snippets,
      };

      res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
      res.end();
      return;
    }

    // non-streaming path: if no snippets, return no-results message immediately
    if (!snippets.length) {
      const result = {
        model,
        created_at: new Date().toISOString(),
        response: noResultsMsg,
        used: { snippetsCount: 0, result_limit: resultLimit, charUsed: 0 },
        rawHits: [],
        snippets: [],
      };
      return res.json(result);
    }

    const answer = await generateText(prompt, model, Number(temperature) || 0, false);
    function extractResponseNonStream(a: any): string {
      if (a === null || a === undefined) return '';
      if (typeof a === 'string') {
        try { const parsed = JSON.parse(a); return typeof parsed === 'string' ? parsed : JSON.stringify(parsed); } catch (e) { return a; }
      }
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
    const result = {
      model,
      created_at: new Date().toISOString(),
      response: finalResponse,
      used: { snippetsCount: snippets.length, result_limit: resultLimit, charUsed: totalChars },
      rawHits: normalized.slice(0, resultLimit),
      snippets,
    };

    res.json(result);
  } catch (e:any) {
    console.error('chat error', e);
    res.status(500).json({ error: 'chat failed', detail: e?.message || String(e) });
  }
});

export default router;
