import { Router } from 'express';
import pool from '@/db';

const router = Router();

// GET list (admin)
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, question, created_at FROM sample_questions ORDER BY created_at DESC') as any;
    res.json(rows || []);
  } catch (e:any) {
    res.status(500).json({ error: 'failed', detail: e?.message || String(e) });
  }
});

// POST create
router.post('/', async (req, res) => {
  const { question } = req.body || {};
  if (!question || !String(question).trim()) return res.status(400).json({ error: 'question required' });
  try {
    const [r] = await pool.query('INSERT INTO sample_questions (question) VALUES (?)', [String(question).trim()]);
    // @ts-ignore
    const insertId = (r as any).insertId;
    res.status(201).json({ id: insertId });
  } catch (e:any) {
    res.status(500).json({ error: 'create failed', detail: e?.message || String(e) });
  }
});

// PUT update
router.put('/:id', async (req, res) => {
  const id = Number(req.params.id || 0);
  const { question } = req.body || {};
  if (!id) return res.status(400).json({ error: 'invalid id' });
  if (!question || !String(question).trim()) return res.status(400).json({ error: 'question required' });
  try {
    await pool.query('UPDATE sample_questions SET question = ? WHERE id = ?', [String(question).trim(), id]);
    res.json({ ok: true });
  } catch (e:any) {
    res.status(500).json({ error: 'update failed', detail: e?.message || String(e) });
  }
});

// DELETE
router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id || 0);
  if (!id) return res.status(400).json({ error: 'invalid id' });
  try {
    await pool.query('DELETE FROM sample_questions WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (e:any) {
    res.status(500).json({ error: 'delete failed', detail: e?.message || String(e) });
  }
});

export default router;
