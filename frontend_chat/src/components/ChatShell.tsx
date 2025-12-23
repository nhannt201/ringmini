import React, { useEffect, useState } from 'react'
import { isLikelyMarkdown, renderMarkdown } from '../utils/markdown'
import { linkifyRender } from '../utils/linkify'

export default function ChatShell({ messages, containerRef, currentSummIdRef, streamElapsedSec, titleCacheRef, setMessages, onShowAnalysis, onRetry }:
  { messages:any[], containerRef:any, currentSummIdRef:any, streamElapsedSec:number|null, titleCacheRef:any, setMessages:any, onShowAnalysis?: (titles:string[])=>void, onRetry?: (text:string)=>void }){

  const [isMobile, setIsMobile] = useState<boolean>(false)
  useEffect(() => {
    const update = () => setIsMobile(typeof window !== 'undefined' ? window.innerWidth <= 768 : false)
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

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
                    <div>{m.role === 'user' ? 'Bạn' : 'Nhẫn Nhỏ'}</div>
                    {/* cached badge when message used cache */}
                    {isAssistant && (m.meta?.cached === true || m.meta?.used?.cached === true || m.meta?.used?.cache_id) ? (
                      <div className="cached-badge" title={m.meta?.used?.cache_id ? `Mã cache: ${m.meta.used.cache_id}` : 'Từ bộ nhớ đệm'}>Từ bộ nhớ đệm</div>
                    ) : null}
                    {isAssistant && (m.meta?.used?.fallback === true || m.meta?.used?.fallback) ? (
                      <div className="cached-badge" title={m.meta?.used?.fallback_model ? `Fallback model: ${m.meta.used.fallback_model}` : 'Trợ giúp LLM (fallback)'}>Trợ giúp LLM</div>
                    ) : null}
                    {isAssistant && (
                      (m.meta?.stage === 'summarizing' && m.id && m.id === currentSummIdRef.current && streamElapsedSec != null && streamElapsedSec > 0) ? (
                        <div style={{fontSize:12, color:'#0b7285', marginLeft:8, marginRight:6}}>({streamElapsedSec} giây)</div>
                      ) : (m.meta?.elapsedSec != null && Number(m.meta.elapsedSec) > 0 ? (
                        <div style={{fontSize:12, color:'#0b7285', marginLeft:8, marginRight:6}}>({m.meta.elapsedSec} giây)</div>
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
                        const content = (finalText || '').trim()
                        // animated dots helper (1-3 dots)
                        const AnimatedDots = ({ active }: { active: boolean }) => {
                          const [count, setCount] = useState(0)
                          useEffect(() => {
                            if (!active) { setCount(0); return }
                            setCount(1)
                            const iv = setInterval(() => setCount(c => (c >= 3 ? 1 : c + 1)), 500)
                            return () => clearInterval(iv)
                          }, [active])
                          const dots = '..'.repeat(count)
                          return <span style={{display:'inline'}}>{dots}</span>
                        }

                        const isActiveStream = m.id && m.id === currentSummIdRef.current && streamElapsedSec != null

                        return (
                          <div>
                            {content ? (
                              // render partial/streaming content as markdown if it looks like markdown,
                              // otherwise use linkifyRender to keep links clickable while streaming
                              isLikelyMarkdown(content) ? (
                                <div style={{display:'inline'}} dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />
                              ) : (
                                  <span>{linkifyRender(content, m, titleCacheRef, setMessages)}</span>
                                )
                            ) : (
                              <div style={{color:'var(--color-fg)', fontWeight:400, display:'inline'}}>Đang tổng hợp<AnimatedDots active={!!isActiveStream} /></div>
                            )}
                            {m.id && m.id === currentSummIdRef.current && streamElapsedSec != null && streamElapsedSec > 35 && (
                              <div style={{marginTop:8,color:'#f97316',fontSize:13}}>Máy chủ đang bận hoặc quá tải, tốc độ có thể chậm — vui lòng thử lại nếu chờ quá lâu.</div>
                            )}
                          </div>
                        )
                      }

                      // fallback: a temporary assistant message shown before a later LLM answer
                      if (m.meta?.stage === 'fallback') {
                        const content = (finalText || '').trim()
                        return (
                          <div>
                            {content ? (
                              <div style={{color:'#333'}}>{linkifyRender(content, m, titleCacheRef, setMessages)}</div>
                            ) : (
                              <div style={{textAlign:'center', padding:12, maxWidth:320}}>
                                <div style={{fontSize:16,fontWeight:700,marginBottom:8,color:'#000'}}>Đang gọi LLM để hỗ trợ.</div>
                              </div>
                            )}
                          </div>
                        )
                      }

                      // default: plain text
                      if (m.meta?.error) {
                        return (
                          <div>
                            <div style={{color:'#b91c1c', fontWeight:700, marginBottom:6}}>Đã xảy ra sự cố khi xử lý yêu cầu.</div>
                            <div style={{display:'flex',gap:8,alignItems:'center'}}>
                              <div style={{color:'#374151'}}>Có thể do kết nối tới máy chủ. Vui lòng thử lại.</div>
                              {onRetry && m.meta?.canRetry ? (
                                <button className="button" style={{marginLeft:8}} onClick={() => onRetry(m.meta?.retryFor || '')}>Thử lại</button>
                              ) : null}
                            </div>
                          </div>
                        )
                      }
                      return <div>{finalText}</div>
                    })()}

                    {/* Show analysis titles (sources) when present inside the analysis bubble */}
                    {m.meta?.stage === 'analysis' && Array.isArray(m.meta?.titles) && m.meta.titles.length > 0 && (() => {
                      const all = m.meta.titles as any[]
                      const total = all.length
                      const maxShow = 5
                      const shown = all.slice(0, maxShow)
                      // on mobile show inline titles; on desktop show a button to reveal left-panel details
                      if (isMobile) {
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
                      }

                      // desktop: show a small muted clickable text to open left panel
                      return (
                        <div style={{marginTop:6}}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => onShowAnalysis && onShowAnalysis(all)}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onShowAnalysis && onShowAnalysis(all) }}
                            style={{fontSize:13, color:'#6b7280', cursor:'pointer', opacity:0.9, padding:'4px 0'}}
                          >
                            Xem nguồn ({total})
                          </div>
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
