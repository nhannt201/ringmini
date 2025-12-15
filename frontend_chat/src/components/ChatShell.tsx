import React from 'react'
import { isLikelyMarkdown, renderMarkdown } from '../utils/markdown'
import { linkifyRender } from '../utils/linkify'

export default function ChatShell({ messages, containerRef, currentSummIdRef, streamElapsedSec, titleCacheRef, setMessages }:
  { messages:any[], containerRef:any, currentSummIdRef:any, streamElapsedSec:number|null, titleCacheRef:any, setMessages:any }){

  return (
    <div className={'chat-shell full'}>
      <div ref={containerRef} className="chat-area" style={{flex:1, overflowY: 'auto', paddingBottom: 8}}>
        {messages.map((m, i) => {
            const isAssistant = m.role === 'assistant'
            const align = m.role === 'assistant' ? 'flex-end' : 'flex-start'
            return (
              <div key={m.id || i} style={{display:'flex',flexDirection:'column',alignItems: align, gap:6}}>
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
                      const isSummarizing = m.meta?.stage === 'summarizing'
                      const isDone = (m.meta && m.meta.elapsedSec != null)
                      const showMarkdown = isDone && isLikelyMarkdown(finalText)
                      if (showMarkdown) return <div dangerouslySetInnerHTML={{ __html: renderMarkdown(finalText) }} />

                      if (isDone) return linkifyRender(finalText, m, titleCacheRef, setMessages)

                      // if summarizing, show inline summarizing block (streaming text + warning)
                      if (isSummarizing) {
                        return (
                          <div style={{marginTop:8}}>
                            <div className="summarizing-inline" style={{border:'none', background:'transparent', boxShadow:'none', padding:0}}>
                              <div className="summarizing-inline-body"><div className="summarizing-text">{finalText || 'Đang tóm tắt...'}</div></div>
                            </div>
                            {m.id && m.id === currentSummIdRef.current && streamElapsedSec != null && streamElapsedSec > 60 && (
                              <div style={{marginTop:8,color:'#f97316',fontSize:13}}>Máy chủ đang bận hoặc quá tải, tốc độ có thể chậm — vui lòng dừng và thử lại nếu chờ quá lâu.</div>
                            )}
                          </div>
                        )
                      }

                      // default: plain text
                      return <div>{finalText}</div>
                    })()}

                    {/* Show analysis titles (sources) when present inside the analysis bubble */}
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

                  </div>
                </div>
              </div>
            )
        })}
      </div>
    </div>
  )
}
