import { Router } from 'express'
import axios from 'axios'

const router = Router()

router.get('/', async (req, res) => {
  const { url } = req.query || {}
  if (!url || typeof url !== 'string') return res.status(400).json({ error: 'url required' })
  try {
    const safeUrl = String(url)
    // basic validation: allow http/https only
    if (!/^https?:\/\//i.test(safeUrl)) return res.json({ title: null })
    const r = await axios.get(safeUrl, { timeout: 5000, headers: { 'User-Agent': 'ringmini-bot/1.0 (+https://example.com)' } })
    const html = String(r.data || '')
    const m = html.match(/<title[^>]*>([^<]+)<\/title>/i)
    const title = m ? m[1].trim() : null
    res.json({ title })
  } catch (e:any) {
    res.json({ title: null })
  }
})

export default router
