#!/usr/bin/env node
const axios = require('axios');
const Redis = require('ioredis');
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

// load env from backend/.env if present
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath)) dotenv.config({ path: envPath }); else dotenv.config();

const QDRANT_HOST = process.env.QDRANT_HOST || 'http://pi4:6333';
let RAW_REDIS = process.env.REDIS_HOST || 'pi4:6379';
if (!RAW_REDIS) RAW_REDIS = '';
let REDIS_DSN = RAW_REDIS;
if (RAW_REDIS && !RAW_REDIS.startsWith('redis://') && !RAW_REDIS.startsWith('rediss://')) {
  if (RAW_REDIS.startsWith('http://')) REDIS_DSN = 'redis://' + RAW_REDIS.replace(/^http:\/\//, '');
  else if (RAW_REDIS.startsWith('https://')) REDIS_DSN = 'redis://' + RAW_REDIS.replace(/^https:\/\//, '');
  else if (/^[^:\/\s]+:\d+$/.test(RAW_REDIS)) REDIS_DSN = 'redis://' + RAW_REDIS;
}

const client = axios.create({ baseURL: QDRANT_HOST, timeout: 120000 });
const redis = REDIS_DSN ? new Redis(REDIS_DSN) : null;

async function scrollAll(collection, limit = 200) {
  const all = [];
  let offset = null;
  while (true) {
    const body = { limit };
    if (offset) body.offset = offset;
    try {
      const res = await client.post(`/collections/${encodeURIComponent(collection)}/points/scroll`, body);
      const pts = res.data?.result?.points || res.data?.points || [];
      for (const p of pts) all.push(p);
      const next = res.data?.result?.next_page_offset ?? res.data?.next_page_offset ?? null;
      if (!next) break;
      offset = next;
    } catch (e) {
      throw e;
    }
  }
  return all;
}

async function deleteIds(collection, ids) {
  if (!ids || !ids.length) return;
  // Try delete by ids in single request
  try {
    await client.post(`/collections/${encodeURIComponent(collection)}/points/delete`, { ids });
    return { ok: true };
  } catch (e) {
    // fall back to per-id deletes
    for (const id of ids) {
      try {
        await client.post(`/collections/${encodeURIComponent(collection)}/points/delete`, { ids: [id] });
      } catch (err) {
        console.warn('failed to delete id', id, err?.response?.data || err?.message || err);
      }
    }
    return { ok: false };
  }
}

async function main() {
  const collection = 'public_chat_cache';
  console.log('Qdrant host:', QDRANT_HOST);
  console.log('Redis DSN:', REDIS_DSN || '<none>');
  if (!redis) {
    console.warn('No Redis configured; script will only report points with cache_id but cannot verify TTL');
  }
  try {
    const points = await scrollAll(collection, 200);
    console.log('scanned points:', points.length);
    const stale = [];
    for (const p of points) {
      const payload = p.payload || p;
      const cacheId = payload?.cache_id ?? payload?.cacheId ?? null;
      if (!cacheId) continue;
      if (!redis) {
        // cannot check — report
        continue;
      }
      try {
        const exists = await redis.get(`public:cache:${cacheId}`);
        if (!exists) stale.push(cacheId);
      } catch (e) {
        console.warn('redis check failed for', cacheId, e?.message || e);
      }
    }
    console.log('stale points found:', stale.length);
    if (stale.length) {
      let deleted = 0;
      for (const cacheId of stale) {
        try {
          // delete by payload filter to match Qdrant server shapes
          await client.post(`/collections/${encodeURIComponent(collection)}/points/delete`, { filter: { must: [{ key: 'cache_id', match: { value: cacheId } }] } });
          deleted++;
          console.log('deleted stale cache_id', cacheId);
        } catch (e) {
          console.warn('failed to delete id', cacheId, e?.response?.data || e?.message || e);
        }
      }
      console.log('deleted total', deleted);
    }
    process.exit(0);
  } catch (e) {
    console.error('reconcile failed', e?.response?.data || e?.message || e);
    process.exit(2);
  }
}

if (require.main === module) {
  main();
}
