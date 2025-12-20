import axios from 'axios';
import { QDRANT_HOST } from '@/config';

const client = axios.create({ baseURL: QDRANT_HOST, timeout: 120000 });

export interface QdrantCollectionInfo {
  name: string;
  vectors?: Record<string, { size: number; distance: string }>;
}

export async function getCollectionInfo(name: string): Promise<QdrantCollectionInfo | null> {
  try {
    const res = await client.get(`/collections/${encodeURIComponent(name)}`);
    return res.data?.result ?? null;
  } catch (err: any) {
    if (err?.response?.status === 404) return null;
    throw err;
  }
}

export function chooseVectorName(info: QdrantCollectionInfo | null, prefer = 'vector_text'){
  if (!info) return prefer
  // support multiple qdrant API shapes where vectors may be at different paths
  const candidates: Record<string, any> | undefined = (info as any).vectors || (info as any).config?.params?.vectors || (info as any).result?.config?.params?.vectors;
  if (!candidates) return prefer
  if (candidates[prefer]) return prefer
  const keys = Object.keys(candidates)
  return keys.length ? keys[0] : prefer
}

// Choose a vector name that matches the provided vector length when possible.
export function chooseVectorNameBySize(info: QdrantCollectionInfo | null, vectorLength: number | null, prefer = 'vector_text'){
  if (!info) return prefer
  const candidates: Record<string, any> | undefined = (info as any).vectors || (info as any).config?.params?.vectors || (info as any).result?.config?.params?.vectors;
  if (!candidates) return prefer
  // try prefer first
  if (candidates[prefer] && (vectorLength == null || candidates[prefer].size === vectorLength)) return prefer
  // try to find any candidate with matching size
  if (vectorLength != null) {
    for (const k of Object.keys(candidates)) {
      const v = candidates[k];
      if (v && typeof v.size === 'number' && v.size === vectorLength) return k
    }
  }
  // fallback to existing chooseVectorName behavior
  return chooseVectorName(info, prefer)
}

export async function getCollectionVectorSize(name: string, vectorName = 'vector_text'): Promise<number | null> {
  const info = await getCollectionInfo(name);
  if (!info || !info.vectors) return null;
  const v = info.vectors[vectorName];
  return v ? v.size : null;
}

export async function createQdrantCollection(name: string, vectorSize = 768, vectorName = 'vector_text') {
  const existing = await getCollectionInfo(name);
  if (existing) {
    const existingSize = existing.vectors?.[vectorName]?.size;
    if (existingSize && existingSize !== vectorSize) {
      throw new Error(`Qdrant collection '${name}' already exists with vector '${vectorName}' size=${existingSize}, expected=${vectorSize}`);
    }
    return;
  }

  const payload = {
    vectors: {
      [vectorName]: { size: vectorSize, distance: 'Cosine' },
    },
  };
  await client.put(`/collections/${encodeURIComponent(name)}`, payload).catch((err: any) => {
    if (err?.response?.status === 409) return;
    throw err;
  });
}

export async function deleteQdrantCollection(name: string) {
  try {
    await client.delete(`/collections/${encodeURIComponent(name)}`);
  } catch (err: any) {
    if (err?.response?.status === 404) return;
    throw err;
  }
}

export async function upsertPoint(collection: string, point: { id: number | string; vector?: number[]; vectors?: Record<string, number[]>; payload?: Record<string, unknown> }, vectorName = 'vector_text') {
  // support either a single `vector` (with vectorName) or multiple named `vectors`
  const vectors = point.vectors ? point.vectors : (point.vector ? { [vectorName]: point.vector } : {});
  const qpoint: any = { id: point.id, payload: point.payload ?? {} };
  if (vectors && Object.keys(vectors).length) qpoint.vectors = vectors;
  const body = { points: [qpoint] };
  return client.put(`/collections/${encodeURIComponent(collection)}/points`, body);
}

export async function deletePoint(collection: string, id: number | string) {
  try {
    return await client.post(`/collections/${encodeURIComponent(collection)}/points/delete`, { ids: [id] });
  } catch (err: any) {
    // Some Qdrant builds expect different delete shapes or fail on string ids.
    // Fallback: attempt delete by payload filter for common `cache_id` payload.
    try {
      return await client.post(`/collections/${encodeURIComponent(collection)}/points/delete`, { filter: { must: [{ key: 'cache_id', match: { value: id } }] } });
    } catch (err2) {
      // rethrow original error if fallback also fails
      throw err;
    }
  }
}

export async function deletePointsByPayload(collection: string, key: string, value: string | number) {
  const url = `/collections/${encodeURIComponent(collection)}/points/delete`;
  const attempts: any[] = []
  // common shape: { filter: { must: [{ key, match: { value } }] } }
  attempts.push({ filter: { must: [{ key, match: { value } }] } })
  // some Qdrant versions expect payload key path like 'payload.content_id'
  attempts.push({ filter: { must: [{ key: `payload.${key}`, match: { value } }] } })
  // some variants wrap value in typed object
  attempts.push({ filter: { must: [{ key, match: { value: { string_value: String(value) } } }] } })
  attempts.push({ filter: { must: [{ key: `payload.${key}`, match: { value: { string_value: String(value) } } }] } })
  // try numeric-typed shapes as well (some qdrant builds or client libs expect typed value objects)
  if (!isNaN(Number(value))) {
    const n = Number(value)
    attempts.push({ filter: { must: [{ key, match: { value: n } }] } })
    attempts.push({ filter: { must: [{ key: `payload.${key}`, match: { value: n } }] } })
    attempts.push({ filter: { must: [{ key, match: { value: { integer_value: n } } }] } })
    attempts.push({ filter: { must: [{ key: `payload.${key}`, match: { value: { integer_value: n } } }] } })
    attempts.push({ filter: { must: [{ key, match: { value: { number_value: n } } }] } })
    attempts.push({ filter: { must: [{ key: `payload.${key}`, match: { value: { number_value: n } } }] } })
  }

  // Also try wrapped shapes some Qdrant versions expect: { points: { selector: { filter: ... } } }
  const wrappedAttempts: any[] = []
  for (const a of attempts) {
    if (a && a.filter) {
      wrappedAttempts.push({ points: { selector: { filter: a.filter } } })
      // some older variants expect top-level "points" with "filter" directly
      wrappedAttempts.push({ points: { filter: a.filter } })
    }
  }
  // prepend wrapped attempts to try them early
  attempts.unshift(...wrappedAttempts)

  let lastErr: any = null
  for (const body of attempts) {
    try {
      const res = await client.post(url, body)
      // treat 2xx as success
      if (res && res.status && res.status >= 200 && res.status < 300) return res
    } catch (err: any) {
      lastErr = err
      try { console.warn('deletePointsByPayload attempt failed', { collection, body, status: (err as any)?.response?.status, data: (err as any)?.response?.data }) } catch {}
      // try next
    }
  }
  // if all attempts failed, throw last error
  throw lastErr || new Error('deletePointsByPayload failed')
}

export async function searchVectors(collection: string, vector: number[], limit = 20, scoreThreshold?: number, vectorName = 'vector_text') {
  // Ensure collection exists (best-effort). If collection missing, try to create it using the detected vector size.
  try {
    let info = await getCollectionInfo(collection);
    // If collection doesn't exist, try to create it with detected vector size
    // If collection info is missing, retry once (transient network or race)
    if (!info) {
      try {
        await new Promise((r) => setTimeout(r, 200));
        info = await getCollectionInfo(collection);
      } catch (e) {
        try { console.warn('qdrant getCollectionInfo retry failed', { collection, err: (e as any)?.message || e }); } catch (ee) {}
      }
      // still missing -> attempt best-effort create. If create fails (e.g., 409), re-fetch info to discover existing collection.
      if (!info) {
        try {
          await createQdrantCollection(collection, Array.isArray(vector) ? vector.length : 768, vectorName);
        } catch (e) {
          try { console.warn('qdrant create collection attempt failed (will re-check info)', { collection, err: (e as any)?.response?.data || (e as any)?.message || e }); } catch (ee) {}
          try {
            // re-fetch collection info after failed create to learn about existing collection shape
            info = await getCollectionInfo(collection);
            try { console.debug('qdrant post-create getCollectionInfo', collection, info ? info.vectors : null); } catch (ee) {}
          } catch (re) {
            try { console.warn('qdrant post-create getCollectionInfo failed', { collection, err: (re as any)?.message || re }); } catch (ee) {}
          }
        }
      }
    }
    // If collection exists, prefer a vector name whose size matches the provided vector length
    const detectedInfo = info || null;
    const vecLen = Array.isArray(vector) ? vector.length : null;
    try { console.debug('qdrant search: collection', collection, 'provided_vector_length', vecLen); } catch (e) {}
    if (detectedInfo) {
      try { console.debug('qdrant collection info', collection, detectedInfo.vectors); } catch(e){}
      const preferredBySize = chooseVectorNameBySize(detectedInfo, vecLen, vectorName);
      vectorName = preferredBySize || vectorName;
      // if none of the collection vectors match the provided vector length, skip remote search attempts
      const sizes = Object.keys((detectedInfo as any).vectors || {}).map(k => (detectedInfo as any).vectors[k]?.size).filter(Boolean);
      if (vecLen != null && sizes.length && !sizes.includes(vecLen)) {
        try { console.warn('qdrant search: vector length mismatch for collection, falling back to local scoring', { collection, provided_len: vecLen, available_sizes: sizes, chosen_vector_name: vectorName }); } catch(e){}
        // directly go to fallback local scoring to avoid repeated remote errors
        const points: any[] = await scrollPoints(collection, 1000, true);
        const hits: Array<{ id: any; score: number; payload: any }> = [];
        const qVec = vector;
        const qNorm = Math.sqrt(qVec.reduce((s, v) => s + v * v, 0));
        for (const p of points) {
          const vecObj = p.vector || p.result?.vector;
          let pv: number[] | undefined = undefined;
          if (vecObj) {
            if (Array.isArray(vecObj[vectorName])) pv = vecObj[vectorName];
            else if (Array.isArray(vecObj)) pv = vecObj as any;
            else if (vecObj[vectorName]?.length) pv = vecObj[vectorName];
          }
          if (!pv) continue;
          const dot = pv.reduce((s, v, i) => s + (v || 0) * (qVec[i] || 0), 0);
          const pNorm = Math.sqrt(pv.reduce((s, v) => s + (v || 0) * (v || 0), 0));
          const score = (pNorm && qNorm) ? (dot / (pNorm * qNorm)) : 0;
          if (scoreThreshold !== undefined && score < (scoreThreshold as number)) continue;
          const safePayload = p.payload ? JSON.parse(JSON.stringify(p.payload)) : {};
          hits.push({ id: p.id, score, payload: safePayload });
        }
        hits.sort((a, b) => b.score - a.score);
        return { result: hits.slice(0, limit) };
      }
    }
  } catch (e) {
    // ignore
  }

  // Try multiple request shapes to accommodate different Qdrant API expectations
  const url = `/collections/${encodeURIComponent(collection)}/points/search`;

  const attempts: Array<{ body: Record<string, unknown>; desc: string }> = [];
  // Try a shape that some Qdrant versions expect for named vectors:
  // { vector: { name: '<vectorName>', vector: [...] }, limit, with_payload: true }
  attempts.push({ body: { vector: { name: vectorName, vector }, limit, with_payload: true }, desc: 'vector.name+vector' });
  // 2) common shape: vector, limit, vector_name
  attempts.push({ body: { vector, limit, vector_name: vectorName, with_payload: true }, desc: 'vector + vector_name' });
  // 3) named vector inside `vector` (other variants)
  attempts.push({ body: { vector: { [vectorName]: vector }, limit, with_payload: true }, desc: 'named vector object' });
  // 4) anonymous vector (use default collection vector)
  attempts.push({ body: { vector, limit, with_payload: true }, desc: 'vector only' });

  if (scoreThreshold !== undefined && scoreThreshold !== null) {
    for (const a of attempts) {
      a.body['score_threshold'] = Number(scoreThreshold);
    }
  }

  // remember which attempt shape worked for a collection to prefer it next time
  const successfulShapeCache: Map<string, string> = (searchVectors as any)._shapeCache || new Map();
  (searchVectors as any)._shapeCache = successfulShapeCache;
  const cached = successfulShapeCache.get(collection);
  if (cached) {
    const idx = attempts.findIndex(a => a.desc === cached);
    if (idx > 0) {
      const [item] = attempts.splice(idx, 1);
      attempts.unshift(item);
    }
  }

  let lastErr: any = null;
  for (const attempt of attempts) {
    // if we have a cached working shape for this collection, prefer it
    const cached = successfulShapeCache.get(collection);
    if (cached && attempt.desc !== cached) {
      // skip until we reach the cached one (we'll try others later on a miss)
      // this keeps attempts deterministic but prefers known-good shape
    }
    try {
      const res = await client.post(url, attempt.body as any);
      // return raw data on success
      try { console.debug('qdrant search succeeded with shape', attempt.desc); } catch(e){}
      successfulShapeCache.set(collection, attempt.desc);
      return res.data;
    } catch (err: any) {
      lastErr = err;
      try { console.warn('qdrant search attempt failed', attempt.desc, (err as any)?.response?.data || (err as any)?.message || err); } catch(e){}
      // try next shape
    }
  }
  // if all attempts failed, throw the last error
  // Fallback: fetch points and compute cosine similarity locally (handles named-vector mismatches)
  try {
    const points: any[] = await scrollPoints(collection, 1000, true);
    // extract vectors under vectorName from each point
    const hits: Array<{ id: any; score: number; payload: any }> = [];
    const qVec = vector;
    const qNorm = Math.sqrt(qVec.reduce((s, v) => s + v * v, 0));
    for (const p of points) {
      const vecObj = p.vector || p.result?.vector;
      let pv: number[] | undefined = undefined;
      if (vecObj) {
        if (Array.isArray(vecObj[vectorName])) pv = vecObj[vectorName];
        else if (Array.isArray(vecObj)) pv = vecObj as any;
        else if (vecObj[vectorName]?.length) pv = vecObj[vectorName];
      }
      if (!pv) continue;
      const dot = pv.reduce((s, v, i) => s + (v || 0) * (qVec[i] || 0), 0);
      const pNorm = Math.sqrt(pv.reduce((s, v) => s + (v || 0) * (v || 0), 0));
      const score = (pNorm && qNorm) ? (dot / (pNorm * qNorm)) : 0;
      if (scoreThreshold !== undefined && score < (scoreThreshold as number)) continue;
      // minimize payload to avoid circular refs and large vectors
      const safePayload = p.payload ? JSON.parse(JSON.stringify(p.payload)) : {};
      hits.push({ id: p.id, score, payload: safePayload });
    }
    // sort descending (higher cosine -> more similar)
    hits.sort((a, b) => b.score - a.score);
    return { result: hits.slice(0, limit) };
  } catch (fallbackErr) {
    throw lastErr || fallbackErr;
  }
}

// Scroll points from a collection, optionally including vectors
export async function scrollPoints(collection: string, limit = 100, with_vector = false) {
  const url = `/collections/${encodeURIComponent(collection)}/points/scroll`;
  const all: any[] = [];
  let offset: any = null;
  while (true) {
    const body: any = { limit };
    if (offset) body.offset = offset;
    if (with_vector) body.with_vector = true;
    const res = await client.post(url, body);
    const pts = res.data?.result?.points || res.data?.points || [];
    for (const p of pts) all.push(p);
    const next = res.data?.result?.next_page_offset ?? res.data?.next_page_offset ?? null;
    if (!next) break;
    offset = next;
  }
  return all;
}
