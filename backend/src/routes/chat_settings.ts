import { Router } from 'express';
import pool from '@/db';

const router = Router();

router.get('/', async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM chat_settings ORDER BY id DESC LIMIT 1') as any;
  const row = (rows as any[])[0] || {};
  // normalize field names
  if (row.max_question_length === undefined && row.maxQuestionLength !== undefined) row.max_question_length = row.maxQuestionLength;
  if (row.no_results_message === undefined && row.noResultsMessage !== undefined) row.no_results_message = row.noResultsMessage;
  res.json(row);
});

router.post('/', async (req, res) => {
  const { template, top_k, score_threshold, model, max_question_length, no_results_message } = req.body || {};
  if (!template) return res.status(400).json({ error: 'template required' });
  try {
    await pool.query('INSERT INTO chat_settings (template, top_k, score_threshold, model, max_question_length, no_results_message) VALUES (?, ?, ?, ?, ?, ?)', [template, Number(top_k)||5, Number(score_threshold)||0.05, model || 'gemma3:270m-it-qat', Number(max_question_length) || 500, no_results_message || null]);
    res.json({ ok: true });
  } catch (e:any) {
    res.status(500).json({ error: 'save failed', detail: e?.message || String(e) });
  }
});

export default router;
