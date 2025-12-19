import redisClient from '@/services/redis_client';
import { createQdrantCollection, getCollectionInfo, chooseVectorName, searchVectors, deletePoint } from './qdrant';
import { PUBLIC_CHAT_CACHE_MIN_SCORE, PUBLIC_CHAT_CACHE_CHUNK_SIZE, PUBLIC_CHAT_CACHE_CHUNK_DELAY_MS, PUBLIC_CHAT_CACHE_TTL_SECONDS } from '@/config';

export async function findCacheHit(collection: string, vector: number[]) {
  try {
    const cacheCollection = collection;
    const info = await getCollectionInfo(cacheCollection);
    const vName = chooseVectorName(info, 'vector_question');
    const qres = await searchVectors(cacheCollection, vector, 1, Number(PUBLIC_CHAT_CACHE_MIN_SCORE) || 0.8, vName);
    const hits = qres?.result || qres?.points || qres?.data || qres || [];
    return hits && hits.length ? hits[0] : null;
  } catch (e) {
    return null;
  }
}

export async function getCachedText(cacheId: string) {
  try {
    if (!redisClient) return null;
    return await redisClient.get(`public:cache:${cacheId}`);
  } catch (e) {
    return null;
  }
}

export async function deleteStalePoint(cacheCollection: string, cacheId: string) {
  try {
    await deletePoint(cacheCollection, cacheId);
  } catch (e) {
    // ignore
  }
}

export async function streamCachedResponse(res: any, text: string, titles: any[] = [], cacheId?: string) {
  try {
    try { res.setHeader('X-Accel-Buffering', 'no'); } catch (e) {}
    try { (res as any).socket?.setTimeout(0); } catch (e) {}
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: analysis\ndata: ${JSON.stringify({ titles: titles || [], cached: true, cache_id: cacheId })}\n\n`);
    res.write(`event: summarizing\ndata: ${JSON.stringify({ status: 'summarizing', cached: true })}\n\n`);
    const CHUNK = Number(PUBLIC_CHAT_CACHE_CHUNK_SIZE) || 256;
    const DELAY = Number(PUBLIC_CHAT_CACHE_CHUNK_DELAY_MS) || 15;
    for (let i = 0; i < text.length; i += CHUNK) {
      const part = text.slice(i, i + CHUNK);
      try { res.write(`event: stream\ndata: ${JSON.stringify({ chunk: part })}\n\n`); } catch (e) {}
      // eslint-disable-next-line no-await-in-loop
      await new Promise(r => setTimeout(r, DELAY));
    }
    const result = { response: text, used: { cached: true, cache_id: cacheId } };
    res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
    res.end();
  } catch (e) {
    try { res.end(); } catch {}
  }
}

export async function ensureCacheCollection(collection = 'public_chat_cache', vectorSize = 768) {
  try {
    await createQdrantCollection(collection, vectorSize, 'vector_question');
  } catch (e) {
    // ignore
  }
}
