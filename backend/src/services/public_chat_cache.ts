import redisClient from '@/services/redis_client';
import { createQdrantCollection, getCollectionInfo, chooseVectorName, chooseVectorNameBySize, searchVectors, deletePoint, scrollPoints } from './qdrant';
import { PUBLIC_CHAT_CACHE_MIN_SCORE, PUBLIC_CHAT_CACHE_CHUNK_SIZE, PUBLIC_CHAT_CACHE_CHUNK_DELAY_MS, PUBLIC_CHAT_CACHE_TTL_SECONDS } from '@/config';

export async function findCacheHit(collection: string, vector: number[]) {
  try {
    const cacheCollection = collection;
    const info = await getCollectionInfo(cacheCollection);
    const vecLen = Array.isArray(vector) ? vector.length : null;
    // prefer a vector name that matches the embedding length when possible
    const vName = chooseVectorNameBySize(info, vecLen, 'vector_question');
    try {
      const qres = await searchVectors(cacheCollection, vector, 1, Number(PUBLIC_CHAT_CACHE_MIN_SCORE) || 0.8, vName);
      const hits = qres?.result || qres?.points || qres?.data || qres || [];
      if (hits && hits.length) return hits[0];
    } catch (e) {
      try { console.warn('public cache: qdrant search failed, will attempt local scoring', { collection: cacheCollection, err: (e as any)?.response?.data || (e as any)?.message || e, chosen_vector_name: vName, provided_vec_len: vecLen }); } catch (ee) {}
    }

    // If collection exists but vector sizes do not include provided length, do a local scroll + cosine similarity
    try {
      const sizes = Object.keys((info as any)?.vectors || {}).map(k => (info as any).vectors[k]?.size).filter(Boolean);
      if (vecLen != null && sizes.length && !sizes.includes(vecLen)) {
        try { console.debug('public cache: collection vector sizes mismatch, performing local scoring', { collection: cacheCollection, provided_len: vecLen, available_sizes: sizes }); } catch (e) {}
        const pts = await scrollPoints(cacheCollection, 1000, true);
        const qVec = vector;
        const qNorm = Math.sqrt(qVec.reduce((s, v) => s + v * v, 0));
        let best: any = null;
        for (const p of pts) {
          const vecObj = p.vector || p.result?.vector;
          let pv: number[] | undefined = undefined;
          if (vecObj) {
            if (Array.isArray(vecObj['vector_question'])) pv = vecObj['vector_question'];
            else if (Array.isArray(vecObj)) pv = vecObj as any;
            else if (vecObj['vector_question']?.length) pv = vecObj['vector_question'];
          }
          if (!pv) continue;
          const dot = pv.reduce((s, v, i) => s + (v || 0) * (qVec[i] || 0), 0);
          const pNorm = Math.sqrt(pv.reduce((s, v) => s + (v || 0) * (v || 0), 0));
          const score = (pNorm && qNorm) ? (dot / (pNorm * qNorm)) : 0;
          if (score >= Number(PUBLIC_CHAT_CACHE_MIN_SCORE) || best == null || score > best.score) {
            best = { id: p.id, score, payload: p.payload ? JSON.parse(JSON.stringify(p.payload)) : {} };
          }
        }
        if (best) return best;
      }
    } catch (e) {
      try { console.warn('public cache: local scoring failed', { err: (e as any)?.message || e }); } catch (ee) {}
    }

    return null;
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
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    // ensure we don't leak score information in analysis streaming
    const safeTitles = (titles || []).map((t: any) => ({ title: t?.title || null, excerpt: t?.excerpt || null })).filter((t: any) => t.title);
    res.write(`event: analysis\ndata: ${JSON.stringify({ titles: safeTitles, cached: true, cache_id: cacheId })}\n\n`);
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
