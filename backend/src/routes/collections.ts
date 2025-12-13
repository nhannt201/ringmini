import { Router } from 'express';
import pool from '@/db';
import { createQdrantCollection, getCollectionInfo } from '@/services/qdrant';
import { getEmbeddingSize } from '@/services/ollama';

const router = Router();

router.get('/', async (req, res) => {
  const [rows] = await pool.query(`SELECT c.*, 
    (SELECT COUNT(*) FROM categories WHERE collection_id = c.id) AS categories_count,
    (SELECT COUNT(*) FROM contents WHERE collection_id = c.id) AS contents_count
    FROM collections c ORDER BY c.created_at DESC`);
  res.json(rows);
});

router.post('/', async (req, res) => {
  const { name, type } = req.body;
  if (!name || !type) return res.status(400).json({ error: 'name and type required' });
  const conn = await pool.getConnection();
  try {
    // check unique
    const [existing] = await conn.query('SELECT id FROM collections WHERE name = ?', [name]);
    // @ts-ignore
    if ((existing as any[]).length > 0) return res.status(409).json({ error: 'collection exists' });

    const [result] = await conn.query('INSERT INTO collections (name, type) VALUES (?, ?)', [name, type]);
    // @ts-ignore
    const insertId = (result as any).insertId;
    // create in qdrant using collection type as qdrant collection name and sized vector
    try {
      const size = await getEmbeddingSize();
      await createQdrantCollection(type, size, 'vector_text');
    } catch (e) {
      console.warn('Qdrant create failed', e);
    }

    res.status(201).json({ id: insertId, name, type });
  } finally {
    conn.release();
  }
});

router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  const force = req.query.force === 'true' || req.query.confirm === 'true';
  const conn = await pool.getConnection();
  try {
    // get collection type/name for qdrant cleanup
    const [colRows] = await conn.query('SELECT type FROM collections WHERE id = ?', [id]);
    // @ts-ignore
    const colRec = (colRows as any[])[0];
    const qName = colRec?.type || String(id);

    const [cats] = await conn.query('SELECT id FROM categories WHERE collection_id = ?', [id]);
    const [conts] = await conn.query('SELECT id FROM contents WHERE collection_id = ?', [id]);
    // @ts-ignore
    const hasCats = (cats as any[]).length > 0;
    // @ts-ignore
    const hasConts = (conts as any[]).length > 0;
    if ((hasCats || hasConts) && !force) {
      return res.status(400).json({ error: 'collection in use', requiresConfirm: true });
    }
    if (hasConts) {
      await conn.query('DELETE FROM contents WHERE collection_id = ?', [id]);
    }
    if (hasCats) {
      await conn.query('DELETE FROM categories WHERE collection_id = ?', [id]);
    }
    await conn.query('DELETE FROM collections WHERE id = ?', [id]);
    // delete Qdrant collection if present
    try {
      const info = await getCollectionInfo(qName);
      if (info) {
        const { deleteQdrantCollection } = await import('@/services/qdrant');
        await deleteQdrantCollection(qName);
      } else {
        console.log('Qdrant collection not found, skipping delete:', qName);
      }
    } catch (e) {
      console.warn('failed to delete qdrant collection', e);
    }
    res.json({ ok: true });
  } finally {
    conn.release();
  }
});

export default router;
