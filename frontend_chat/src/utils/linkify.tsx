import React from 'react'

export function linkifyRender(finalText: string, msg: any, titleCacheRef: React.MutableRefObject<Record<string,string|null>>, setMessages: (fn: any)=>void) {
  if (!finalText) return finalText
  const urlRegex = /((https?:\/\/)?[\w.-]+\.[a-z]{2,6}(?:\/[\w\-./?%&=+#]*)?)/ig
  const parts: any[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = urlRegex.exec(finalText)) !== null) {
    const url = match[0]
    const idx = match.index
    if (idx > lastIndex) parts.push(finalText.slice(lastIndex, idx))
    const href = /^https?:\/\//i.test(url) ? url : ('http://' + url)
    const display = titleCacheRef.current[href] ?? url
    parts.push(<a key={idx} href={href} target="_blank" rel="noopener noreferrer" style={{color:'#0b5394'}}>{display}</a>)
    if (msg.meta?.elapsedSec != null && titleCacheRef.current[href] === undefined) {
      // mark as pending to avoid duplicate fetches
      titleCacheRef.current[href] = null
      fetch('/api/fetch-title?url=' + encodeURIComponent(href)).then(r=>r.json()).then(j=>{
        const t = j?.title || null
        // store title (or null) and trigger a re-render so anchors keep href but display the title
        titleCacheRef.current[href] = t || null
        try { setMessages((prev:any)=> prev.map((pm:any)=> pm)) } catch {}
      }).catch(()=>{ titleCacheRef.current[href] = null })
    }
    lastIndex = idx + url.length
  }
  if (lastIndex < finalText.length) parts.push(finalText.slice(lastIndex))
  if (parts.length === 0) return <div style={{whiteSpace:'pre-wrap'}}>{finalText}</div>
  return <div style={{whiteSpace:'pre-wrap'}}>{parts.map((p,i)=> typeof p === 'string' ? <span key={i}>{p}</span> : p )}</div>
}
