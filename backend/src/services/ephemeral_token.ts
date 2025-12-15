import crypto from 'crypto';

// In-memory ephemeral token store with optional session binding and per-window rate limiting.
// tokenStore maps token -> { expires, session?, fingerprint?, windowStart, usesInWindow, maxUsesPerWindow }
const tokenStore = new Map<string, { expires: number; session?: string; fingerprint?: string; windowStart: number; usesInWindow: number; maxUsesPerWindow: number }>();

export function createEphemeralToken(session?: string, lifetimeMs = 15_000, maxUsesPerWindow = 5, windowMs = 60_000, fingerprint?: string) {
  const token = crypto.randomBytes(24).toString('hex');
  tokenStore.set(token, { expires: Date.now() + lifetimeMs, session, fingerprint, windowStart: Date.now(), usesInWindow: 0, maxUsesPerWindow });
  return token;
}

// Validate token against optional session and fingerprint, and consume one use in the current window.
export function validateEphemeralTokenAndConsume(token?: string, session?: string, fingerprint?: string) {
  if (!token) return false;
  const rec = tokenStore.get(token);
  if (!rec) return false;
  const now = Date.now();
  if (now > rec.expires) {
    tokenStore.delete(token);
    return false;
  }
  // If token was issued for a session, require session match
  if (rec.session && session && rec.session !== session) {
    return false;
  }
  if (rec.session && !session) {
    // session required but missing
    return false;
  }
  // If token has fingerprint, require fingerprint match (simple heuristic: include IP/User-Agent)
  if (rec.fingerprint && fingerprint && rec.fingerprint !== fingerprint) {
    return false;
  }
  if (rec.fingerprint && !fingerprint) return false;

  // enforce per-window rate limit
  if (now - rec.windowStart > 60_000) {
    // reset window
    rec.windowStart = now;
    rec.usesInWindow = 0;
  }
  if (rec.usesInWindow >= rec.maxUsesPerWindow) return false;
  rec.usesInWindow += 1;
  // keep token until expiry; it is multi-use within rate limits
  tokenStore.set(token, rec);
  return true;
}

// periodic cleanup to avoid unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of tokenStore.entries()) {
    if (v.expires < now) tokenStore.delete(k);
  }
}, 60_000).unref();

export default { createEphemeralToken, validateEphemeralTokenAndConsume };
