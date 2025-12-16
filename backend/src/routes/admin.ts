import { Router } from 'express';
import redisClient from '@/services/redis_client';
import { scrollPoints, deletePoint, deletePointsByPayload } from '@/services/qdrant';
import { deleteQdrantCollection } from '@/services/qdrant';

const router = Router();

// POST /api/admin/redis/clear
router.post('/redis/clear', async (req, res) => {
  try {
    if (!redisClient) return res.status(503).json({ ok: false, error: 'redis not configured' });
    // use KEYS for simplicity (dataset expected to be small). In production use SCAN.
    const keys = await redisClient.keys('public:cache:*');
    if (keys && keys.length) {
      await redisClient.del(...keys);
    }
    return res.json({ ok: true, deleted: keys.length });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: String(e) });
  }
});

// POST /api/admin/qdrant/reconcile-public-cache
router.post('/qdrant/reconcile-public-cache', async (req, res) => {
  try {
    if (!redisClient) return res.status(503).json({ ok: false, error: 'redis not configured' });
    const collection = 'public_chat_cache';
    const batchDeleteIds: string[] = [];
    let scanned = 0;
    // use scrollPoints helper to iterate all points (returns payloads)
    try {
      const points = await scrollPoints(collection, 200, false);
      for (const p of points) {
        scanned++;
        const payload = p.payload || p;
        const cacheId = payload?.cache_id ?? payload?.cacheId ?? null;
        if (!cacheId) continue;
        try {
          const exists = await redisClient.get(`public:cache:${cacheId}`);
          if (!exists) {
            batchDeleteIds.push(cacheId);
          }
        } catch (e) {
          // if redis check fails, skip this id (best-effort)
        }
      }
    } catch (e) {
      return res.status(500).json({ ok: false, error: 'qdrant scroll failed', detail: String(e) });
    }

    let deleted = 0;
    // delete in batches to avoid excessively large requests
    const BATCH = 50;
    for (const id of batchDeleteIds) {
      try {
        // delete by payload cache_id to be compatible with different Qdrant delete shapes
        await deletePointsByPayload(collection, 'cache_id', id);
        deleted++;
      } catch (e) {
        try { console.warn('failed to delete qdrant point by payload', { collection, id, err: (e as any)?.response?.data || (e as any)?.message || e }); } catch {}
      }
    }

    return res.json({ ok: true, scanned, stale_found: deleted });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: String(e) });
  }
});

export default router;

// POST /api/admin/clear-all-cache
router.post('/clear-all-cache', async (req, res) => {
  try {
    // clear redis keys if available
    let redisDeleted = 0;
    if (redisClient) {
      try {
        const keys = await redisClient.keys('public:cache:*');
        if (keys && keys.length) {
          await redisClient.del(...keys);
          redisDeleted = keys.length;
        }
      } catch (e) {
        try { console.warn('redis clear failed', e); } catch {}
      }
    }

    // drop qdrant collection for fast cleanup
    let qdrantDeleted = false;
    try {
      await deleteQdrantCollection('public_chat_cache');
      qdrantDeleted = true;
    } catch (e) {
      try { console.warn('qdrant drop collection failed', e); } catch {}
    }

    return res.json({ ok: true, redisDeleted, qdrantCollectionDropped: qdrantDeleted });
  } catch (e:any) {
    return res.status(500).json({ ok: false, error: String(e) });
  }
});
