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
    // strip trailing punctuation from matched URL (e.g., "example.com.")
    let stripped = url
    let suffix = ''
    while (stripped.length > 0 && /[\.\,\?\!\:\;\)\]]/.test(stripped.charAt(stripped.length-1))) {
      // move trailing punctuation to suffix (preserve order)
      suffix = stripped.charAt(stripped.length-1) + suffix
      stripped = stripped.slice(0, -1)
    }
    const href = /^https?:\/\//i.test(stripped) ? stripped : ('http://' + stripped)
    const display = titleCacheRef.current[href] ?? stripped
    parts.push(<a key={idx} href={href} target="_blank" rel="noopener noreferrer" style={{color:'#0b5394'}}>{display}</a>)
    if (suffix) parts.push(suffix)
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
