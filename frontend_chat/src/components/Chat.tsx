import React, { useEffect, useRef, useState } from 'react'
import { encodeForStorage, decodeFromStorage } from '../utils/storage_crypto'
import { postChat, postChatStreamXHR, fetchChatSettings, fetchSampleQuestions } from '../api'
import EmptyPrompt from './EmptyPrompt'
import ChatShell from './ChatShell'
import Logo from './Logo'
import PromptInput from './PromptInput'
import Chip from './Chip'
import Modal from './Modal'
import { Settings, Plus } from 'lucide-react'

type Msg = { id?: string, role: 'user' | 'assistant', text: string, meta?: any }

export default function Chat() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [disabledUntil, setDisabledUntil] = useState<number | null>(null)
  const [maxQuestionLength, setMaxQuestionLength] = useState(500)
  
  const [streamElapsedSec, setStreamElapsedSec] = useState<number | null>(null)
  const [thinkingElapsedSec, setThinkingElapsedSec] = useState<number | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const abortByUserRef = useRef(false)
  const streamTimerRef = useRef<number | null>(null)
  const thinkingTimerRef = useRef<number | null>(null)
  const currentSummStartRef = useRef<number | null>(null)
  const currentSummIdRef = useRef<string | null>(null)
  const currentThinkingStartRef = useRef<number | null>(null)
  const currentThinkingIdRef = useRef<string | null>(null)
  const currentRequestIdRef = useRef<string | null>(null)
  // Some models (e.g., Qwen/Ollama) emit thinking inside the main stream as <think>...</think>.
  // We split those segments client-side to render them in a separate collapsible bubble.
  const thinkTagInThinkRef = useRef(false)
  const thinkTagCarryRef = useRef('')
  const titleCacheRef = useRef<Record<string,string|null>>({})
  const [showFullHistory, setShowFullHistory] = useState(true)
  const [visibleTitles, setVisibleTitles] = useState<string[]>([])
  const titleTimersRef = useRef<number[]>([])
  const promptRef = useRef<HTMLTextAreaElement | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [useCache, setUseCache] = useState<boolean>(true)
  const [examples, setExamples] = useState<string[]>([])
  const [analysesHistory, setAnalysesHistory] = useState<{id:string,time:string,titles:string[]}[]>([])

  // computed views
  const userMessages = messages.filter(m => m.role === 'user')

  // collapsed view shows last pair: last user message and the assistant reply right after it (if any)
  const collapsedMessages = (() => {
    if (!messages.length) return []
    let lastUserIndex = -1
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') { lastUserIndex = i; break }
    }
    if (lastUserIndex === -1) return []
    const out: typeof messages = []
    out.push(messages[lastUserIndex])
    // include all assistant bubbles after the last user message until the next user message
    for (let j = lastUserIndex + 1; j < messages.length; j++) {
      if (messages[j].role === 'user') break
      if (messages[j].role === 'assistant') out.push(messages[j])
    }
    return out
  })()

  const displayedMessages = showFullHistory ? messages : collapsedMessages

  const leftAnalysis = messages.slice().reverse().find(m => m.meta?.stage === 'analysis')
  // const leftSummarizing = messages.slice().reverse().find(m => m.meta?.stage === 'summarizing')
  const MAX_CHIPS_SHOWN = 5
  const shownTitles = visibleTitles.slice(0, MAX_CHIPS_SHOWN)
  const remainingTitlesCount = Math.max(0, visibleTitles.length - shownTitles.length)
  const lastUserQuestion = userMessages.length ? userMessages[userMessages.length - 1].text : ''


  

  useEffect(() => {
    (async () => {
      const s = await fetchChatSettings()
      if (s?.max_question_length) setMaxQuestionLength(s.max_question_length)
    })()
  }, [])

  // fetch example/sample questions for suggestions
  const prevChipsVisibleRef = useRef(false)
  const fetchExamples = async () => {
    try{
      const data = await fetchSampleQuestions()
      try { console.debug('fetchExamples: received', data && (Array.isArray(data) ? data.length : Object.keys(data || {}).length)); } catch {}
      if (Array.isArray(data) && data.length>0) {
        setExamples(data.map((d:any)=>String(d.question || d)))
      } else {
        try { console.debug('fetchExamples: no example data', data); } catch {}
      }
    }catch(e){}
  }

  useEffect(()=>{ fetchExamples() }, [])

  useEffect(() => {
    try {
      const raw = localStorage.getItem('ringmini_analyses')
      if (raw) {
        const parsed = decodeFromStorage(raw) ?? (JSON.parse(raw) as any)
        if (Array.isArray(parsed)) setAnalysesHistory(parsed)
      }
    } catch {}
  }, [])

  // when chips become visible again (input empty & not loading), refresh examples
  useEffect(()=>{
    const chipsVisibleNow = !loading && !(input || '').trim()
    if (chipsVisibleNow && !prevChipsVisibleRef.current) {
      fetchExamples()
    }
    prevChipsVisibleRef.current = chipsVisibleNow
  }, [loading, input])

  // load persisted preference for cache usage
  useEffect(() => {
    try {
      const raw = localStorage.getItem('ringmini_use_cache')
      if (raw !== null) setUseCache(raw === 'true')
    } catch {}
  }, [])

  useEffect(() => {
    try { localStorage.setItem('ringmini_use_cache', useCache ? 'true' : 'false') } catch {}
  }, [useCache])

  // load persisted chat history (if any)
  useEffect(() => {
    try {
      const raw = localStorage.getItem('ringmini_chat_history')
      if (raw) {
        const parsed = decodeFromStorage(raw) ?? (JSON.parse(raw) as any)
        if (Array.isArray(parsed) && parsed.length > 0) setMessages(parsed)
      }
    } catch (err) {
      // ignore parse errors
    }
  }, [])

  // persist messages to localStorage so history is restored across reloads
  useEffect(() => {
    try { localStorage.setItem('ringmini_chat_history', encodeForStorage(messages || [])) } catch {}
  }, [messages])

  // stagger in title chips when leftAnalysis updates
  useEffect(() => {
    // clear timers and reveal new titles only when there are titles to show
    titleTimersRef.current.forEach(t => clearTimeout(t))
    titleTimersRef.current = []
    const raw = leftAnalysis?.meta?.titles || []
    // normalize to strings and deduplicate while preserving order
    const titles: string[] = []
    const seen = new Set<string>()
    ;(Array.isArray(raw) ? raw : []).forEach((t: any) => {
      const s = (typeof t === 'string') ? t : (t && (t.title ?? String(t)))
      const key = String(s || '')
      if (!seen.has(key) && key) { seen.add(key); titles.push(key) }
    })
    if (!Array.isArray(titles) || titles.length === 0) return
    // reset visible titles when we have new titles arriving
    setVisibleTitles([])
    // reveal each with a small stagger
    titles.forEach((t: string, idx: number) => {
      const to = window.setTimeout(() => {
        setVisibleTitles(prev => [...prev, t])
      }, idx * 120)
      titleTimersRef.current.push(to)
    })
    return () => { titleTimersRef.current.forEach(t => clearTimeout(t)); titleTimersRef.current = [] }
  }, [leftAnalysis?.meta?.titles])

  // simple rate-limit: no more than 1 message every 1500ms, and track per-minute cap
  const recentSends = useRef<number[]>([])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    try { el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }) } catch { el.scrollTop = el.scrollHeight }
  }, [messages])

  // If sample chips appear/disappear (examples shown above prompt), ensure scroll follows
  useEffect(() => {
    const chipsVisible = !loading && examples && examples.length > 0 && !(input || '').trim()
    if (!chipsVisible) return
    const el = containerRef.current
    if (!el) return
    try { el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }) } catch { el.scrollTop = el.scrollHeight }
  }, [examples, loading, input])

  function canSend() {
    const now = Date.now()
    if (disabledUntil && now < disabledUntil) return false
    // per-minute cap 20 messages
    recentSends.current = recentSends.current.filter(t => now - t < 60_000)
    if (recentSends.current.length >= 20) return false
    return true
  }

  async function send(overrideQ?: string) {
    const q = (overrideQ !== undefined ? String(overrideQ || '') : (input || '')).trim()
    if (!canSend()) return
    if (!q) return
    if (q.length > maxQuestionLength) {
      setMessages(m => [...m, { role: 'assistant', text: `Câu hỏi quá dài (tối đa ${maxQuestionLength} ký tự)` }])
      return
    }
    // keep full history visible when sending (preserve prior messages)
    // clear left reference chips until new analysis results arrive
    setVisibleTitles([])
    // prepare an analysis bubble immediately so the UI shows "Đang tìm kiếm..." each time
    const analysisId = String(Date.now())
    currentRequestIdRef.current = analysisId

    // reset any in-flight refs/timers to avoid reusing prior thinking/summarizing bubbles
    try {
      if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current); streamTimerRef.current = null }
      if (thinkingTimerRef.current) { window.clearInterval(thinkingTimerRef.current); thinkingTimerRef.current = null }
    } catch {}
    currentSummIdRef.current = null
    currentSummStartRef.current = null
    currentThinkingIdRef.current = null
    currentThinkingStartRef.current = null
    setStreamElapsedSec(null)
    setThinkingElapsedSec(null)
    // immediately append the user's message so it's visible, but avoid accidental duplicates
    setMessages(prev => {
      const last = prev[prev.length - 1]
      if (last && last.role === 'user' && String(last.text).trim() === q) return prev
      return [...prev, { role: 'user', text: q }]
    })
    // add a local analysis bubble so users see the searching state immediately
    setMessages(prev => {
      // append a new analysis bubble instead of removing older ones so history is preserved
      const last = prev[prev.length - 1]
      if (last && last.meta?.stage === 'analysis' && String(last.text || '').startsWith('Đang tìm kiếm')) return prev
      return [...prev, { id: analysisId, role: 'assistant', text: 'Đang tìm kiếm thông tin cho câu hỏi...', meta: { stage: 'analysis', titles: [] } }]
    })
    recentSends.current.push(Date.now())
    setInput('')
    setLoading(true)

    const controller = new AbortController()
    controllerRef.current = controller
    const TIMEOUT_MS = 300000
    const to = setTimeout(() => {
      try { controller.abort() } catch {}
    }, TIMEOUT_MS)

    try {
      let errorHandled = false
      const resp = await postChat({ query: q, stream: true, use_cache: useCache }, controller.signal)
      if (!resp.ok) {
        const txt = await resp.text()
        throw new Error('stream failed: ' + txt)
      }

      const reader = resp.body?.getReader()
      const dec = new TextDecoder()
      let buf = ''

      const insertBeforeId = (arr: Msg[], beforeId: string | null | undefined, msg: Msg) => {
        if (!beforeId) return [...arr, msg]
        const idx = arr.findIndex(m => m.id === beforeId)
        if (idx === -1) return [...arr, msg]
        return [...arr.slice(0, idx), msg, ...arr.slice(idx)]
      }

      const ensureThinkingBubble = (reqId: string) => {
        if (currentThinkingIdRef.current) return currentThinkingIdRef.current
        const thinkId = String(Date.now() + Math.floor(Math.random() * 1000))
        currentThinkingIdRef.current = thinkId
        currentThinkingStartRef.current = Date.now()
        setThinkingElapsedSec(0)
        if (thinkingTimerRef.current) { window.clearInterval(thinkingTimerRef.current) }
        thinkingTimerRef.current = window.setInterval(() => {
          setThinkingElapsedSec(prev => (prev === null ? 1 : prev + 1))
        }, 1000)
        // Insert thinking bubble before the current summarizing/answer bubble (if present)
        // so UI order is: analysis -> thinking -> summarizing(answer).
        setMessages(prev => {
          const msg: Msg = { id: thinkId, role: 'assistant', text: '', meta: { stage: 'thinking', requestId: reqId, collapsed: false, createdAt: Date.now() } }
          return insertBeforeId(prev, currentSummIdRef.current, msg)
        })
        return thinkId
      }

      const finalizeThinkingBubble = (reqId: string) => {
        const thinkingId = currentThinkingIdRef.current
        if (!thinkingId) return
        const start = currentThinkingStartRef.current
        // If we couldn't measure a duration, leave elapsed null so UI doesn't show '0 giây'
        const elapsed = start ? Math.round((Date.now() - start) / 1000) : (thinkingElapsedSec ?? null)
        if (thinkingTimerRef.current) { window.clearInterval(thinkingTimerRef.current); thinkingTimerRef.current = null }
        currentThinkingStartRef.current = null
        setThinkingElapsedSec(null)
        setMessages(prev => prev.map(pm => {
          if (pm.id !== thinkingId) return pm
          const prevMeta = pm.meta || {}
          return {
            ...pm,
            meta: {
              ...prevMeta,
              stage: 'thinking',
              requestId: prevMeta.requestId || reqId,
              elapsedSec: prevMeta.elapsedSec ?? elapsed,
              collapsed: true,
            }
          }
        }))
      }

      const splitThinkTags = (incoming: string): { thinkingText: string, answerText: string } => {
        // Keep trailing partial tag fragments to avoid leaking marker text into UI when a tag splits across chunks.
        const combinedRaw = (thinkTagCarryRef.current || '') + (incoming || '')
        thinkTagCarryRef.current = ''

        let combined = combinedRaw
        const lastLt = combined.lastIndexOf('<')
        if (lastLt !== -1) {
          const tail = combined.slice(lastLt)
          if ('<think>'.startsWith(tail) || '</think>'.startsWith(tail)) {
            thinkTagCarryRef.current = tail
            combined = combined.slice(0, lastLt)
          }
        }

        let thinkingText = ''
        let answerText = ''
        let cursor = 0
        while (cursor < combined.length) {
          const idxOpen = combined.indexOf('<think>', cursor)
          const idxClose = combined.indexOf('</think>', cursor)
          let nextIdx = -1
          let nextType: 'open' | 'close' | null = null

          if (idxOpen !== -1 && (idxClose === -1 || idxOpen < idxClose)) {
            nextIdx = idxOpen
            nextType = 'open'
          } else if (idxClose !== -1) {
            nextIdx = idxClose
            nextType = 'close'
          }

          if (nextIdx === -1 || !nextType) {
            const rest = combined.slice(cursor)
            if (thinkTagInThinkRef.current) thinkingText += rest
            else answerText += rest
            break
          }

          const before = combined.slice(cursor, nextIdx)
          if (thinkTagInThinkRef.current) thinkingText += before
          else answerText += before

          if (nextType === 'open') {
            thinkTagInThinkRef.current = true
            cursor = nextIdx + '<think>'.length
          } else {
            thinkTagInThinkRef.current = false
            cursor = nextIdx + '</think>'.length
          }
        }

        return { thinkingText, answerText }
      }

      // helper to process accumulated text buffer for SSE-like `event: X\ndata: Y\n\n` blocks
      const processBuf = () => {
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
            const reqId = currentRequestIdRef.current || analysisId
            if (ev === 'fallback') {
              const resp = parsed?.response || parsed || ''
              setMessages(prev => [...prev, { id: String(Date.now()), role: 'assistant', text: String(resp), meta: { stage: 'fallback' } }])
              continue
            }
            if (ev === 'analysis') {
              const titles = parsed?.titles || []
              const cachedFlag = Boolean(parsed?.cached === true || parsed?.used?.cached === true)
              const cacheId = parsed?.cache_id || parsed?.used?.cache_id || null
              setMessages(prev => {
                if (cachedFlag) {
                  return prev.filter(pm => pm.meta?.stage !== 'analysis')
                }
                let lastIndex = -1
                for (let i = prev.length - 1; i >= 0; i--) {
                  if (prev[i].meta?.stage === 'analysis') { lastIndex = i; break }
                }
                if (lastIndex !== -1) {
                  const copy = prev.slice()
                  copy[lastIndex] = { ...copy[lastIndex], text: 'Đang tìm kiếm thông tin cho câu hỏi...', meta: { ...copy[lastIndex].meta, titles, cached: cachedFlag, cache_id: cacheId } }
                  return copy
                }
                return [...prev, { id: analysisId, role: 'assistant', text: 'Đang tìm kiếm thông tin cho câu hỏi...', meta: { stage: 'analysis', titles, cached: cachedFlag, cache_id: cacheId } }]
              })
              try {
                if (Array.isArray(titles) && titles.length > 0) {
                  const normalized = titles.map((t: any) => (typeof t === 'string' ? t : (t && (t.title ?? String(t)))))
                  setAnalysesHistory(prev => {
                    try {
                      const entry = { id: String(analysisId), time: (new Date()).toISOString(), titles: normalized }
                      const next = [entry, ...prev].slice(0, 50)
                      try { localStorage.setItem('ringmini_analyses', encodeForStorage(next)) } catch {}
                      return next
                    } catch (e) { return prev }
                  })
                }
              } catch (e) {}
            } else if (ev === 'summarizing') {
              if (currentSummIdRef.current) continue
              const summId = String(Date.now() + 1)
              setMessages(prev => {
                const next = prev.map(pm => pm.id === analysisId ? ({ ...pm, meta: { ...pm.meta, summarizingId: summId } }) : pm)
                return [...next, { id: summId, role: 'assistant', text: '', meta: { stage: 'summarizing', requestId: reqId } }]
              })
              currentSummIdRef.current = summId
              currentSummStartRef.current = Date.now()
              setStreamElapsedSec(0)
              if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current) }
              streamTimerRef.current = window.setInterval(() => {
                setStreamElapsedSec(prev => (prev === null ? 1 : prev + 1))
              }, 1000)
            } else if (ev === 'thinking') {
              const inner = parsed?.chunk ?? parsed
              if (inner) {
                const s = String(inner || '')
                const parts = s.split(/\r?\n/).map(l => l).filter(Boolean)
                let appended = ''
                for (const line of parts) {
                  appended += line
                }
                if (appended) {
                  const targetId = ensureThinkingBubble(reqId)
                  setMessages(prev => prev.map(pm => {
                    if (targetId ? pm.id === targetId : pm.meta?.stage === 'thinking') {
                      const current = pm.text ?? ''
                      const newText = current.length === 0 ? appended : (current + appended)
                      return { ...pm, text: newText }
                    }
                    return pm
                  }))
                }
              }
            } else if (ev === 'stream') {
              const inner = parsed?.chunk ?? parsed
              if (inner) {
                const s = String(inner || '')
                const parts = s.split(/\r?\n/).map(l => l).filter(Boolean)
                let appended = ''
                for (const line of parts) {
                  try {
                    const j = JSON.parse(line)
                    if (j === null) {
                    } else if (typeof j === 'object') {
                      appended += (j.response ?? j.text ?? (typeof j === 'string' ? j : ''))
                    } else {
                      appended += String(j)
                    }
                  } catch {
                    appended += line
                  }
                }
                if (appended) {
                  const { thinkingText, answerText } = splitThinkTags(appended)

                  if (thinkingText) {
                    const targetThinkId = ensureThinkingBubble(reqId)
                    setMessages(prev => prev.map(pm => {
                      if (pm.id !== targetThinkId) return pm
                      const current = pm.text ?? ''
                      const newText = current.length === 0 ? thinkingText : (current + thinkingText)
                      return { ...pm, text: newText }
                    }))
                  }

                  // As soon as answer tokens start streaming, collapse/finalize thinking.
                  if (answerText) {
                    finalizeThinkingBubble(reqId)
                  }

                  if (answerText && !currentSummIdRef.current) {
                    setMessages(prev => {
                      const summId = String(Date.now() + Math.floor(Math.random() * 1000))
                      currentSummIdRef.current = summId
                      currentSummStartRef.current = Date.now()
                      setStreamElapsedSec(0)
                      if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current) }
                      streamTimerRef.current = window.setInterval(() => { setStreamElapsedSec(prev => (prev === null ? 1 : prev + 1)) }, 1000)
                      return [...prev, { id: summId, role: 'assistant', text: '', meta: { stage: 'summarizing', requestId: reqId } }]
                    })
                  }
                  const targetId = currentSummIdRef.current
                  setMessages(prev => prev.map(pm => {
                    if (targetId ? pm.id === targetId : pm.meta?.stage === 'summarizing') {
                      const current = pm.text ?? ''
                      const startsWithDigit = typeof answerText === 'string' && /^[0-9]/.test(answerText)
                      const endsWithSpace = /\s$/.test(current)
                      const spacer = (startsWithDigit && current.length > 0 && !endsWithSpace) ? ' ' : ''
                      const newText = current.length === 0 ? answerText : (current + spacer + answerText)
                      return { ...pm, text: newText }
                    }
                    return pm
                  }))
                }
              }
            } else if (ev === 'done') {
              const res = parsed
              const start = currentSummStartRef.current
              const computed = start ? Math.round((Date.now() - start) / 1000) : (streamElapsedSec ?? null)
              const elapsed = computed
              if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current); streamTimerRef.current = null }
              const summId = currentSummIdRef.current
              currentSummIdRef.current = null
              currentSummStartRef.current = null

              // also finalize any thinking bubble
              const thinkingStart = currentThinkingStartRef.current
              // leave as null if we couldn't measure a duration (avoid storing '0')
              const thinkingElapsed = thinkingStart ? Math.round((Date.now() - thinkingStart) / 1000) : (thinkingElapsedSec ?? null)
              if (thinkingTimerRef.current) { window.clearInterval(thinkingTimerRef.current); thinkingTimerRef.current = null }
              const thinkingId = currentThinkingIdRef.current
              currentThinkingIdRef.current = null
              currentThinkingStartRef.current = null

              // If the final response contains <think> blocks, split them out so the UI can render thinking separately.
              // We DO NOT create bubbles here; we keep extracted texts and insert them in the final setMessages pass
              // so ordering stays stable (thinking before the final answer).
              let extractedThinkingText: string | null = null

              try {
                const rawFinal = (res?.response && String(res.response)) ? String(res.response) : ''
                if (rawFinal.includes('<think>') || rawFinal.includes('</think>')) {
                  // Reset tag parser for this final extraction to avoid depending on streaming state.
                  const prevInThink = thinkTagInThinkRef.current
                  const prevCarry = thinkTagCarryRef.current
                  thinkTagInThinkRef.current = false
                  thinkTagCarryRef.current = ''
                  const { thinkingText, answerText } = splitThinkTags(rawFinal)
                  // restore parser state for next request
                  thinkTagInThinkRef.current = prevInThink
                  thinkTagCarryRef.current = prevCarry

                  if (thinkingText && !thinkingId) extractedThinkingText = thinkingText.trim()
                  if (answerText && res) {
                    ;(res as any).response = answerText.trim()
                  }
                }
              } catch {}

              setMessages(prev => {
                let found = false
                const next = prev.map(pm => {
                  if (summId ? pm.id === summId : pm.meta?.stage === 'summarizing') {
                    found = true
                    const accumulated = (pm.text || '').trim()
                    const finalText = (res?.response && String(res.response).trim()) ? String(res.response) : (accumulated || 'Không có phản hồi')
                    const newMeta = { ...(res?.used || {}), elapsedSec: elapsed }
                    return { ...pm, text: finalText, meta: newMeta }
                  }
                  return pm
                })

                // finalize thinking bubble if present and not already replaced by summarizing
                const withThinkingFinal = next.map(pm => {
                  if (thinkingId ? pm.id === thinkingId : pm.meta?.stage === 'thinking') {
                    // Keep the thinking text as-is; never overwrite it with the final answer.
                    // Collapse it by default once the real answer starts/finishes streaming.
                    const prevMeta = pm.meta || {}
                    return {
                      ...pm,
                      meta: {
                        ...prevMeta,
                        stage: 'thinking',
                        requestId: prevMeta.requestId || reqId,
                        elapsedSec: thinkingElapsed,
                        collapsed: prevMeta.collapsed !== undefined ? prevMeta.collapsed : true,
                        used: res?.used || prevMeta.used,
                      }
                    }
                  }
                  return pm
                })

                // If we extracted a thinking segment from the final response and no thinking bubble existed,
                // insert it BEFORE the final answer bubble (summId if present; otherwise before the appended final answer).
                const maybeInsertExtractedThinking = (arr: Msg[]) => {
                  if (!extractedThinkingText) return arr
                  const meta: any = { stage: 'thinking', requestId: reqId, collapsed: true, createdAt: Date.now() }
                  if (thinkingElapsed != null && thinkingElapsed > 0) meta.elapsedSec = thinkingElapsed
                  // Ensure elapsedSec is a stable, positive integer so the UI shows a fixed counter after thinking finishes
                  if (meta.elapsedSec == null) meta.elapsedSec = 1
                  const newThink: Msg = {
                    id: `think-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                    role: 'assistant',
                    text: extractedThinkingText,
                    meta
                  }
                  if (summId && arr.some(m => m.id === summId)) return insertBeforeId(arr, summId, newThink)
                  // If no summarizing bubble existed, we will append an answer bubble below; insert thinking at end now.
                  return [...arr, newThink]
                }
                // If server included an initial_no_results_message (non-stream path), insert it as a separate assistant bubble before the summary
                if (res?.initial_no_results_message) {
                  const initial = String(res.initial_no_results_message || '')
                  const initialMsg: Msg = { id: `nr-${Date.now()}`, role: 'assistant', text: initial, meta: { elapsedSec: null } }
                  if (!found) {
                    const base = maybeInsertExtractedThinking(withThinkingFinal)
                    return [...base, initialMsg, { id: summId || String(Date.now() + 2), role: 'assistant', text: res?.response || 'Không có phản hồi', meta: { ...(res?.used || {}), elapsedSec: elapsed } }]
                  }
                  // insert initial before the summarizing bubble
                  const out: typeof withThinkingFinal = []
                  for (const pm of withThinkingFinal) {
                    if (summId ? pm.id === summId : pm.meta?.stage === 'summarizing') {
                      out.push(initialMsg)
                      out.push({ id: summId || String(Date.now() + 2), role: 'assistant', text: res?.response || 'Không có phản hồi', meta: { ...(res?.used || {}), elapsedSec: elapsed } })
                    } else out.push(pm)
                  }
                  return maybeInsertExtractedThinking(out)
                }
                if (!found) {
                  const base = maybeInsertExtractedThinking(withThinkingFinal)
                  return [...base, { id: summId || String(Date.now() + 2), role: 'assistant', text: res?.response || 'Không có phản hồi', meta: { ...(res?.used || {}), elapsedSec: elapsed } }]
                }
                return maybeInsertExtractedThinking(withThinkingFinal)
              })
              setStreamElapsedSec(null)
            }
          } catch (err: any) {
            try { (err as any).handled = true } catch {}
            try { console.warn('stream parsing error', err); } catch {}
            throw err
          }
        }
      }

      // If reader exists, attempt fetch streaming. If first chunk doesn't arrive quickly, fallback to XHR for mobile browsers.
      if (reader) {
        // wait for first chunk briefly
        const firstRead = reader.read()
        const first = await Promise.race([firstRead, new Promise(resolve => setTimeout(() => resolve('timeout'), 700))])
        if (first === 'timeout') {
          // abort fetch and use XHR fallback
          try { controller.abort() } catch {}
          // XHR will call onChunk repeatedly with partial text
          const abortXhr = postChatStreamXHR({ query: q, stream: true, use_cache: useCache }, (txt) => {
            try { buf += txt } catch {}
            try { processBuf() } catch (e) {}
          }, undefined, (err) => { throw err })
          // ensure abort cleans up if user cancels
          controllerRef.current = { abort: () => { abortXhr(); } } as any
        } else {
          // handle the first read result and then loop
          const fr = first as any
          if (fr && fr.value) buf += dec.decode(fr.value, { stream: true })
          try { processBuf() } catch (e) {}
          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            if (value) buf += dec.decode(value, { stream: true })
            try { processBuf() } catch (e) {}
          }
        }
      } else {
        // no reader available, fallback to XHR streaming
        const abortXhr = postChatStreamXHR({ query: q, stream: true, use_cache: useCache }, (txt) => {
          try { buf += txt } catch {}
          try { processBuf() } catch (e) {}
        }, undefined, (err) => { throw err })
        controllerRef.current = { abort: () => { abortXhr(); } } as any
      }

      // streaming handled above via the fetch reader or XHR fallback; parsing is done by `processBuf`.
    } catch (e: any) {
      if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current); streamTimerRef.current = null }
      setStreamElapsedSec(null)
      if (!abortByUserRef.current) {
        // only add error if not already handled by inner parser
        if (!(e && e._handled) && !((typeof (e) === 'object') && (e as any).handled) && !((typeof (e) === 'object') && (e as any).errorHandled) && !((e as any).message && e.message === 'abort')) {
          setMessages(m => [...m, { role: 'assistant', text: 'Đã xảy ra sự cố khi gọi API. Vui lòng thử lại.', meta: { error: true, canRetry: true, retryFor: q } }])
        }
      }
    } finally {
      clearTimeout(to)
      // clear controller ref when request finished
      try { controllerRef.current = null } catch {}
      // reset abort flag after work completes
      abortByUserRef.current = false
      if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current); streamTimerRef.current = null }
      setStreamElapsedSec(null)
      setLoading(false)
      // ensure prompt is enabled and focused after response completes
      try { setTimeout(() => { promptRef.current?.focus() }, 50) } catch {}
    }
  }

  function newChat() {
    // full reset: clear messages, input, loading and any timers/state that might disable the prompt
    setMessages([])
    setInput('')
    setLoading(false)
    setDisabledUntil(null)
    setStreamElapsedSec(null)
    setVisibleTitles([])
    // clear persisted chat history and analyses
    try {
      localStorage.removeItem('ringmini_chat_history')
      localStorage.removeItem('ringmini_analyses')
    } catch {}
    try { setAnalysesHistory([]) } catch {}
    recentSends.current = []
    // clear any title reveal timers
    titleTimersRef.current.forEach(t => clearTimeout(t))
    titleTimersRef.current = []
    // clear stream timer if running
    if (streamTimerRef.current) { window.clearInterval(streamTimerRef.current); streamTimerRef.current = null }
    currentSummIdRef.current = null
    currentSummStartRef.current = null
    // abort any in-flight streaming request
    try {
      // mark this abort as user-initiated so we don't add a cancelled bubble
      abortByUserRef.current = true
    } catch {}
    try { controllerRef.current?.abort(); controllerRef.current = null } catch {}
    // optionally notify backend to cancel (best-effort, ignore errors)
    try { fetch('/api/public/chat/cancel', { method: 'POST' }).catch(()=>{}) } catch {}
    // ensure history view visible
    setShowFullHistory(true)
  }

  // abort any active stream on page unload (F5 / navigation)
  useEffect(() => {
    const h = () => {
      try { controllerRef.current?.abort(); } catch {}
    }
    window.addEventListener('beforeunload', h)
    return () => { window.removeEventListener('beforeunload', h); try { controllerRef.current?.abort() } catch {} }
  }, [])


  return (
    <div className={`chat-root ${messages.length ? 'with-messages' : 'empty'}`}>
      {messages.length === 0 ? (
        <EmptyPrompt input={input} setInput={setInput} onSend={send} loading={loading} maxQuestionLength={maxQuestionLength} />
      ) : (
        <div>
          <div className="two-col">
            <div className="left-panel">
              <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:0}}>
                {
                  // Logo should animate (loop/play) while analysis/summarizing or loading,
                  // but stop if we received an explicit "no results" assistant reply
                }
                <Logo size={260} loop={(loading || streamElapsedSec !== null)} autoplay={true} />
                <div className="left-status" style={{width:'100%',paddingTop:8}}>
                  {/* Reference info header + title chips (only show when we have visible titles) */}
                  {visibleTitles && visibleTitles.length > 0 ? (
                    <>
                      <div style={{fontSize:13,fontWeight:700,marginBottom:6}}>Nguồn tôi cần tham khảo</div>
                      <div className="left-chips" style={{display:'flex',flexDirection:'column',gap:8,overflow:'visible',padding:'8px 0',width:'100%'}}>
                        {shownTitles.map((t:string, idx:number) => (
                          <Chip
                                    key={t || idx}
                            className="show left-chip"
                            onClick={() => {
                              if (loading) return
                              try { setInput(String(t)) } catch {}
                              try { promptRef.current?.focus() } catch {}
                            }}
                          >{t}</Chip>
                        ))}
                        {remainingTitlesCount > 0 && (
                          <div style={{marginTop:6,fontSize:13,color:'var(--color-muted-700)'}}>và {remainingTitlesCount} kết quả khác</div>
                        )}
                      </div>
                    </>
                  ) : (
                    /* Show searching status only while loading; otherwise show the original greeting */
                    (loading) ? (
                      <div style={{textAlign:'center',padding:12,maxWidth:320}}>
                        <div style={{fontSize:16,fontWeight:700,marginBottom:8,color:'#000'}}>Đang tìm kiếm thông tin cho câu hỏi</div>
                        {lastUserQuestion ? (
                          <div style={{fontSize:14,color:'#111',fontWeight:600,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}} title={String(lastUserQuestion)}>
                            "{String(lastUserQuestion)}"
                          </div>
                        ) : (
                          <div style={{fontSize:13,color:'#333',lineHeight:1.3}}>Chưa có câu hỏi gần đây.</div>
                        )}
                      </div>
                    ) : (
                      <div style={{textAlign:'center',padding:12,maxWidth:280}}>
                        <div style={{fontSize:18,fontWeight:800,marginBottom:8}}>Xin chào — tôi là Nhẫn Nhỏ</div>
                        <div style={{fontSize:13,color:'#333',lineHeight:1.3}}>Tôi có thể giúp gì cho bạn ngày hôm nay?</div>
                      </div>
                    )
                  )}

                  {/* left panel shows reference info or a small status when empty */}
                </div>
              </div>
            </div>

            <div className="right-panel">
                <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:8,marginBottom:16}}>
                <div style={{fontWeight:700,marginRight:'auto'}}>Chat với Nhẫn Nhỏ</div>
                <button className="button icon-button" style={{display:'flex',alignItems:'center',gap:8}} onClick={() => setShowSettings(true)} aria-label="Cài đặt">
                  <Settings size={16} /> <span className="btn-text">Cài đặt</span>
                </button>
                <button className="button icon-button" style={{marginLeft:8, display:'flex',alignItems:'center',gap:8}} onClick={newChat} aria-label="Tạo trò truyện mới">
                  <Plus size={16} /> <span className="btn-text">Đoạn chat mới</span>
                </button>
              </div>

              <div className={`chat-shell-holder`}>
                <ChatShell
                  messages={displayedMessages}
                  containerRef={containerRef}
                  currentSummIdRef={currentSummIdRef}
                  currentThinkingIdRef={currentThinkingIdRef}
                  streamElapsedSec={streamElapsedSec}
                  thinkingElapsedSec={thinkingElapsedSec}
                  titleCacheRef={titleCacheRef}
                  setMessages={setMessages}
                  onRetry={async (text:string)=>{
                    try {
                      // remove the error bubble(s) associated with this retry text
                      setMessages(prev => prev.filter(m => !(m.meta?.error && (text ? m.meta?.retryFor === text : true))))
                      // trigger resend
                      await send(text)
                    } catch (e) {
                      // ignore
                    }
                  }}
                  onShowAnalysis={(titles: any[]) => {
                    // normalize titles to strings to avoid rendering objects as React children
                    try { setVisibleTitles([]) } catch {}
                    const normalized = Array.isArray(titles) ? titles.map(t => (typeof t === 'string' ? t : (t && (t.title ?? String(t))))) : []
                    setVisibleTitles(normalized as string[])
                    // ensure full history view so left panel remains visible contextually
                    setShowFullHistory(true)
                  }}
                />
              </div>

                  <div style={{display:'flex',flexDirection:'column',gap:8,marginTop:8}}>
                    {/* show example chips above the prompt when not loading and input empty */}
                    {(!loading && examples && examples.length > 0 && !(input||'').trim()) ? (
                      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                        {examples.slice(0,3).map((ex, idx) => (
                          <Chip key={idx} className="small example-chip show" onClick={() => { void send(ex) }} style={{padding:'6px 10px', fontSize:13}}>{ex}</Chip>
                        ))}
                      </div>
                    ) : null}
                    <div style={{display:'flex',gap:8, alignItems:'center'}}>
                      <div style={{flex:1,minWidth:0}}>
                        <PromptInput value={input} setValue={setInput} onSend={send} loading={loading} maxQuestionLength={maxQuestionLength} placeholder="Hỏi Nhẫn Nhỏ" inputRef={promptRef} />
                      </div>
                    </div>
                  </div>
            </div>

            {showSettings && (
              <Modal title={<><strong>Cài đặt</strong></>} onClose={() => setShowSettings(false)} width={420}>
                <div className="modal-content" style={{display:'flex',flexDirection:'column',gap:12}}>
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}>
                    <div style={{minWidth:0}}>
                      <div style={{fontWeight:700,fontSize:15}}>Bộ nhớ đệm (đã {useCache ? 'bật' : 'tắt'})</div>
                      <div style={{fontSize:13,color:'var(--color-muted-700)',marginTop:4}}>
                        {useCache ? "Trả lời nhanh từ các câu hỏi tương tự." : "Luôn tạo câu trả lời mới."}
                      </div>
                    </div>
                    <label className="checkbox-wrapper" aria-label="Sử dụng cache">
                      <input type="checkbox" className="modal-checkbox" checked={useCache} onChange={e=>setUseCache(e.target.checked)} />
                    </label>
                  </div>
                </div>
             
              </Modal>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
