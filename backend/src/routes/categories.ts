import { Router } from 'express';
import pool from '@/db';

const router = Router();

// GET /api/categories?collectionId=1&page=1&limit=20
router.get('/', async (req, res) => {
  const collectionId = req.query.collectionId as string | undefined;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(20, Number(req.query.limit) || 20);
  const offset = (page - 1) * limit;

  let rows: any[] = [];
  if (collectionId) {
    const [r] = await pool.query('SELECT c.*, (SELECT COUNT(*) FROM contents WHERE category_id = c.id) AS contents_count FROM categories c WHERE collection_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?', [collectionId, limit, offset]);
    // @ts-ignore
    rows = r as any[];
  } else {
    const [r] = await pool.query('SELECT c.*, (SELECT COUNT(*) FROM contents WHERE category_id = c.id) AS contents_count FROM categories c ORDER BY created_at DESC LIMIT ? OFFSET ?', [limit, offset]);
    // @ts-ignore
    rows = r as any[];
  }
  res.json(rows);
});

// POST create
router.post('/', async (req, res) => {
  const { collection_id, name } = req.body;
  if (!collection_id || !name) return res.status(400).json({ error: 'collection_id and name required' });
  if (String(name).length > 120) return res.status(400).json({ error: 'name too long' });
  const conn = await pool.getConnection();
  try {
    // verify collection exists
    const [cols] = await conn.query('SELECT id FROM collections WHERE id = ?', [collection_id]);
    // @ts-ignore
    if (!(cols as any[]).length) return res.status(400).json({ error: 'collection not found' });
    const [existing] = await conn.query('SELECT id FROM categories WHERE collection_id = ? AND name = ?', [collection_id, name]);
    // @ts-ignore
    if ((existing as any[]).length > 0) return res.status(409).json({ error: 'category exists' });
    const [r] = await conn.query('INSERT INTO categories (collection_id, name) VALUES (?, ?)', [collection_id, name]);
    // @ts-ignore
    const insertId = (r as any).insertId;
    res.status(201).json({ id: insertId, collection_id, name });
  } finally {
    conn.release();
  }
});

// PUT update
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  if (String(name).length > 120) return res.status(400).json({ error: 'name too long' });
  const conn = await pool.getConnection();
  try {
    await conn.query('UPDATE categories SET name = ? WHERE id = ?', [name, id]);
    res.json({ ok: true });
  } finally {
    conn.release();
  }
});

// DELETE
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  const force = req.query.force === 'true' || req.query.confirm === 'true';
  const conn = await pool.getConnection();
  try {
    const [used] = await conn.query('SELECT id FROM contents WHERE category_id = ? LIMIT 1', [id]);
    // @ts-ignore
    const hasContents = (used as any[]).length > 0;
    if (hasContents && !force) return res.status(400).json({ error: 'category in use', requiresConfirm: true });
    if (hasContents && force) {
      await conn.query('DELETE FROM contents WHERE category_id = ?', [id]);
    }
    await conn.query('DELETE FROM categories WHERE id = ?', [id]);
    res.json({ ok: true });
  } finally {
    conn.release();
  }
});

export default router;
