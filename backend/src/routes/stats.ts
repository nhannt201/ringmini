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

    // gather keywords
    const [rows] = await conn.query(`SELECT keywords FROM contents WHERE keywords IS NOT NULL AND keywords <> ''`);
    const freq: Record<string, number> = {};
    for (const r of (rows as any[])) {
      const ks = String(r.keywords).split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
      for (const k of ks) freq[k] = (freq[k] || 0) + 1;
    }
    const topKeywords = Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,100).map(([k,v])=>({ keyword:k, count:v }));

    res.json({ totals: totalsRow || {}, collections: collections || [], topKeywords });
  } finally {
    conn.release();
  }
});

export default router;
