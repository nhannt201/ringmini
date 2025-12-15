import { Router } from 'express';
import redisClient from '@/services/redis_client';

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

export default router;
