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

  // If token available, encrypt payload so F12 shows encrypted data
  let bodyToSend: any = safe;
  if (token) {
    try {
      // derive key via SHA-256 of token and use WebCrypto AES-GCM
      const enc = new TextEncoder();
      const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(token), { name: 'HKDF' }, false, ['deriveKey']);
      // instead of HKDF complexity, derive key by hashing token (use subtle.digest)
    } catch (e) {
      // ignore - fallback to plain
    }
    try {
      // simple JS AES-GCM helper using WebCrypto
      const json = JSON.stringify(safe);
      const pwd = token;
      const pwBuf = new TextEncoder().encode(pwd);
      const hash = await crypto.subtle.digest('SHA-256', pwBuf);
      const key = await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(json));
      // build payload: iv (12) | cipher
      const ivAndCt = new Uint8Array(iv.byteLength + encBuf.byteLength);
      ivAndCt.set(iv, 0);
      ivAndCt.set(new Uint8Array(encBuf), iv.byteLength);
      bodyToSend = { data: btoa(String.fromCharCode(...Array.from(ivAndCt))) };
      headers['X-ENCRYPTED'] = '1';
      try { console.debug('postChat: sending encrypted payload, token present'); } catch (e) {}
    } catch (e) {
      bodyToSend = safe; // fallback
    }
  }

  const resp = await fetch('/api/public/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify(bodyToSend),
    signal
  })
  if (!resp.ok) throw new Error(await resp.text())
  // If this was requested as a stream, return the raw Response so caller can read the stream.
  if (payload.stream) return resp

  // If response is encrypted (non-stream), try to decode it
  const ct = await resp.json();
  if (ct && ct.data && token) {
    try {
      try { console.debug('postChat: received encrypted response, attempting decrypt'); } catch (e) {}
      const bstr = atob(String(ct.data));
      const bytes = new Uint8Array(bstr.split('').map(c => c.charCodeAt(0)));
      const iv = bytes.slice(0, 12);
      const ctbytes = bytes.slice(12);
      const pwBuf = new TextEncoder().encode(token);
      const hash = await crypto.subtle.digest('SHA-256', pwBuf);
      const key = await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ctbytes);
      const txt = new TextDecoder().decode(pt);
      const obj = JSON.parse(txt);
      try { console.debug('postChat: decrypted response successfully'); } catch (e) {}
      // emulate Response by creating a simple object with json() method
      return new Response(JSON.stringify(obj), { status: 200 });
    } catch (e) {
      // decryption failed - return raw
      return resp;
    }
  }
  return resp
}

// XHR-based streaming fallback for mobile browsers that buffer fetch streams (e.g. some Safari versions).
// Calls `onChunk` with incremental text chunks and `onDone` when complete. Returns an abort function.
export function postChatStreamXHR(payload: any, onChunk: (txt: string) => void, onDone?: (finalText?: string) => void, onError?: (err: any) => void) {
  let aborted = false
  const xhr = new XMLHttpRequest()
  ;(async () => {
    try {
      const safe: any = { query: payload.query, stream: !!payload.stream }
      if (payload.use_cache !== undefined) safe.use_cache = !!payload.use_cache
      const session = (typeof localStorage !== 'undefined') ? (localStorage.getItem('ringmini_session') || '') : ''
      const token = await fetchEphemeralToken(session)
      const headers: any = { 'Content-Type': 'application/json' }
      if (token) headers['X-RNM-TOKEN'] = token
      if (session) headers['X-RNM-SESSION'] = session

      let bodyToSend: any = safe
      if (token) {
        try {
          const json = JSON.stringify(safe)
          const pwBuf = new TextEncoder().encode(token)
          const hash = await crypto.subtle.digest('SHA-256', pwBuf)
          const key = await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
          const iv = crypto.getRandomValues(new Uint8Array(12))
          const encBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(json))
          const ivAndCt = new Uint8Array(iv.byteLength + encBuf.byteLength)
          ivAndCt.set(iv, 0)
          ivAndCt.set(new Uint8Array(encBuf), iv.byteLength)
          bodyToSend = { data: btoa(String.fromCharCode(...Array.from(ivAndCt))) }
          headers['X-ENCRYPTED'] = '1'
        } catch (e) {
          bodyToSend = safe
        }
      }

      xhr.open('POST', '/api/public/chat', true)
      Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, String(v)))
      xhr.responseType = 'text'
      let lastIndex = 0
      xhr.onprogress = () => {
        if (aborted) return
        const text = xhr.responseText.slice(lastIndex)
        lastIndex = xhr.responseText.length
        if (text) onChunk(text)
      }
      xhr.onload = () => {
        if (aborted) return
        try { onDone?.(xhr.responseText) } catch (e) {}
      }
      xhr.onerror = () => { if (!aborted) onError?.(new Error('XHR stream error')) }
      xhr.ontimeout = () => { if (!aborted) onError?.(new Error('XHR timeout')) }
      xhr.send(JSON.stringify(bodyToSend))
    } catch (err) {
      try { onError?.(err) } catch {}
    }
  })()

  return () => {
    aborted = true
    try { xhr.abort() } catch {}
  }
}

async function fetchEphemeralToken(session?: string, signal?: AbortSignal) {
  try {
    const headers: any = {}
    if (session) headers['X-RNM-SESSION'] = session
    const tr = await fetch('/api/public/chat/token', { signal, headers })
    if (!tr.ok) return null
    const jd = await tr.json()
    if (jd?.session) {
      try { localStorage.setItem('ringmini_session', String(jd.session)) } catch {}
    }
    return jd?.token || null
  } catch {
    return null
  }
}

async function encryptedGet(path: string, signal?: AbortSignal) {
  const session = (typeof localStorage !== 'undefined') ? (localStorage.getItem('ringmini_session') || '') : ''
  const token = await fetchEphemeralToken(session, signal)
  const headers: any = {}
  if (token) headers['X-RNM-TOKEN'] = token
  if (session) headers['X-RNM-SESSION'] = session
  if (token) headers['X-ENCRYPTED'] = '1'
  const resp = await fetch(path, { method: 'GET', headers, signal })
  if (!resp.ok) throw new Error('fetch failed')
  // try to decrypt
  const ct = await resp.json()
  if (ct && ct.data && token) {
    try {
      const bstr = atob(String(ct.data));
      const bytes = new Uint8Array(bstr.split('').map(c => c.charCodeAt(0)));
      const iv = bytes.slice(0, 12);
      const ctbytes = bytes.slice(12);
      const pwBuf = new TextEncoder().encode(token);
      const hash = await crypto.subtle.digest('SHA-256', pwBuf);
      const key = await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ctbytes);
      const txt = new TextDecoder().decode(pt);
      const obj = JSON.parse(txt);
      return obj
    } catch (e) {
      return ct
    }
  }
  return ct
}

async function encryptedPost(path: string, payload: any, signal?: AbortSignal) {
  const session = (typeof localStorage !== 'undefined') ? (localStorage.getItem('ringmini_session') || '') : ''
  const token = await fetchEphemeralToken(session, signal)
  const headers: any = { 'Content-Type': 'application/json' }
  if (token) headers['X-RNM-TOKEN'] = token
  if (session) headers['X-RNM-SESSION'] = session
  if (token) headers['X-ENCRYPTED'] = '1'

  let bodyToSend: any = payload
  if (token) {
    try {
      const json = JSON.stringify(payload)
      const pwBuf = new TextEncoder().encode(token)
      const hash = await crypto.subtle.digest('SHA-256', pwBuf)
      const key = await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const encBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(json))
      const ivAndCt = new Uint8Array(iv.byteLength + encBuf.byteLength)
      ivAndCt.set(iv, 0)
      ivAndCt.set(new Uint8Array(encBuf), iv.byteLength)
      bodyToSend = { data: btoa(String.fromCharCode(...Array.from(ivAndCt))) }
    } catch (e) {
      bodyToSend = payload
    }
  }

  const resp = await fetch(path, { method: 'POST', headers, body: JSON.stringify(bodyToSend), signal })
  if (!resp.ok) throw new Error('fetch failed')
  const ct = await resp.json()
  if (ct && ct.data && token) {
    try {
      const bstr = atob(String(ct.data));
      const bytes = new Uint8Array(bstr.split('').map(c => c.charCodeAt(0)));
      const iv = bytes.slice(0, 12);
      const ctbytes = bytes.slice(12);
      const pwBuf = new TextEncoder().encode(token);
      const hash = await crypto.subtle.digest('SHA-256', pwBuf);
      const key = await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ctbytes);
      const txt = new TextDecoder().decode(pt);
      const obj = JSON.parse(txt);
      return obj
    } catch (e) {
      return ct
    }
  }
  return ct
}

export async function fetchChatSettings() {
  try {
    const d = await encryptedGet('/api/public/chat/settings')
    if (!d) return null
    return { max_question_length: d?.max_question_length || d?.maxQuestionLength || 500, model_switch_threshold: Number(d?.model_switch_threshold ?? d?.modelSwitchThreshold ?? 5) }
  } catch {
    return null
  }
}

export async function fetchSampleQuestions(limit = 3) {
  try {
    const session = (typeof localStorage !== 'undefined') ? (localStorage.getItem('ringmini_session') || '') : ''
    const token = await fetchEphemeralToken(session)
    const headers: any = {}
    if (token) headers['X-RNM-TOKEN'] = token
    if (session) headers['X-RNM-SESSION'] = session
    const resp = await fetch(`/api/public/sample_questions?limit=${encodeURIComponent(String(limit))}`, { headers })
    if (!resp.ok) {
      try { console.debug('fetchSampleQuestions: failed status', resp.status); } catch {}
      return []
    }
    const data = await resp.json()
    try { console.debug('fetchSampleQuestions: raw response', data); } catch {}
    return Array.isArray(data) ? data : (data?.rows || [])
  } catch {
    return []
  }
}
