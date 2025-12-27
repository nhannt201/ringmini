export function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

export function isLikelyMarkdown(s: string) {
  if (!s) return false
  const mdHints = [/^#{1,6}\s+/m, /^```/m, /^-\s+/m, /^\*\s+/m, /\*\*.+\*\*/m, /`.+`/m, /\[.+\]\(.+\)/m]
  return mdHints.some(r => r.test(s))
}

export function renderMarkdown(s: string) {
  if (!s) return ''
  const codeBlocks: string[] = []
  let t = s.replace(/```([\s\S]*?)```/g, (_m, p1) => {
    const escaped = escapeHtml(p1)
    const idx = codeBlocks.push(`<pre><code>${escaped}</code></pre>`) - 1
    return `{{CODEBLOCK_${idx}}}`
  })

  t = escapeHtml(t)
  t = t.replace(/^######\s*(.+)$/gm, '<h6>$1</h6>')
  t = t.replace(/^#####\s*(.+)$/gm, '<h5>$1</h5>')
  t = t.replace(/^####\s*(.+)$/gm, '<h4>$1</h4>')
  t = t.replace(/^###\s*(.+)$/gm, '<h3>$1</h3>')
  t = t.replace(/^##\s*(.+)$/gm, '<h2>$1</h2>')
  t = t.replace(/^#\s*(.+)$/gm, '<h1>$1</h1>')
  t = t.replace(/\*\*(.+?)\*\*/gs, '<strong>$1</strong>')
  // replace single-star emphasis but avoid matching list markers or stars adjacent to whitespace/newline
  t = t.replace(/\*(.+?)\*/g, (m, p1, offset) => {
    const before = offset > 0 ? t[offset - 1] : ''
    const after = offset + m.length < t.length ? t[offset + m.length] : ''
    // don't treat bullets ("* ") as emphasis or lone/whitespace-only content
    if (/^\s*$/.test(p1)) return m
    if (/\s/.test(before) || /\s/.test(after)) return m
    return `<em>${p1}</em>`
  })
  t = t.replace(/`([^`]+)`/g, (_m, p1) => `<code>${p1}</code>`)
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text, url) => {
    const safeUrl = url.replace(/"/g, '%22')
    return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${text}</a>`
  })
  if (/^\s*[-*]\s+/m.test(t)) {
    // replace consecutive list-item lines with proper <ul><li>..</li></ul> blocks
    t = t.replace(/(?:^\s*[-*]\s+.*(?:\n|$))+/gm, (m) => {
      const items = m.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => `<li>${l.replace(/^\s*[-*]\s+/, '')}</li>`).join('')
      return `<ul>${items}</ul>`
    })
  }
  // convert remaining newlines to <br/> but clean up accidental <br/> around list tags
  t = t.replace(/\n/g, '<br/>')
  t = t.replace(/<\/li><br\/>/g, '</li>')
  t = t.replace(/<br\/>\s*<li>/g, '<li>')
  t = t.replace(/<ul><br\/>/g, '<ul>')
  t = t.replace(/<br\/>\s*<\/ul>/g, '</ul>')
  t = t.replace(/\{\{CODEBLOCK_(\d+)\}\}/g, (_m, id) => codeBlocks[Number(id)] || '')
  return t
}
