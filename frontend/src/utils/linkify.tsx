import React from 'react'
import api from '@/api'

export function linkifyRender(text: string, msg: any, titleCacheRef: React.MutableRefObject<Record<string,string|null>>, setMessages: (fn: any)=>void, replaceWithTitle = true) {
  if (!text) return text
  const urlRegex = /((https?:\/\/)?[\w.-]+\.[a-z]{2,6}(?:\/[\w\-./?%&=+#]*)?)/ig
  const parts: any[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = urlRegex.exec(text)) !== null) {
    const url = match[0]; const idx = match.index
    if (idx > lastIndex) parts.push(text.slice(lastIndex, idx))
    const href = /^https?:\/\//i.test(url) ? url : ('http://' + url)
    const display = titleCacheRef.current[href] ?? url
    parts.push(<a key={idx} href={href} target="_blank" rel="noopener noreferrer">{display}</a>)
    if (replaceWithTitle && msg && msg.meta && msg.meta.stage !== 'summarizing' && titleCacheRef.current[href] === undefined) {
      titleCacheRef.current[href] = null
      api.get('/fetch-title', { params: { url: href } }).then(r=>{ const t = r.data?.title; if (t) {
        setMessages((prev:any)=> prev.map((pm:any)=> pm === msg ? ({ ...pm, text: (pm.text||'').replace(url, t) }) : pm))
        titleCacheRef.current[href] = t
      } }).catch(()=>{ titleCacheRef.current[href] = null })
    }
    lastIndex = idx + url.length
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex))
  if (parts.length === 0) return text
  return <>{parts.map((p,i)=> typeof p === 'string' ? <span key={i}>{p}</span> : p)}</>
}
