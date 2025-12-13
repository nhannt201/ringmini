import axios from 'axios';
import { QDRANT_HOST } from '@/config';

const client = axios.create({ baseURL: QDRANT_HOST, timeout: 20000 });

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

export async function upsertPoint(collection: string, point: { id: number | string; vector: number[]; payload?: Record<string, unknown> }, vectorName = 'vector_text') {
  const qpoint = { id: point.id, payload: point.payload ?? {}, vectors: { [vectorName]: point.vector } };
  const body = { points: [qpoint] };
  return client.put(`/collections/${encodeURIComponent(collection)}/points`, body);
}

export async function deletePoint(collection: string, id: number | string) {
  return client.post(`/collections/${encodeURIComponent(collection)}/points/delete`, { ids: [id] });
}

export async function searchVectors(collection: string, vector: number[], limit = 10, scoreThreshold?: number, vectorName = 'vector_text') {
  const body: Record<string, unknown> = { vector, limit, vector_name: vectorName };
  if (scoreThreshold !== undefined && scoreThreshold !== null) {
    body['filter'] = { must: [{ key: 'score', range: { gte: scoreThreshold } }] };
  }
  const res = await client.post(`/collections/${encodeURIComponent(collection)}/points/search`, body);
  return res.data;
}
