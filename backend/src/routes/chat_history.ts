import { Router } from 'express'
import pool from '@/db'

const router = Router()

router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, query, source, created_at FROM chat_history ORDER BY created_at DESC LIMIT 500') as any
    res.json(rows || [])
  } catch (e:any) {
    res.status(500).json({ error: 'failed', detail: e?.message || String(e) })
  }
})

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id || 0)
  if (!id) return res.status(400).json({ error: 'invalid id' })
  try {
    await pool.query('DELETE FROM chat_history WHERE id = ?', [id])
    res.json({ ok: true })
  } catch (e:any) {
    res.status(500).json({ error: 'delete failed', detail: e?.message || String(e) })
  }
})

// DELETE all history
router.delete('/', async (req, res) => {
  try {
    await pool.query('DELETE FROM chat_history')
    res.json({ ok: true })
  } catch (e:any) {
    res.status(500).json({ error: 'delete all failed', detail: e?.message || String(e) })
  }
})

export default router
