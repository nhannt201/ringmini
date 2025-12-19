import axios from 'axios';
import { SEMANTIC_HOST } from '@/config';

const semanticClient = axios.create({ baseURL: SEMANTIC_HOST, timeout: 120000 });

// embedText: use the external semantic service (MiniLM L6 v2) only.
// Do NOT fallback to Ollama/embeddinggemma; if SEMANTIC_HOST is not configured
// or the call fails, throw an error so callers are aware and can handle it.
export async function embedText(text: string) {
  if (!SEMANTIC_HOST) throw new Error('SEMANTIC_HOST not configured');
  const res = await semanticClient.post('/embed', { texts: [text] });
  if (res?.data?.embeddings && Array.isArray(res.data.embeddings) && res.data.embeddings[0]) {
    return res.data.embeddings[0];
  }
  throw new Error('semantic embed failed');
}

export async function getEmbeddingSize() {
  if (!SEMANTIC_HOST) return 384;
  try {
    const res = await semanticClient.post('/embed', { texts: ['test'] });
    if (res?.data?.embeddings && Array.isArray(res.data.embeddings) && res.data.embeddings[0]) return res.data.embeddings[0].length;
  } catch (e) {}
  return 384;
}
