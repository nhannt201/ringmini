import React, { useEffect, useRef, useState } from 'react'
import { postChat, fetchChatSettings } from '../api'
import { isLikelyMarkdown, renderMarkdown } from '../utils/markdown'
import { linkifyRender } from '../utils/linkify'

type Msg = { id?: string, role: 'user' | 'assistant', text: string, meta?: any }

export default function Chat() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [disabledUntil, setDisabledUntil] = useState<number | null>(null)
  const [maxQuestionLength, setMaxQuestionLength] = useState(500)
  const [modelSwitchThreshold, setModelSwitchThreshold] = useState<number | null>(null)
  const [streamElapsedSec, setStreamElapsedSec] = useState<number | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const streamTimerRef = useRef<number | null>(null)
  const currentSummStartRef = useRef<number | null>(null)
  const currentSummIdRef = useRef<string | null>(null)
  const titleCacheRef = useRef<Record<string,string|null>>({})

  useEffect(() => {
    (async ()=>{
      const s = await fetchChatSettings()
      if (s?.max_question_length) setMaxQuestionLength(s.max_question_length)
      if (s?.model_switch_threshold !== undefined) setModelSwitchThreshold(Number(s.model_switch_threshold))
    })()
  }, [])

  // simple rate-limit: no more than 1 message every 1500ms, and track per-minute cap
  const recentSends = useRef<number[]>([])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    try { el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }) } catch { el.scrollTop = el.scrollHeight }
  }, [messages])

  function canSend() {
    const now = Date.now()
    if (disabledUntil && now < disabledUntil) return false
    // per-minute cap 20 messages
    recentSends.current = recentSends.current.filter(t => now - t < 60_000)
    if (recentSends.current.length >= 20) return false
    return true
  }

  async function send() {
    const q = (input || '').trim()
    if (!q) return
    if (q.length > maxQuestionLength) {
      setMessages(m => [...m, { role: 'assistant', text: `Câu hỏi quá dài (tối đa ${maxQuestionLength} ký tự)` }])
      return
    }
    if (!canSend()) return

    recentSends.current.push(Date.now())
    setDisabledUntil(Date.now() + 1500)
    setMessages(m => [...m, { role: 'user', text: q }])
    setInput('')
    setLoading(true)

    const controller = new AbortController()
    const TIMEOUT_MS = 300000
    // start a fallback abort after TIMEOUT_MS; elapsed counter will start when summarizing event arrives
    const to = setTimeout(() => {
      try { controller.abort() } catch {}
    }, TIMEOUT_MS)

    try {
      const resp = await postChat({ query: q, stream: true }, controller.signal)
      if (!resp.ok) {
        const txt = await resp.text()
        throw new Error('stream failed: ' + txt)
      }

      const reader = resp.body?.getReader()
      if (!reader) throw new Error('no stream')
      const dec = new TextDecoder()
      let buf = ''

      // create analysis bubble
      const analysisId = String(Date.now())
      setMessages(prev => [...prev, { id: analysisId, role: 'assistant', text: `Đang tìm kiếm thông tin cho câu hỏi...`, meta: { stage: 'analysis', titles: [] } }])

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (value) buf += dec.decode(value, { stream: true })

        let idx
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const chunk = buf.slice(0, idx).trim()
          buf = buf.slice(idx + 2)
          if (!chunk) continue
          const lines = chunk.split('\n')
          let ev = 'message'
          let data = ''
          for (const L of lines) {
            if (L.startsWith('event:')) ev = L.replace('event:', '').trim()
            else if (L.startsWith('data:')) data += L.replace('data:', '').trim()
          }
          try {
            const parsed = data ? JSON.parse(data) : null
            if (ev === 'analysis') {
              const titles = parsed?.titles || []
              // do not display truncation notice inside public bubble
              setMessages(prev => prev.map(msg => msg.id === analysisId ? ({ ...msg, meta: { ...msg.meta, titles } }) : msg))
            } else if (ev === 'summarizing') {
                const summId = String(Date.now() + 1)
                setMessages(prev => {
                  const exists = prev.some(pm => pm.meta?.stage === 'summarizing')
                  if (exists) return prev
                  const next = prev.map(pm => pm.id === analysisId ? ({ ...pm, meta: { ...pm.meta, summarizingId: summId } }) : pm)
                  // initialize summarizing bubble with placeholder text to avoid empty UI while streaming starts
                  return [...next, { id: summId, role: 'assistant', text: 'Đang tóm tắt...', meta: { stage: 'summarizing' } }]
                })
                // start elapsed counter for summarizing bubble
                currentSummIdRef.current = summId
                currentSummStartRef.current = Date.now()
                setStreamElapsedSec(0)
                if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current) }
                streamTimerRef.current = window.setInterval(() => {
                  setStreamElapsedSec(prev => (prev === null ? 1 : prev + 1))
                }, 1000)
            } else if (ev === 'stream') {
              const inner = parsed?.chunk ?? parsed
              if (inner) {
                const s = String(inner||'')
                const parts = s.split(/\r?\n/).map(l=>l).filter(Boolean)
                let appended = ''
                for (const line of parts) {
                  try {
                    const j = JSON.parse(line)
                    if (j === null) {
                      // ignore
                    } else if (typeof j === 'object') {
                      appended += (j.response ?? j.text ?? (typeof j === 'string' ? j : ''))
                    } else {
                      // primitive (number, boolean, string) — append its string form
                      appended += String(j)
                    }
                  } catch {
                    appended += line
                  }
                }
                if (appended) setMessages(prev => prev.map(pm => {
                  if (pm.meta?.stage === 'summarizing') {
                    const placeholder = 'Đang tóm tắt...'
                    const current = pm.text || ''
                    const newText = current === placeholder ? appended : (current + appended)
                    return { ...pm, text: newText }
                  }
                  return pm
                }))
              }
            } else if (ev === 'done') {
              const res = parsed
              // compute elapsed based on start time (more reliable) and persist into bubble meta
              const start = currentSummStartRef.current
              const computed = start ? Math.round((Date.now() - start) / 1000) : (streamElapsedSec ?? null)
              const elapsed = computed
              if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current); streamTimerRef.current = null }
              const summId = currentSummIdRef.current
              currentSummIdRef.current = null
              currentSummStartRef.current = null
              setMessages(prev => {
                let found = false
                const next = prev.map(pm => {
                  if (pm.meta?.stage === 'summarizing') {
                    found = true
                    const accumulated = (pm.text || '').trim()
                    const finalText = (res?.response && String(res.response).trim()) ? String(res.response) : (accumulated || 'Không có phản hồi')
                    const newMeta = { ...(res?.used || {}), elapsedSec: elapsed }
                    return { ...pm, text: finalText, meta: newMeta }
                  }
                  return pm
                })
                if (!found) return [...next, { id: String(Date.now() + 2), role: 'assistant', text: res?.response || 'Không có phản hồi', meta: { ...(res?.used || {}), elapsedSec: elapsed } }]
                return next
              })
              // stop showing live streamElapsedSec after we've persisted it
              setStreamElapsedSec(null)
            }
          } catch (err: any) {
            setMessages(m => [...m, { role: 'assistant', text: 'Lỗi khi xử lý stream: ' + err.message }])
          }
        }
      }
    } catch (e: any) {
      if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current); streamTimerRef.current = null }
      setStreamElapsedSec(null)
      setMessages(m => [...m, { role: 'assistant', text: 'Lỗi khi gọi API: ' + (e?.message || String(e)) }])
    } finally {
      clearTimeout(to)
      if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current); streamTimerRef.current = null }
      setStreamElapsedSec(null)
      setLoading(false)
    }
  }

  function newChat() {
    setMessages([])
  }

  return (
    <div className="chat-shell">
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
        <div style={{fontWeight:700}}>Nhẫn Mini</div>
        <div>
          <button className="button" onClick={newChat}>Tạo chat mới</button>
        </div>
      </div>

      <div className="center-greet">
        {messages.length === 0 ? (
          <div>
            <h2>Xin chào, mình là Nhẫn Mini</h2>
            <div>Mình có thể giúp gì cho bạn?</div>
          </div>
        ) : null}
      </div>

      <div ref={containerRef} className="chat-area" style={{flex: 1, overflowY: 'auto', paddingBottom: 8}}>
        {messages.map((m, i) => {
            const isAssistant = m.role === 'assistant'
            return (
              <div key={m.id || i} style={{display:'flex',flexDirection:'column',alignItems: isAssistant ? 'flex-end' : 'flex-start', gap:6}}>
                <div className={"bubble " + (m.role === 'user' ? 'user' : 'assistant')}>
                  <div style={{display:'flex',alignItems:'center',gap:8,fontWeight:700, fontSize:12, marginBottom:6}}>
                    <div>{m.role === 'user' ? 'Bạn' : 'Trợ lý'}</div>
                    {isAssistant && (
                      (m.meta?.stage === 'summarizing' && m.id && m.id === currentSummIdRef.current) ? (
                        <div style={{fontSize:12, color:'#0b7285', marginLeft:8, marginRight:6}}>({streamElapsedSec ?? 0}s)</div>
                      ) : (m.meta?.elapsedSec != null ? (
                        <div style={{fontSize:12, color:'#0b7285', marginLeft:8, marginRight:6}}>({m.meta.elapsedSec}s)</div>
                      ) : null)
                    )}
                  </div>
                  <div>
                    {(() => {
                      const finalText = m.text || ''
                      const showMarkdown = (m.meta?.elapsedSec != null) && isLikelyMarkdown(finalText)
                      if (showMarkdown) return <div dangerouslySetInnerHTML={{ __html: renderMarkdown(finalText) }} />

                      // plain text: linkify URLs and optionally fetch titles
                      return linkifyRender(finalText, m, titleCacheRef, setMessages)
                    })()}

                    {/* Show analysis titles (sources) when present */}
                    {m.meta?.stage === 'analysis' && Array.isArray(m.meta?.titles) && m.meta.titles.length > 0 && (() => {
                      const all = m.meta.titles as any[]
                      const total = all.length
                      const maxShow = 5
                      const shown = all.slice(0, maxShow)
                      return (
                        <div style={{marginTop:8,fontSize:13,color:'#333'}}>
                          <div style={{fontSize:12,color:'#555',marginBottom:6}}>Tìm kiếm — nguồn ({total} kết quả):</div>
                          {shown.map((t:any, idx:number) => (
                            <div key={idx} style={{marginBottom:6}}>
                              <div style={{fontWeight:700,fontSize:13}}>{idx+1}. {typeof t === 'string' ? t : (t.title || t)}</div>
                            </div>
                          ))}
                          {total > maxShow && (
                            <div style={{marginTop:6,fontSize:13,color:'#555'}}>và {total - maxShow} kết quả khác</div>
                          )}
                        </div>
                      )
                    })()}
                    {/* If summarizing has been running too long, show a friendly warning */}
                    {isAssistant && m.meta?.stage === 'summarizing' && m.id && m.id === currentSummIdRef.current && streamElapsedSec != null && streamElapsedSec > 60 && (
                      <div style={{marginTop:8,color:'#f97316',fontSize:13}}>Máy chủ đang bận hoặc quá tải, tốc độ có thể chậm — vui lòng dừng và thử lại nếu chờ quá lâu.</div>
                    )}
                  </div>
                </div>
              </div>
            )
        })}
      </div>

      

      <div style={{display:'flex',gap:8,marginTop:8, alignItems: 'center'}}>
        <input className="input" placeholder="Nhập câu hỏi..." value={input} onChange={e=>setInput(e.target.value)} disabled={loading} onKeyDown={e=>{
          if (e.key === 'Enter') {
            e.preventDefault()
            const trimmed = (input || '').trim()
            if (!loading && trimmed && !(trimmed.length > (maxQuestionLength || 500))) send()
          }
        }} style={{flex:1,minWidth:0}} />
        <button style={{flex:'0 0 auto'}} className={"button " + (loading || !input.trim() ? 'disabled' : '')} onClick={send} disabled={loading || !input.trim()}> {loading ? 'Đang...' : 'Gửi'}</button>
      </div>
      <div style={{marginTop:12,fontSize:12,color:'#666',textAlign:'center'}}>
        Nhẫn Mini là sản phẩm thử nghiệm xem trước — có thể còn sai sót. Vui lòng kiểm tra thông tin trước khi sử dụng.
      </div>
    </div>
  )
}
