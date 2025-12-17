import { Router } from 'express';
import pool from '@/db';

const router = Router();

router.get('/', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [[totalsRow]] = await conn.query(`SELECT 
      (SELECT COUNT(*) FROM collections) AS total_collections,
      (SELECT COUNT(*) FROM categories) AS total_categories,
      (SELECT COUNT(*) FROM contents) AS total_contents
    `) as any;

    const [collections] = await conn.query(`SELECT c.id, c.name, c.type,
      (SELECT COUNT(*) FROM categories WHERE collection_id = c.id) AS categories_count,
      (SELECT COUNT(*) FROM contents WHERE collection_id = c.id) AS contents_count
      FROM collections c ORDER BY c.created_at DESC
    `) as any;

    res.json({ totals: totalsRow || {}, collections: collections || [] });
  } finally {
    conn.release();
  }
});

export default router;
