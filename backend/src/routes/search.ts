import { Router } from 'express';
import { embedText } from '@/services/ollama';
import { searchVectors } from '@/services/qdrant';
import pool from '@/db';

const router = Router();

// POST /api/search
// body: { collectionId: string, query: string, limit?: number, scoreThreshold?: number }
router.post('/', async (req, res) => {
  const { collectionId, query, limit = 40, scoreThreshold } = req.body;
  if (!collectionId || !query) return res.status(400).json({ error: 'collectionId and query required' });
  const finalLimit = Math.min(40, Number(limit) || 40);

  try {
    // resolve collectionId -> collection.type (qdrant collection name)
    const [cols] = await pool.query('SELECT type FROM collections WHERE id = ?', [collectionId]);
    // @ts-ignore
    const colRec = (cols as any[])[0];
    const qName = colRec?.type || String(collectionId);
    const vector = await embedText(query);
    const qres = await searchVectors(qName, vector, finalLimit, scoreThreshold);
    // qres.points maybe
    const hits = qres?.result || qres?.points || qres?.data || qres;
    // normalize to array of {id, score, payload}
    const normalized: any[] = [];
    if (Array.isArray(hits)) {
      for (const h of hits) {
        const id = h.id ?? h.payload?.content_id ?? h.payload?.id;
        const score = h.score ?? h.payload?.score ?? null;
        const payload = h.payload ?? h;
        normalized.push({ id, score, payload });
      }
    } else if (hits?.hits) {
      for (const h of hits.hits) {
        normalized.push({ id: h.id, score: h.score, payload: h.payload });
      }
    }

    const contentIds = normalized.map((n) => n.id).filter(Boolean);
    let contents: any[] = [];
    if (contentIds.length) {
      const [rows] = await pool.query(`SELECT * FROM contents WHERE id IN (${contentIds.map(()=>'?').join(',')})`, contentIds);
      // @ts-ignore
      contents = rows as any[];
    }

    // map results to include content
    const results = normalized.map((n) => ({
      id: n.id,
      score: n.score,
      payload: n.payload,
      content: contents.find((c) => c.id === n.id) || null,
    }));

    res.json(results.slice(0, finalLimit));
  } catch (e) {
    console.error('search error', e);
    res.status(500).json({ error: 'search failed' });
  }
});

export default router;
