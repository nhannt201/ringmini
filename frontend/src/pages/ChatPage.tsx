import React, { useState, useEffect, useRef } from 'react'
import api from '@/api'
import useCollectionStore from '@/stores/collectionStore'
import useCategoryStore from '@/stores/categoryStore'

export default function ChatPage(){
  const selected = useCollectionStore((s:any)=>s.selected)
  const selectedCategory = useCategoryStore((s:any)=>s.selected)
  const [messages, setMessages] = useState<Array<{id?:string, role:'user'|'assistant', text:string, meta?:any}>>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [resultLimit, setResultLimit] = useState(5)
  const [scoreThreshold, setScoreThreshold] = useState(0.05)
  const [maxQuestionLength, setMaxQuestionLength] = useState(500)
  const [semanticThreshold, setSemanticThreshold] = useState(0.35)
  const [semanticContentThreshold, setSemanticContentThreshold] = useState(0.35)
  const [semanticBatchSize, setSemanticBatchSize] = useState(64)
  const [semanticRequireContentMatch, setSemanticRequireContentMatch] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(()=>{ (async ()=>{
    try{
      const r = await api.get('/chat/settings')
      const d = r.data || {}
      setResultLimit(d.result_limit ?? d.top_k ?? d.topK ?? 5)
      setScoreThreshold(d.score_threshold || d.scoreThreshold || 0.05)
      setMaxQuestionLength(d.max_question_length || d.maxQuestionLength || 500)
      setSemanticThreshold(d.semantic_threshold ?? d.semanticThreshold ?? 0.35)
      setSemanticContentThreshold(d.semantic_content_threshold ?? d.semanticContentThreshold ?? d.semantic_threshold ?? d.semanticThreshold ?? 0.35)
      setSemanticBatchSize(d.semantic_batch_size ?? d.semanticBatchSize ?? 64)
      setSemanticRequireContentMatch(Boolean(d.semantic_require_content_match ?? d.semanticRequireContentMatch ?? false))
    }catch(e){}
  })() }, [])

  // Auto-scroll to bottom whenever messages change
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    // ensure scrolling after DOM update
    try {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    } catch {
      el.scrollTop = el.scrollHeight
    }
  }, [messages])

  async function send() {
    const q = (input || '').trim()
    if (!q) return
    const userMsg = { role: 'user' as const, text: q }
    setMessages(m => [...m, userMsg])
    setInput('')
    setLoading(true)

    // validate length
    if (q.length > (maxQuestionLength || 500)) {
      setMessages(m => [...m, { role: 'assistant', text: `Câu hỏi quá dài (tối đa ${(maxQuestionLength || 500)} ký tự)` }])
      setLoading(false)
      return
    }

    const body: any = { query: q, result_limit: resultLimit, scoreThreshold, stream: true }
    if (selected?.type) body.collectionType = selected.type
    else body.collectionId = selected?.id
    if (selectedCategory?.id) body.categoryId = selectedCategory.id

    const analysisId = String(Date.now())
    setMessages(m => [...m, { id: analysisId, role: 'assistant', text: `Đang tìm kiếm thông tin cho câu hỏi...`, meta: { stage: 'analysis', titles: [], collapsed: false } }])

    const controller = new AbortController()
    const TIMEOUT_MS = 60000
    const to = setTimeout(() => {
      try { controller.abort() } catch {}
      setMessages(prev => prev.map(msg => msg.id === analysisId ? ({ ...msg, text: 'Tóm tắt quá lâu — vui lòng thử lại sau', meta: { ...msg.meta, collapsed: false, timeout: true } }) : msg))
      setMessages(prev => [...prev, { role: 'assistant', text: 'Tóm tắt thất bại: thời gian chờ (60s). Vui lòng thử lại.' }])
    }, TIMEOUT_MS)

    try {
      const resp = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal })
      if (!resp.ok) {
        const txt = await resp.text()
        throw new Error('stream failed: ' + txt)
      }

      const reader = resp.body?.getReader()
      if (!reader) throw new Error('no stream reader')
      const dec = new TextDecoder()
      let buf = ''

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
              setMessages(prev => prev.map(msg => msg.id === analysisId ? ({ ...msg, meta: { ...msg.meta, titles } }) : msg))
            } else if (ev === 'hits') {
              // ignore detailed hit snippets in UI; keep hits in meta if needed
              const hit = parsed?.hit
              if (hit) {
                setMessages(prev => prev.map(msg => {
                  if (msg.id !== analysisId) return msg
                  const hits = Array.isArray(msg.meta?.hits) ? [...msg.meta.hits, hit] : [hit]
                  return { ...msg, meta: { ...msg.meta, hits } }
                }))
              }
            } else if (ev === 'summarizing') {
              // create a separate summarizing bubble if not already present
              const summId = String(Date.now() + 1)
              setMessages(prev => {
                const exists = prev.some(pm => pm.meta?.stage === 'summarizing')
                if (exists) return prev
                // attach summarizingId to analysis meta for traceability
                const next = prev.map(pm => pm.id === analysisId ? ({ ...pm, meta: { ...pm.meta, summarizingId: summId } }) : pm)
                // create an empty summarizing bubble (we'll stream text into it)
                return [...next, { id: summId, role: 'assistant', text: '', meta: { stage: 'summarizing' } }]
              })
            } else if (ev === 'stream') {
              // streaming chunk from LLM: expected shape { chunk: string }
              const inner = parsed?.chunk ?? parsed
              if (inner) {
                // split lines and try to parse JSON per line; append any `response` or `text` fields
                const s = String(inner||'')
                const lines = s.split(/\r?\n/).map(l=>l).filter(Boolean)
                let appended = ''
                for (const line of lines) {
                  try {
                    const j = JSON.parse(line)
                    appended += (j.response ?? j.text ?? (typeof j === 'string' ? j : ''))
                  } catch (e) {
                    // not JSON, append raw
                    appended += line
                  }
                }
                if (appended) {
                  setMessages(prev => prev.map(pm => pm.meta?.stage === 'summarizing' ? ({ ...pm, text: (pm.text || '') + appended }) : pm))
                }
              }
            } else if (ev === 'done') {
              const res = parsed
              setMessages(prev => {
                let found = false
                const next = prev.map(pm => {
                  if (pm.meta?.stage === 'summarizing') {
                    found = true
                    // prefer accumulated bubble text if server final response is empty
                    const accumulated = (pm.text || '').trim()
                    const finalText = (res?.response && String(res.response).trim()) ? String(res.response) : (accumulated || 'Không có phản hồi')
                    return { ...pm, text: finalText, meta: res?.used || {} }
                  }
                  return pm
                })
                if (!found) {
                  return [...next, { id: String(Date.now() + 2), role: 'assistant', text: res?.response || 'Không có phản hồi', meta: res?.used || {} }]
                }
                return next
              })
            } else {
              // if parsed contains a `chunk` field but event wasn't 'stream', handle it similarly
              if (parsed && parsed.chunk) {
                const s = String(parsed.chunk || '')
                const lines = s.split(/\r?\n/).map(l=>l).filter(Boolean)
                let appended = ''
                for (const line of lines) {
                  try { const j = JSON.parse(line); appended += (j.response ?? j.text ?? (typeof j === 'string' ? j : '')) } catch { appended += line }
                }
                if (appended) setMessages(prev => prev.map(pm => pm.meta?.stage === 'summarizing' ? ({ ...pm, text: (pm.text||'') + appended }) : pm))
                else {
                  // ignore unknown non-JSON notes to avoid clutter
                }
              } else {
                // ignore plain data notes to avoid printing raw JSON chunks
              }
            }
          } catch (err: any) {
            setMessages(m => [...m, { role: 'assistant', text: 'Lỗi khi xử lý stream: ' + err.message }])
          }
        }
      }
    } catch (e: any) {
      if (!(e && (e.name === 'AbortError' || e.message === 'The user aborted a request.'))) {
        setMessages(m => [...m, { role: 'assistant', text: 'Lỗi khi gọi API: ' + (e?.response?.data?.error || e.message) }])
      }
    } finally {
      clearTimeout(to)
      setLoading(false)
    }
  }

  return (
    <div>
      <h3>Trò chuyện</h3>
      <div style={{display:'flex',gap:12,alignItems:'center',marginBottom:12}}>
        <div>Bộ sưu tập: <strong>{selected?.name||'—'}</strong></div>
        <div>Danh mục: <strong>{selectedCategory?.name||'Tất cả'}</strong></div>
        <label style={{marginLeft:12}}>Giới hạn kết quả: <input type="number" value={resultLimit} onChange={e=>setResultLimit(Number(e.target.value)||1)} style={{width:80}}/></label>
        <label>Ngưỡng tin cậy: <input type="number" step="0.01" value={scoreThreshold} onChange={e=>setScoreThreshold(Number(e.target.value)||0)} style={{width:100}}/></label>
      </div>

      <div ref={containerRef} style={{border:'1px solid #eee',padding:12,minHeight:240,maxHeight:480,overflow:'auto',display:'flex',flexDirection:'column',gap:12}}>
        {messages.map((m,i)=> {
          const isUser = m.role === 'user'
          const stage = m.meta?.stage
          const containerStyle: React.CSSProperties = { display:'flex', justifyContent: isUser ? 'flex-end' : 'flex-start' }
          const bubbleStyle: React.CSSProperties = { maxWidth: '75%', padding:12, borderRadius:12, background: isUser ? '#e6f7ff' : '#f3f4f6', color:'#111', whiteSpace:'pre-wrap' }
          if (stage === 'analysis') {
            bubbleStyle.fontStyle = 'normal'
            bubbleStyle.fontSize = 14
            // keep assistant bubble background consistent; indicate analysis with subtle accent
            bubbleStyle.borderLeft = '4px solid #f59e0b'
            bubbleStyle.paddingLeft = 10
          }
          // Keep summarizing bubble visually consistent with regular assistant replies
          if (stage === 'summarizing') {
            // no special italic/left-accent styling so streamed text matches final answer style
          }
          return (
            <div key={m.id || i} style={containerStyle}>
              <div style={bubbleStyle}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:6}}>
                  <div style={{fontWeight:700, fontSize:12, color:'#333'}}>{isUser ? 'Bạn' : 'Nhẫn Mini (Ringmini)'}</div>
                  {/* show expand/collapse for analysis titles */}
                  
                </div>
                <div style={{whiteSpace:'pre-wrap'}}>
                  {m.text}
                  {/* Analysis message: show only titles if present */}
                  {m.meta?.stage === 'analysis' && Array.isArray(m.meta?.titles) && m.meta.titles.length > 0 && (
                    <div style={{marginTop:8,fontSize:13,color:'#333'}}>
                      <div style={{fontSize:12,color:'#555',marginBottom:6}}>Tìm kiếm — nguồn ({m.meta.titles.length} kết quả):</div>
                      {m.meta.titles.map((t:any, idx:number) => (
                        <div key={idx} style={{marginBottom:6}}>
                          <div style={{fontWeight:700,fontSize:13}}>{idx+1}. {typeof t === 'string' ? t : (t.title || t)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Summarizing bubble shows its own message (handled as separate message objects) */}
                </div>
                {m.meta && m.meta.stage !== 'analysis' && m.meta.stage !== 'summarizing' && m.meta && Object.keys(m.meta||{}).length > 0 && (
                  <div style={{fontSize:12,color:'#666',marginTop:8}}>Đã dùng: {JSON.stringify(m.meta)}</div>
                )}
              </div>
            </div>
          )
        })}
      </div>


      <div style={{display:'flex',gap:8,marginTop:12,flexDirection:'column'}}>
        <div style={{flex:1, minWidth:0}}>
          <input placeholder="Nhập câu hỏi hoặc từ khóa" value={input} onChange={e=>setInput(e.target.value)} style={{width:'100%',maxWidth:'100%',boxSizing:'border-box'}} onKeyDown={e=>{ if (e.key === 'Enter' && !(input.length > (maxQuestionLength||500))) send() }} />
          <div style={{fontSize:12,color: input.length > (maxQuestionLength||500) ? '#ef4444' : '#666', marginTop:6}}>
            {input.length} / {maxQuestionLength}
            {input.length > (maxQuestionLength||500) ? <span style={{display:'block',color:'#ef4444',marginTop:4}}>Vượt quá {input.length - (maxQuestionLength||500)} ký tự</span> : null}
          </div>
        </div>
        <div style={{alignSelf:'flex-end'}}>
          <button onClick={send} disabled={loading || !(input||'').trim() || (input.length > (maxQuestionLength||500))}>{loading ? 'Đang...' : 'Gửi'}</button>
        </div>
      </div>
    </div>
  )
}
