// Minimal safe API wrapper for public chat page
// Only calls the chat endpoint and a lightweight settings endpoint.

export async function postChat(payload: any, signal?: AbortSignal) {
  // Only send minimal fields expected by backend; avoid sending any tokens or secrets.
  const safe: any = { query: payload.query, stream: !!payload.stream }
  if (payload.use_cache !== undefined) safe.use_cache = !!payload.use_cache
  // fetch ephemeral token (short-lived, single-use) to prevent easy replay via curl
  let token: string | null = null
  try {
    const session = (typeof localStorage !== 'undefined') ? (localStorage.getItem('ringmini_session') || '') : ''
    const tr = await fetch('/api/public/chat/token', { signal, headers: session ? { 'X-RNM-SESSION': session } : undefined })
    if (tr.ok) {
      const jd = await tr.json();
      token = jd?.token || null;
      // if server returned a session id (new or echoed), persist it locally
      if (jd?.session) {
        try { localStorage.setItem('ringmini_session', String(jd.session)); } catch {}
      }
    }
  } catch (e) {
    // token fetch failed - continue without token (server may reject)
  }
  const headers: any = { 'Content-Type': 'application/json' }
  if (token) headers['X-RNM-TOKEN'] = token
  const session = (typeof localStorage !== 'undefined') ? (localStorage.getItem('ringmini_session') || '') : ''
  if (session) headers['X-RNM-SESSION'] = session
  const resp = await fetch('/api/public/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify(safe),
    signal
  })
  if (!resp.ok) throw new Error(await resp.text())
  return resp
}

export async function fetchChatSettings() {
  // This endpoint should return only non-sensitive display settings.
  try {
    const r = await fetch('/api/public/chat/settings')
    if (!r.ok) return null
    const d = await r.json()
    // Only pick safe fields
    return { max_question_length: d?.max_question_length || d?.maxQuestionLength || 500, model_switch_threshold: Number(d?.model_switch_threshold ?? d?.modelSwitchThreshold ?? 5) }
  } catch {
    return null
  }
}
