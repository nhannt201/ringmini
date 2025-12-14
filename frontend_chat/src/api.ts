// Minimal safe API wrapper for public chat page
// Only calls the chat endpoint and a lightweight settings endpoint.

export async function postChat(payload: any, signal?: AbortSignal) {
  // Only send minimal fields expected by backend; avoid sending any tokens or secrets.
  const safe = { query: payload.query, stream: !!payload.stream }
  const resp = await fetch('/api/public/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
