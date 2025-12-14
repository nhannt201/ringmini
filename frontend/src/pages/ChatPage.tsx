import React, { useState, useEffect } from 'react'
import api from '@/api'
import useCollectionStore from '@/stores/collectionStore'
import useCategoryStore from '@/stores/categoryStore'

export default function ChatPage(){
  const selected = useCollectionStore((s:any)=>s.selected)
  const selectedCategory = useCategoryStore((s:any)=>s.selected)
  const [messages, setMessages] = useState<Array<{id?:string, role:'user'|'assistant', text:string, meta?:any}>>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [topK, setTopK] = useState(5)
  const [scoreThreshold, setScoreThreshold] = useState(0.05)
  const [maxQuestionLength, setMaxQuestionLength] = useState(500)

  useEffect(()=>{ (async ()=>{
    try{
      const r = await api.get('/chat/settings')
      const d = r.data || {}
      setMaxQuestionLength(d.max_question_length || d.maxQuestionLength || 500)
    }catch(e){}
  })() }, [])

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

    const body: any = { query: q, topK, scoreThreshold, stream: true }
    if (selected?.type) body.collectionType = selected.type
    else body.collectionId = selected?.id
    if (selectedCategory?.id) body.categoryId = selectedCategory.id

    const analysisId = String(Date.now())
    setMessages(m => [...m, { id: analysisId, role: 'assistant', text: `Đang phân tích "${q}"...`, meta: { stage: 'analysis', titles: [], collapsed: false } }])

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
              setMessages(prev => prev.map(msg => msg.id === analysisId ? ({ ...msg, meta: { ...msg.meta, titles, hits: msg.meta?.hits || [], summarizing: false } }) : msg))
            } else if (ev === 'hits') {
              const hit = parsed?.hit
              if (hit) {
                setMessages(prev => prev.map(msg => {
                  if (msg.id !== analysisId) return msg
                  const hits = Array.isArray(msg.meta?.hits) ? [...msg.meta.hits, hit] : [hit]
                  return { ...msg, meta: { ...msg.meta, hits } }
                }))
              }
            } else if (ev === 'summarizing') {
              // collapse the results preview and show a clear summarizing header
              setMessages(prev => prev.map(msg => msg.id === analysisId ? ({ ...msg, text: 'Đang tóm tắt...', meta: { ...msg.meta, summarizing: true, collapsed: true, stage: 'summarizing' } }) : msg))
            } else if (ev === 'done') {
              const res = parsed
              setMessages(prev => prev.map(msg => msg.id === analysisId ? ({ ...msg, meta: { ...msg.meta, collapsed: true } }) : msg))
              setMessages(prev => [...prev, { id: String(Date.now() + 2), role: 'assistant', text: res?.response || 'Không có phản hồi', meta: res?.used || {} }])
            } else {
              setMessages(m => [...m, { role: 'assistant', text: String(data || ''), meta: { stage: 'note' } }])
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
        <label style={{marginLeft:12}}>Top-K: <input type="number" value={topK} onChange={e=>setTopK(Number(e.target.value)||1)} style={{width:80}}/></label>
        <label>Ngưỡng tin cậy: <input type="number" step="0.01" value={scoreThreshold} onChange={e=>setScoreThreshold(Number(e.target.value)||0)} style={{width:100}}/></label>
      </div>

      <div style={{border:'1px solid #eee',padding:12,minHeight:240,maxHeight:480,overflow:'auto',display:'flex',flexDirection:'column',gap:12}}>
        {messages.map((m,i)=> {
          const isUser = m.role === 'user'
          const stage = m.meta?.stage
          const containerStyle: React.CSSProperties = { display:'flex', justifyContent: isUser ? 'flex-end' : 'flex-start' }
          const bubbleStyle: React.CSSProperties = { maxWidth: '75%', padding:12, borderRadius:12, background: isUser ? '#e6f7ff' : '#f3f4f6', color:'#111', whiteSpace:'pre-wrap' }
          if (stage === 'analysis') {
            bubbleStyle.fontStyle = 'normal'
            bubbleStyle.fontSize = 14
            // keep assistant bubble background consistent; indicate analysis with left accent
            bubbleStyle.borderLeft = '4px solid #f59e0b'
            bubbleStyle.paddingLeft = 10
          }
          if (stage === 'summarizing') {
            bubbleStyle.fontStyle = 'italic'
            bubbleStyle.fontSize = 13
            // keep assistant bubble background consistent; indicate summarizing with left accent
            bubbleStyle.borderLeft = '4px solid #60a5fa'
            bubbleStyle.paddingLeft = 10
            bubbleStyle.opacity = 0.95
          }
          return (
            <div key={m.id || i} style={containerStyle}>
              <div style={bubbleStyle}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:6}}>
                  <div style={{fontWeight:700, fontSize:12, color:'#333'}}>{isUser ? 'Bạn' : 'Trợ lý'}</div>
                  {/* show expand/collapse for analysis titles */}
                  {(m.meta?.stage === 'analysis' || m.meta?.summarizing) && (
                    <button onClick={() => {
                      setMessages(prev => prev.map(pm => pm.id === m.id ? ({ ...pm, meta: { ...(pm.meta||{}), collapsed: !pm.meta?.collapsed } }) : pm))
                    }} style={{fontSize:12, padding:'4px 8px'}}>{m.meta?.collapsed ? 'Mở rộng' : 'Thu gọn'}</button>
                  )}
                </div>
                <div style={{whiteSpace:'pre-wrap'}}>
                    {m.text}
                      {(m.meta?.stage === 'analysis' || m.meta?.summarizing) && ((Array.isArray(m.meta?.hits) && m.meta.hits.length > 0) || (Array.isArray(m.meta?.titles) && m.meta.titles.length > 0)) && (
                        (() => {
                          const hits = Array.isArray(m.meta?.hits) && m.meta.hits.length > 0
                            ? m.meta.hits
                            : (Array.isArray(m.meta?.titles) ? m.meta.titles.map((t:any)=>({ title: t.title || t, snippet: '' })) : []);
                          const count = hits.length
                          const preview = hits.slice(0, 3)
                          return (
                            <div style={{marginTop:8, fontSize:13, color:'#333'}}>
                              {m.meta.collapsed ? (
                                  <div style={{color:'#666'}}>{count} kết quả — bấm Mở rộng để xem</div>
                                ) : (
                                <div>
                                  <div style={{fontSize:12,color:'#555',marginBottom:6}}>{count} kết quả</div>
                                  {preview.map((h:any, i:number)=> (
                                    <div key={i} style={{marginBottom:8}}>
                                      <div style={{fontWeight:700,fontSize:13}}>{i+1}. {h.title || h.id}</div>
                                      {h.snippet ? <div style={{fontSize:12,color:'#666',whiteSpace:'pre-wrap'}}>{(h.snippet||'').slice(0,120)}{(h.snippet||'').length>120 ? '...' : ''}</div> : null}
                                    </div>
                                  ))}
                                  {count > preview.length ? <div style={{fontSize:12,color:'#666'}}>...và {count - preview.length} kết quả nữa</div> : null}
                                </div>
                              )}
                            </div>
                          )
                        })()
                      )}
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
