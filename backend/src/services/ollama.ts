import axios from 'axios';
import { OLLAMA_HOST } from '@/config';

const client = axios.create({ baseURL: OLLAMA_HOST, timeout: 120000 });

// Note: Ollama's local API path may vary. This wrapper tries common endpoints.
export async function embedText(text: string, model = 'embeddinggemma:latest') {
  // Try /embed then /api/embed then /api/embeddings
  const body = { model, input: text };
  const tries = ['/embed', '/api/embed', '/api/embeddings', '/embeddings'];
  for (const path of tries) {
    try {
      const res = await client.post(path, body);
      if (res?.data) {
        // try extract vector from common shapes
        if (Array.isArray(res.data) && res.data[0]?.embedding) return res.data[0].embedding;
        if (res.data?.embedding) return res.data.embedding;
        if (res.data?.embeddings) return res.data.embeddings[0];
        return res.data;
      }
    } catch (err) {
      // try next
    }
  }
  throw new Error('Unable to call Ollama embedding endpoint; check OLLAMA_HOST and API path');
}

export async function getEmbeddingSize() {
  try {
    const v = await embedText('test');
    if (Array.isArray(v)) return v.length;
  } catch (e) {
    // noop
  }
  // EmbeddingGemma default dimension is 768
  return 768;
}
