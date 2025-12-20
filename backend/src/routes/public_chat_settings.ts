import { Router } from 'express'
import pool from '@/db'
import { validateEphemeralTokenAndConsume } from '@/services/ephemeral_token'

const router = Router()

router.get('/', async (req, res) => {
  // require ephemeral token to access public settings
  const headerToken = String(req.headers['x-rnm-token'] || '')
  const headerSession = String(req.headers['x-rnm-session'] || '') || undefined
  const fingerprint = `${req.ip || ''}|${String(req.headers['user-agent'] || '')}`
  if (!await validateEphemeralTokenAndConsume(headerToken, headerSession, fingerprint)) return res.status(403).json({ error: 'invalid or missing token' })
  try {
    const [rows] = await pool.query('SELECT * FROM chat_settings ORDER BY id DESC LIMIT 1') as any
    const row = (rows as any[])[0] || {}
    const safe = {
      max_question_length: row.max_question_length ?? row.maxQuestionLength ?? 500,
      model_switch_threshold: Number(row.model_switch_threshold ?? row.modelSwitchThreshold ?? 5)
    }
    res.json(safe)
  } catch (err:any) {
    res.status(500).json({ error: 'failed', detail: err?.message || String(err) })
  }
})

export default router
