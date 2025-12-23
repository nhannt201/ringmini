import { Router } from 'express';
import pool from '@/db';

const router = Router();

router.get('/', async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM chat_settings ORDER BY id DESC LIMIT 1') as any;
  const row = (rows as any[])[0] || {};
  // normalize field names
  if (row.max_question_length === undefined && row.maxQuestionLength !== undefined) row.max_question_length = row.maxQuestionLength;
  if (row.no_results_message === undefined && row.noResultsMessage !== undefined) row.no_results_message = row.noResultsMessage;
  if (row.model_secondary === undefined && row.modelSecondary !== undefined) row.model_secondary = row.modelSecondary;
  if (row.model_switch_threshold === undefined && row.modelSwitchThreshold !== undefined) row.model_switch_threshold = row.modelSwitchThreshold;
  if (row.semantic_threshold === undefined && row.semanticThreshold !== undefined) row.semantic_threshold = row.semanticThreshold;
  if (row.semantic_batch_size === undefined && row.semanticBatchSize !== undefined) row.semantic_batch_size = row.semanticBatchSize;
  if (row.semantic_content_threshold === undefined && row.semanticContentThreshold !== undefined) row.semantic_content_threshold = row.semanticContentThreshold;
  if (row.semantic_require_content_match === undefined && row.semanticRequireContentMatch !== undefined) row.semantic_require_content_match = row.semanticRequireContentMatch;
  if (row.semantic_promp_threshold === undefined && row.semanticPrompThreshold !== undefined) row.semantic_promp_threshold = row.semanticPrompThreshold;
  // legacy fallback_* fields removed
    if (row.promp_fallback_enabled === undefined && row.prompFallbackEnabled !== undefined) row.promp_fallback_enabled = row.prompFallbackEnabled;
    if (row.promp_fallback_message === undefined && row.prompFallbackMessage !== undefined) row.promp_fallback_message = row.prompFallbackMessage;
    if (row.promp_model === undefined && row.prompModel !== undefined) row.promp_model = row.prompModel;
    if (row.promp_template === undefined && row.prompTemplate !== undefined) row.promp_template = row.prompTemplate;
  // migration support: prefer result_limit but fall back to legacy top_k
  if (row.result_limit === undefined && row.top_k !== undefined) row.result_limit = row.top_k;
  res.json(row);
});

router.post('/', async (req, res) => {
  const { template, result_limit, top_k, score_threshold, semantic_threshold, semantic_content_threshold, semantic_promp_threshold, semantic_batch_size, semantic_require_content_match, model, model_secondary, model_switch_threshold, max_question_length, no_results_message, public_primary_collection } = req.body || {};
    const { promp_fallback_enabled, promp_fallback_message, promp_model, promp_template } = req.body || {};
  // allow empty template; only preserve existing when template is omitted entirely
  let tpl: any = undefined;
  if (typeof template === 'undefined') {
    try {
      const [rows] = await pool.query('SELECT template FROM chat_settings ORDER BY id DESC LIMIT 1') as any;
      const existingRow = (rows as any[])[0];
      tpl = existingRow?.template ?? '';
    } catch (e) {
      tpl = '';
    }
  } else {
    tpl = template; // allow empty string explicitly
  }
  try {
    console.debug('POST /chat/settings payload:', req.body);
    // update latest settings row if exists, otherwise insert
    const [rows] = await pool.query('SELECT id FROM chat_settings ORDER BY id DESC LIMIT 1') as any;
    const existing = (rows as any[])[0];
      if (existing && existing.id) {
        await pool.query('UPDATE chat_settings SET template = ?, result_limit = ?, score_threshold = ?, semantic_threshold = ?, semantic_content_threshold = ?, semantic_promp_threshold = ?, semantic_batch_size = ?, semantic_require_content_match = ?, model = ?, model_secondary = ?, model_switch_threshold = ?, max_question_length = ?, no_results_message = ?, public_primary_collection = ?, promp_fallback_enabled = ?, promp_fallback_message = ?, promp_model = ?, promp_template = ? WHERE id = ?', [tpl, Number(result_limit ?? top_k) || 5, Number(score_threshold)||0.05, Number(semantic_threshold) ?? 0.35, Number(semantic_content_threshold) ?? (Number(semantic_threshold) ?? 0.35), Number(semantic_promp_threshold) ?? (Number(semantic_threshold) ?? 0.35), Number(semantic_batch_size) ?? 64, semantic_require_content_match ? 1 : 0, model || 'gemma3:270m-it-qat', model_secondary || null, Number(model_switch_threshold) || 5, Number(max_question_length) || 500, no_results_message || null, public_primary_collection || null, promp_fallback_enabled ? 1 : 0, promp_fallback_message || null, promp_model || null, promp_template || null, existing.id]);
      try { const [r2] = await pool.query('SELECT * FROM chat_settings ORDER BY id DESC LIMIT 1') as any; console.debug('chat_settings after update:', (r2 as any[])[0]); } catch (e) {}
    } else {
        await pool.query('INSERT INTO chat_settings (template, result_limit, score_threshold, semantic_threshold, semantic_content_threshold, semantic_promp_threshold, semantic_batch_size, semantic_require_content_match, model, model_secondary, model_switch_threshold, max_question_length, no_results_message, public_primary_collection, promp_fallback_enabled, promp_fallback_message, promp_model, promp_template) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [tpl, Number(result_limit ?? top_k)||5, Number(score_threshold)||0.05, Number(semantic_threshold) ?? 0.35, Number(semantic_content_threshold) ?? (Number(semantic_threshold) ?? 0.35), Number(semantic_promp_threshold) ?? (Number(semantic_threshold) ?? 0.35), Number(semantic_batch_size) ?? 64, semantic_require_content_match ? 1 : 0, model || 'gemma3:270m-it-qat', model_secondary || null, Number(model_switch_threshold) || 5, Number(max_question_length) || 500, no_results_message || null, public_primary_collection || null, promp_fallback_enabled ? 1 : 0, promp_fallback_message || null, promp_model || null, promp_template || null]);
      try { const [r2] = await pool.query('SELECT * FROM chat_settings ORDER BY id DESC LIMIT 1') as any; console.debug('chat_settings after insert:', (r2 as any[])[0]); } catch (e) {}
    }
    res.json({ ok: true });
  } catch (e:any) {
    res.status(500).json({ error: 'save failed', detail: e?.message || String(e) });
  }
});

export default router;
