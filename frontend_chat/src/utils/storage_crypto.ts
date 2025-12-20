// Lightweight reversible obfuscation for localStorage to reduce plain-text exposure in DevTools.
// Not a replacement for strong crypto, but prevents casual reading via F12.
function toUtf8Bytes(s: string) {
  return new TextEncoder().encode(s);
}
function fromUtf8Bytes(b: Uint8Array) {
  return new TextDecoder().decode(b);
}
function base64Encode(b: Uint8Array) {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}
function base64Decode(s: string) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getSessionKey() {
  try {
    if (typeof localStorage !== 'undefined') {
      const session = localStorage.getItem('ringmini_session') || '';
      return session || 'rn_default_salt';
    }
  } catch (e) {}
  return 'rn_default_salt';
}

export function encodeForStorage(obj: any): string {
  try {
    const json = JSON.stringify(obj);
    const key = getSessionKey();
    const jb = toUtf8Bytes(json);
    const kb = toUtf8Bytes(key);
    const out = new Uint8Array(jb.length);
    for (let i = 0; i < jb.length; i++) {
      out[i] = jb[i] ^ kb[i % kb.length];
    }
    return 'v1:' + base64Encode(out);
  } catch (e) {
    try { return 'v1:' + btoa(String(JSON.stringify(obj))); } catch { return String(obj) }
  }
}

export function decodeFromStorage(raw: string | null): any {
  if (!raw) return null;
  try {
    if (!raw.startsWith('v1:')) {
      // legacy plain JSON
      return JSON.parse(raw as string);
    }
    const b64 = raw.slice(3);
    const data = base64Decode(b64);
    const key = getSessionKey();
    const kb = toUtf8Bytes(key);
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) out[i] = data[i] ^ kb[i % kb.length];
    const txt = fromUtf8Bytes(out);
    return JSON.parse(txt);
  } catch (e) {
    try { return JSON.parse(raw as string); } catch { return null }
  }
}

export default { encodeForStorage, decodeFromStorage };
