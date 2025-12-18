import axios from 'axios';
import { OLLAMA_HOST } from '@/config';

const client = axios.create({ baseURL: OLLAMA_HOST, timeout: 60000 });

export async function generateText(prompt: string, model = 'gemma3:270m-it-qat', temperature = 0, stream = false, opts: Record<string, any> = {}) {
  const body = { prompt, model, temperature, stream, ...opts } as any;
  const tries = ['/api/generate', '/generate'];
  for (const path of tries) {
    try {
      const res = await client.post(path, body);
      if (res?.data) {
        // common response shapes: { text } or { generations: [{text}] } or { results }
        if (typeof res.data === 'string') return res.data;
        if (res.data?.text) return res.data.text;
        if (res.data?.generation) return res.data.generation;
        if (Array.isArray(res.data?.generations) && res.data.generations[0]?.text) return res.data.generations[0].text;
        if (Array.isArray(res.data?.results) && res.data.results[0]?.text) return res.data.results[0].text;
        return JSON.stringify(res.data);
      }
    } catch (err) {
      // try next
    }
  }
  throw new Error('Unable to call Ollama generate endpoint; check OLLAMA_HOST and API path');
}

export default { generateText };
