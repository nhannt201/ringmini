import crypto from 'crypto';
import Redis from 'ioredis';
import { REDIS_HOST } from '../config';

// If REDIS_HOST is configured, use Redis. Otherwise fall back to in-memory Map for single-instance dev.
const redis = REDIS_HOST ? new Redis(REDIS_HOST) : null;

// In-memory fallback store (same semantics as previous implementation)
const tokenStore = new Map<string, { expires: number; session?: string; fingerprint?: string; windowStart: number; usesInWindow: number; maxUsesPerWindow: number }>();

// Create a token. If Redis is available, store metadata in Redis with TTL; otherwise use in-memory map.
export async function createEphemeralToken(session?: string, lifetimeMs = 15_000, maxUsesPerWindow = 5, windowMs = 60_000, fingerprint?: string) {
  const token = crypto.randomBytes(24).toString('hex');
  if (redis) {
    const key = `ephemeral:token:${token}`;
    const meta = JSON.stringify({ session: session || '', fingerprint: fingerprint || '', maxUsesPerWindow, windowMs });
    // store metadata and set expiry
    await redis.set(key, meta, 'PX', lifetimeMs);
    return token;
  }
  tokenStore.set(token, { expires: Date.now() + lifetimeMs, session, fingerprint, windowStart: Date.now(), usesInWindow: 0, maxUsesPerWindow });
  return token;
}

// Validate token against optional session and fingerprint, and consume one use in the current window.
export async function validateEphemeralTokenAndConsume(token?: string, session?: string, fingerprint?: string) {
  if (!token) return false;
  if (redis) {
    const key = `ephemeral:token:${token}`;
    const metaRaw = await redis.get(key);
    if (!metaRaw) return false; // missing or expired
    let meta: { session?: string; fingerprint?: string; maxUsesPerWindow?: number; windowMs?: number };
    try {
      meta = JSON.parse(metaRaw || '{}');
    } catch (e) {
      return false;
    }
    // session check
    if (meta.session && session && meta.session !== session) return false;
    if (meta.session && !session) return false;
    // fingerprint check
    if (meta.fingerprint && fingerprint && meta.fingerprint !== fingerprint) return false;
    if (meta.fingerprint && !fingerprint) return false;

    const maxUses = meta.maxUsesPerWindow || 5;
    const windowMs = meta.windowMs || 60_000;
    const countKey = `ephemeral:token:${token}:count`;

    // increment window counter (creates key with expiry on first increment)
    const val = await redis.incr(countKey);
    if (val === 1) {
      await redis.pexpire(countKey, windowMs);
    }
    if (val > maxUses) return false;
    return true;
  }

  // In-memory fallback logic
  const rec = tokenStore.get(token);
  if (!rec) return false;
  const now = Date.now();
  if (now > rec.expires) {
    tokenStore.delete(token);
    return false;
  }
  if (rec.session && session && rec.session !== session) return false;
  if (rec.session && !session) return false;
  if (rec.fingerprint && fingerprint && rec.fingerprint !== fingerprint) return false;
  if (rec.fingerprint && !fingerprint) return false;
  if (now - rec.windowStart > 60_000) {
    rec.windowStart = now;
    rec.usesInWindow = 0;
  }
  if (rec.usesInWindow >= rec.maxUsesPerWindow) return false;
  rec.usesInWindow += 1;
  tokenStore.set(token, rec);
  return true;
}

export default { createEphemeralToken, validateEphemeralTokenAndConsume };
