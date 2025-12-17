import React from 'react'

export function linkifyRender(finalText: string, msg: any, _titleCacheRef?: any, _setMessages?: any) {
  // Always return a React node. Avoid returning raw undefined which can render as "undefined".
  if (!finalText) return <div style={{whiteSpace:'pre-wrap'}}>{finalText ?? ''}</div>
  // only match domains with these allowed TLDs to avoid accidental matches
  const allowedTlds = ['com','org','net','io','ai','gov','edu','vn','xyz','dev','info']
  const tldPattern = allowedTlds.join('|')
  const urlRegex = new RegExp('((https?:\\/\\/)?[\\w.-]+\\.(?:' + tldPattern + ')(?:\\/[\\w\\-./?%&=+#]*)?)', 'ig')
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
      suffix = stripped.charAt(stripped.length-1) + suffix
      stripped = stripped.slice(0, -1)
    }
    const href = /^https?:\/\//i.test(stripped) ? stripped : ('http://' + stripped)
    // render simple anchor using the matched text (no title fetching)
    parts.push(<a key={idx} href={href} target="_blank" rel="noopener noreferrer" style={{color:'var(--color-primary)'}}>{stripped}</a>)
    if (suffix) parts.push(suffix)
    lastIndex = idx + url.length
  }
  if (lastIndex < finalText.length) parts.push(finalText.slice(lastIndex))
  if (parts.length === 0) return <div style={{whiteSpace:'pre-wrap'}}>{finalText}</div>
  return <div style={{whiteSpace:'pre-wrap'}}>{parts.map((p,i)=> typeof p === 'string' ? <span key={i}>{p}</span> : p )}</div>
}
