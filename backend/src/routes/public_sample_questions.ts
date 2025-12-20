import { Router } from 'express';
import pool from '@/db';
import { validateEphemeralTokenAndConsume } from '@/services/ephemeral_token';
import redisClient from '@/services/redis_client';

const router = Router();

// Helper: Fisher-Yates shuffle
function shuffle<T>(arr: T[]) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

// Public GET random sample questions (limit optional)
router.get('/', async (req, res) => {
  // require a valid ephemeral token header for public GET
  const headerToken = String(req.headers['x-rnm-token'] || '');
  const headerSession = String(req.headers['x-rnm-session'] || '') || undefined;
  const fingerprint = `${req.ip || ''}|${String(req.headers['user-agent'] || '')}`;
  if (!await validateEphemeralTokenAndConsume(headerToken, headerSession, fingerprint)) return res.status(403).json({ error: 'invalid or missing token' });

  const limit = Math.min(4, Math.max(1, Number(req.query.limit) || 3));
  try {
    // If Redis available, use a shuffled queue stored in Redis to serve ids without repeats
    if (redisClient) {
      const key = 'public_sample_questions:queue';

      // Ensure queue has enough items; if not, refill from DB with a shuffled ordering
      const len = await redisClient.llen(key);
      if (len < limit) {
        const [allRows] = await pool.query('SELECT id FROM sample_questions') as any;
        const ids: number[] = (allRows || []).map((r: any) => Number(r.id)).filter(Boolean);
        if (ids.length === 0) {
          return res.json([]);
        }
        shuffle(ids);
        // replace existing queue with new shuffled list
        await redisClient.del(key);
        // rpush accepts string values
        await redisClient.rpush(key, ...ids.map(String));
      }

      // Pop up to `limit` ids from the queue
      const idsToServe: number[] = [];
      for (let i = 0; i < limit; i++) {
        const id = await redisClient.lpop(key);
        if (!id) break;
        idsToServe.push(Number(id));
      }

      // If for some reason we couldn't pop any ids (race or empty), fallback to RAND() query
      if (idsToServe.length === 0) {
        const [rows] = await pool.query('SELECT id, question FROM sample_questions ORDER BY RAND() LIMIT ?', [limit]) as any;
        const questions = (rows || []).map((r: any) => String(r?.question || r));
        return res.json(questions);
      }

      // Fetch rows for popped ids preserving the order using FIELD()
      const placeholders = idsToServe.map(() => '?').join(',');
      const sql = `SELECT id, question FROM sample_questions WHERE id IN (${placeholders}) ORDER BY FIELD(id, ${placeholders})`;
      // duplicate params array because FIELD(...) needs same ordering
      const params = [...idsToServe, ...idsToServe];
      const [rows] = await pool.query(sql, params) as any;
      const questions = (rows || []).map((r: any) => String(r?.question || r));
      return res.json(questions);
    }

    // Fallback when Redis not configured: return array of question strings
    const [rows] = await pool.query('SELECT id, question FROM sample_questions ORDER BY RAND() LIMIT ?', [limit]) as any;
    const questions = (rows || []).map((r: any) => String(r?.question || r));
    res.json(questions);
  } catch (e:any) {
    res.status(500).json({ error: 'failed', detail: e?.message || String(e) });
  }
});

export default router;
