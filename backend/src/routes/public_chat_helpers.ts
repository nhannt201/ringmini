export function sanitizeForPrompt(s: any) {
  try {
    return String(s || '')
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]*>/g, '')
      .replace(/[\u0000-\u001F\u007F]+/g, '')
      .trim();
  } catch {
    return String(s || '');
  }
}

export function sanitizeChunk(s: string) {
  try {
    const lines = String(s || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let out = '';
    for (const ln of lines) {
      let parsed: any = null;
      try { parsed = JSON.parse(ln); } catch { parsed = ln; }
      // if parsed is a JSON-encoded string, attempt to decode repeatedly
      let safetyGuard = 0;
      while (typeof parsed === 'string' && safetyGuard < 5) {
        try { parsed = JSON.parse(parsed); } catch { break; }
        safetyGuard++;
      }
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.response === 'string' && parsed.response.trim()) out += parsed.response;
        else if (typeof parsed.text === 'string' && parsed.text.trim()) out += parsed.text;
        else if (typeof parsed.chunk === 'string' && parsed.chunk.trim()) out += sanitizeChunk(parsed.chunk);
      } else if (typeof parsed === 'string') {
        const numericLike = /^[-\d,\s\[\]]+$/.test(parsed);
        const manyCommas = (parsed.match(/,/g) || []).length > 30;
        const containsMetaKeys = /\b(context|total_duration|prompt_eval|eval_count|load_duration)\b/i.test(parsed);
        if (!(numericLike || manyCommas || containsMetaKeys)) out += parsed;
      }
    }
    return out;
  } catch (e) {
    return '';
  }
}

export function parseStreamedText(raw: string): string {
  try {
    const lines = String(raw || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let out = '';
    for (const ln of lines) {
      try { const j = JSON.parse(ln); if (j.response) out += String(j.response); else if (j.text) out += String(j.text); else if (typeof j === 'string') out += j; } catch { out += ln; }
    }
    return out;
  } catch (e) { return String(raw || ''); }
}

export function extractResponse(a: any): string {
  if (a === null || a === undefined) return '';
  if (typeof a === 'string') {
    try { const parsed = JSON.parse(a); return extractResponse(parsed); } catch (e) { return a; }
  }
  if (Array.isArray(a)) { return a.map(item => typeof item === 'string' ? item : JSON.stringify(item)).join('\n'); }
  if (typeof a === 'object') {
    if (typeof a.response === 'string') return a.response;
    if (typeof a.text === 'string') return a.text;
    if (Array.isArray(a.generations) && a.generations[0]?.text) return a.generations[0].text;
    if (Array.isArray(a.results) && a.results[0]?.text) return a.results[0].text;
    try { return JSON.stringify(a); } catch { return String(a); }
  }
  return String(a);
}

export function extractResponseNonStream(a: any): string {
  if (a === null || a === undefined) return '';
  if (typeof a === 'string') { try { const parsed = JSON.parse(a); return typeof parsed === 'string' ? parsed : JSON.stringify(parsed); } catch (e) { return a; } }
  if (Array.isArray(a)) return a.map(item => typeof item === 'string' ? item : JSON.stringify(item)).join('\n');
  if (typeof a === 'object') {
    if (typeof a.response === 'string') return a.response;
    if (typeof a.text === 'string') return a.text;
    if (Array.isArray(a.generations) && a.generations[0]?.text) return a.generations[0].text;
    if (Array.isArray(a.results) && a.results[0]?.text) return a.results[0].text;
    try { return JSON.stringify(a); } catch { return String(a); }
  }
  return String(a);
}
