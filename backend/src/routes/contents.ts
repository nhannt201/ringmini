import { Router } from 'express';
import pool from '@/db';
import { embedText } from '@/services/ollama';
import { upsertPoint, deletePoint } from '@/services/qdrant';

const router = Router();

// GET /api/contents?collectionId=1&categoryId=2&page=1&limit=20
router.get('/', async (req, res) => {
  const collectionId = req.query.collectionId as string | undefined;
  const categoryId = req.query.categoryId as string | undefined;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(20, Number(req.query.limit) || 20);
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: any[] = [];
  if (collectionId) { where.push('collection_id = ?'); params.push(collectionId); }
  if (categoryId) { where.push('category_id = ?'); params.push(categoryId); }
  const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
  const sql = `SELECT * FROM contents ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  params.push(limit, offset);
  const [rows] = await pool.query(sql, params);
  res.json(rows);
});

// POST create content
router.post('/', async (req, res) => {
  const { collection_id, category_id, title, content, keywords } = req.body;
  if (!collection_id || !category_id || !title) return res.status(400).json({ error: 'collection_id, category_id and title required' });
  if (String(title).length > 180) return res.status(400).json({ error: 'title too long' });
  if (content && String(content).length > 2000) return res.status(400).json({ error: 'content too long' });

  // validate category belongs to collection
  const [catRows] = await pool.query('SELECT id, collection_id FROM categories WHERE id = ?', [category_id]);
  // @ts-ignore
  if (!(catRows as any[]).length) return res.status(400).json({ error: 'category not found' });
  // @ts-ignore
  if ((catRows as any[])[0].collection_id !== Number(collection_id)) return res.status(400).json({ error: 'category does not belong to collection' });

  const conn = await pool.getConnection();
  try {
    // normalize keywords: accept array or comma-separated string
    let kwText: string | null = null
    if (Array.isArray(keywords)) kwText = keywords.join(',')
    else if (keywords) kwText = String(keywords)

    const [r] = await conn.query('INSERT INTO contents (collection_id, category_id, title, content, keywords) VALUES (?, ?, ?, ?, ?)', [collection_id, category_id || null, title, content || null, kwText])
    // @ts-ignore
    const insertId = (r as any).insertId;

    // create embedding and upsert into qdrant
    try {
      const textForEmbed = `${title}\n${content || ''}`;
      const vector = await embedText(textForEmbed);
      // find collection type to know qdrant collection name
      const [cols] = await conn.query('SELECT type FROM collections WHERE id = ?', [collection_id]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      const qName = colRec?.type || String(collection_id);
      // ensure category_id not null in payload
      await upsertPoint(qName, { id: insertId, vector, payload: { collection_id, category_id, content_id: insertId, title, keywords: kwText } });
    } catch (e) {
      console.warn('embedding/upsert failed', e);
    }

    res.status(201).json({ id: insertId });
  } finally {
    conn.release();
  }
});

// PUT update
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { collection_id, category_id, title, content, keywords } = req.body;
  if (title && String(title).length > 180) return res.status(400).json({ error: 'title too long' });
  if (content && String(content).length > 2000) return res.status(400).json({ error: 'content too long' });
  const conn = await pool.getConnection();
  try {
    let kwText: string | null = null
    if (Array.isArray(keywords)) kwText = keywords.join(',')
    else if (keywords) kwText = String(keywords)

    await conn.query('UPDATE contents SET collection_id = ?, category_id = ?, title = ?, content = ?, keywords = ? WHERE id = ?', [collection_id, category_id || null, title, content || null, kwText, id]);

    try {
      // validate category exists and belongs to collection
      const [catRows2] = await conn.query('SELECT id, collection_id FROM categories WHERE id = ?', [category_id]);
      // @ts-ignore
      if (!(catRows2 as any[]).length) return res.status(400).json({ error: 'category not found' });
      // @ts-ignore
      if ((catRows2 as any[])[0].collection_id !== Number(collection_id)) return res.status(400).json({ error: 'category does not belong to collection' });

      const textForEmbed = `${title || ''}\n${content || ''}`;
      const vector = await embedText(textForEmbed);
      const [cols] = await conn.query('SELECT type FROM collections WHERE id = ?', [collection_id]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      const qName = colRec?.type || String(collection_id);
      await upsertPoint(qName, { id: Number(id), vector, payload: { collection_id, category_id, content_id: Number(id), title, keywords: kwText } });
    } catch (e) {
      console.warn('embedding/upsert failed', e);
    }

    res.json({ ok: true });
  } finally {
    conn.release();
  }
});

// DELETE
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  const conn = await pool.getConnection();
  try {
    // find content to know collection
    const [rows] = await conn.query('SELECT id, collection_id FROM contents WHERE id = ?', [id]);
    // @ts-ignore
    if (!(rows as any[]).length) return res.status(404).json({ error: 'not found' });
    // @ts-ignore
    const rec = (rows as any[])[0];
    await conn.query('DELETE FROM contents WHERE id = ?', [id]);
    try {
      const [cols] = await conn.query('SELECT type FROM collections WHERE id = ?', [rec.collection_id]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      const qName = colRec?.type || String(rec.collection_id);
      await deletePoint(qName, Number(id));
    } catch (e) {
      console.warn('qdrant delete failed', e);
    }
    res.json({ ok: true });
  } finally {
    conn.release();
  }
});

export default router;
