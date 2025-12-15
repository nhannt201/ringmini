import { Router } from 'express';
import { testConnection } from '@/db';
import axios from 'axios';
import { QDRANT_HOST, OLLAMA_HOST, REDIS_HOST } from '@/config';
import redisClient from '@/services/redis_client';
import Redis from 'ioredis';

const router = Router();

async function tryUrls(urls: string[]) {
  for (const u of urls) {
    try {
      const r = await axios.get(u, { timeout: 3000 });
      if (r && (r.status >= 200 && r.status < 300)) return true;
    } catch (e: any) {
      // continue trying next
    }
  }
  return false;
}

router.get('/', async (req, res) => {
  const result: any = { mariadb: false, qdrant: false, ollama: false };
  try { console.log('Health check: REDIS_HOST=', REDIS_HOST, 'redisClient?', !!redisClient) } catch {}
  try {
    await testConnection();
    result.mariadb = true;
  } catch (err) {
    result.mariadb = false;
  }

  try {
    const qOk = await tryUrls([
      `${QDRANT_HOST.replace(/\/$/, '')}/collections`,
      `${QDRANT_HOST.replace(/\/$/, '')}/api/collections`,
    ]);
    result.qdrant = !!qOk;
  } catch (e) {
    result.qdrant = false;
  }

  try {
    const ollamaOk = await tryUrls([
      `${OLLAMA_HOST.replace(/\/$/, '')}/models`,
      `${OLLAMA_HOST.replace(/\/$/, '')}/api/models`,
      `${OLLAMA_HOST.replace(/\/$/, '')}/`,
    ]);
    result.ollama = !!ollamaOk;
  } catch (e) {
    result.ollama = false;
  }

  try {
    // First try shared client if available
    if (redisClient) {
      try {
        const pong = await (redisClient as any).ping();
        result.redis = (typeof pong === 'string') ? true : !!pong;
        try { console.log('Health check: redisClient.ping =>', String(pong)) } catch {}
      } catch (re) {
        try { console.error('Health check: redisClient.ping failed', String(re)) } catch {}
        // try a fresh short-lived connection using configured REDIS_HOST
        try {
          if (REDIS_HOST) {
            const tmp = new Redis(REDIS_HOST);
            const pong2 = await tmp.ping();
            result.redis = (typeof pong2 === 'string') ? true : !!pong2;
            try { console.log('Health check: one-off ping =>', String(pong2)) } catch {}
            try { await tmp.quit(); } catch {}
          } else {
            result.redis = false;
          }
        } catch (re2) {
          try { console.error('Health check: one-off ping failed', String(re2)) } catch {}
          result.redis = false;
        }
      }
    } else {
      // no shared client: try one-off connection
      try {
        if (REDIS_HOST) {
          try { console.log('Health check: no shared client, trying one-off to', REDIS_HOST) } catch {}
          const tmp = new Redis(REDIS_HOST);
          const pong = await tmp.ping();
          result.redis = (typeof pong === 'string') ? true : !!pong;
          try { console.log('Health check: one-off ping =>', String(pong)) } catch {}
          try { await tmp.quit(); } catch {}
        } else {
          result.redis = false;
        }
      } catch (re) {
        try { console.error('Health check: one-off ping failed', String(re)) } catch {}
        result.redis = false;
      }
    }
  } catch (e) {
    result.redis = false;
  }

  res.json(result);
});

export default router;
