import { Router } from 'express';
import pool from '@/db';

const router = Router();

// Public GET random sample questions (limit optional)
router.get('/', async (req, res) => {
  const limit = Math.min(10, Math.max(1, Number(req.query.limit) || 3));
  try {
    const [rows] = await pool.query('SELECT id, question FROM sample_questions ORDER BY RAND() LIMIT ?', [limit]) as any;
    res.json(rows || []);
  } catch (e:any) {
    res.status(500).json({ error: 'failed', detail: e?.message || String(e) });
  }
});

export default router;
