import { Router } from 'express';
import { embedText } from '@/services/ollama';
import SemanticSvc from '@/services/semantic_filter';
import { searchVectors, getCollectionInfo, chooseVectorName } from '@/services/qdrant';
import pool from '@/db';

const router = Router();

// POST /api/search
// body: { collectionId: string, query: string, limit?: number, scoreThreshold?: number }
router.post('/', async (req, res) => {
  const { collectionId, collectionType, categoryId, query, limit = 40, scoreThreshold } = req.body || {};
  // Debug: log incoming body and some headers to diagnose client 400 errors
  try {
    console.log('POST /api/search headers:', JSON.stringify(req.headers || {}));
    console.log('POST /api/search body:', JSON.stringify(req.body || {}));
  } catch (e) { /* noop */ }
  // accept request when `query` is provided (may be short); we'll validate after sanitization
  if (query === undefined || query === null) {
    console.warn('POST /api/search missing query field, returning 400');
    try { console.log('Request headers for missing-query:', JSON.stringify(req.headers || {})); } catch (e) {}
    return res.status(400).json({ error: 'query required' });
  }
  const finalLimit = Math.min(40, Number(limit) || 40);

  // server-side sanitization and validation
  function sanitizeInput(s: any){
    try{
      const str = String(s || '')
      return str
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
        .replace(/[\u0000-\u001F\u007F]+/g, '')
        .replace(/[<>]/g, '')
        .trim();
    }catch{ return '' }
  }

  const safeQuery = sanitizeInput(query);
  // allow any non-empty trimmed query; if whitespace-only, return empty results (avoid 4xx to clients like PowerShell)
  if (!safeQuery) return res.json([]);

  try {
    // resolve collectionType or collectionId -> collection.type (qdrant collection name)
    let qName: string | null = null;
    if (collectionType) {
      qName = String(collectionType);
    } else if (collectionId) {
      const [cols] = await pool.query('SELECT type FROM collections WHERE id = ?', [collectionId]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      qName = colRec?.type || null;
    }
    // fallback: pick first existing collection type if none provided/found
    if (!qName) {
      try {
        const [rows] = await pool.query('SELECT type FROM collections LIMIT 1');
        // @ts-ignore
        const first = (rows as any[])[0];
        qName = first?.type || null;
        console.warn('POST /api/search: no collection provided, falling back to', qName);
      } catch (e) {
        console.warn('POST /api/search: no collection available to fall back to');
      }
    }
    if (!qName) {
      console.error('POST /api/search: unable to determine qdrant collection name');
      return res.status(500).json({ error: 'no collection configured' });
    }
    // embed & search using sanitized query
    const vector = await embedText(safeQuery);
    // prefer 'vector_text' but fall back to any existing vector name
    const info = await getCollectionInfo(qName);
    try { console.log('qdrant collection info for', qName, JSON.stringify(info)) } catch(e){}
    const vName = chooseVectorName(info, 'vector_question');
    console.log('using vector name for search:', vName);
    let qres: any = null
    try {
      qres = await searchVectors(qName, vector, finalLimit, scoreThreshold, vName);
      if (!qres) {
        return res.json([])
      }
    } catch (err:any) {
      // If Qdrant reports missing vector name or bad input, return empty results to avoid 500 in UI
      const msg = (err as any)?.response?.data || (err as any)?.message || ''
      console.warn('qdrant search error, returning empty results to UI', msg)
      try { console.log('qdrant error response headers:', JSON.stringify(err?.response?.headers || {})); } catch (e) {}
      return res.json([])
    }
    // qres.points maybe
    const hits = qres?.result || qres?.points || qres?.data || qres;
    // normalize to array of {id, score, payload}
    const normalized: any[] = [];
    if (Array.isArray(hits)) {
      for (const h of hits) {
        const id = h.id ?? h.payload?.content_id ?? h.payload?.id;
        const score = h.score ?? h.payload?.score ?? null;
        let payload = h.payload ?? h ?? {};
        if (typeof payload !== 'object' || payload === null) payload = { value: String(payload) };
        // ensure common text fields exist so frontend copy buttons won't see undefined
        payload.vector_content = payload.vector_content ?? payload.vector_answer ?? payload.vector_text ?? payload.text ?? payload.content ?? payload.description ?? '';
        normalized.push({ id, score, payload });
      }
    } else if (hits?.hits) {
      for (const h of hits.hits) {
        let payload = h.payload ?? {};
        if (typeof payload !== 'object' || payload === null) payload = { value: String(payload) };
        payload.vector_content = payload.vector_content ?? payload.vector_answer ?? payload.vector_text ?? payload.text ?? payload.content ?? payload.description ?? '';
        payload._rawHit = payload._rawHit || h;
        normalized.push({ id: h.id, score: h.score, payload });
      }
    }

    const contentIds = normalized.map((n) => n.id).filter(Boolean);
    let contents: any[] = [];
    if (contentIds.length) {
      // fetch contents and include category name
      const params: any[] = [...contentIds];
      let whereClause = `c.id IN (${contentIds.map(()=>'?').join(',')})`;
      if (categoryId) { whereClause += ' AND c.category_id = ?'; params.push(categoryId); }
      const [rows] = await pool.query(`SELECT c.*, cat.name AS category_name FROM contents c LEFT JOIN categories cat ON c.category_id = cat.id WHERE ${whereClause}`, params);
      // @ts-ignore
      contents = rows as any[];
    }
    // map results to include content; if categoryId provided, only return hits that matched the category filter
    const resultsWithContent = normalized.map((n) => {
      const found = contents.find((c) => c.id === n.id) || null;
      return {
        id: n.id,
        score: n.score,
        payload: n.payload,
        content: found,
        category_name: found?.category_name || null,
      };
    });

    // Optionally include semantic diagnostics (only when requested by client to avoid heavy payloads)
    const includeDiagnostics = Boolean(req.body?.include_diagnostics || req.query?.include_diagnostics);
    if (includeDiagnostics && resultsWithContent.length) {
      try {
        const texts = resultsWithContent.map(r => String(r.content?.question || r.payload?.question || r.payload?.title || '').replace(/\s+/g, ' ').slice(0,2000).trim());
        const threshold = Number(req.body?.semantic_threshold ?? req.body?.semanticThreshold ?? 0.35);
        const sf = await SemanticSvc.filterBySemanticService(safeQuery, texts, threshold);
        if (sf) {
          resultsWithContent.forEach((r, i) => {
            try {
              r.payload = r.payload || {};
              r.payload.diagnostics = Object.assign({}, sf.diagnostics || {}, { threshold });
              r.payload.similarities = Array.isArray(sf.similarities) ? [Number(sf.similarities[i] ?? 0)] : [];
              r.payload.detailed = Array.isArray(sf.detailed) ? sf.detailed.slice(0, 20) : (sf.diagnostics?.detailed || []).slice(0, 20);
            } catch (e) {}
          });
        }
      } catch (e) {
        console.warn('include_diagnostics failed', (e as any)?.message || String(e));
      }
    }

    const finalResults = categoryId ? resultsWithContent.filter(r => r.content) : resultsWithContent;
    res.json(finalResults.slice(0, finalLimit));
  } catch (e: any) {
    console.error('search error', e);
    const detail = (e as any)?.response?.data ? (e as any).response.data : ((e as any)?.message?.toString?.() || String(e));
    res.status(500).json({ error: 'search failed', detail });
  }
});

export default router;
