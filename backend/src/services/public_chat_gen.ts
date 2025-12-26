import axios from 'axios';
import { OLLAMA_HOST } from '@/config';
import { sanitizeChunk, parseStreamedText } from '@/routes/public_chat_helpers';
import { generateText } from './ollama_gen';

export async function generateWithStream(prompt: string, model: string, temperature = 0, onChunk?: (chunk: string) => void, onThinking?: (chunk: string) => void, opts: Record<string, any> = {}) {
  // merge defaults with provided opts (ensure reasonable defaults)
  const finalOpts = { num_ctx: 2048, ...opts };
  // Try common endpoints for Ollama streaming
  const genUrlCandidates = [`${OLLAMA_HOST}/api/generate`, `${OLLAMA_HOST}/generate`];
  for (const url of genUrlCandidates) {
    try {
      const genRes = await axios.post(url, { prompt, model, temperature, stream: true, ...finalOpts }, { responseType: 'stream', timeout: 0 });
      if (genRes && genRes.data) {
        const stream = genRes.data as any;
        let acc = '';
        await new Promise<void>((resolve, reject) => {
          stream.on('data', (chunk: any) => {
            try {
              const s = chunk instanceof Buffer ? chunk.toString('utf8') : String(chunk);
              acc += s;
              // parse chunk lines and detect thinking fields
              const lines = String(s || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
              for (const ln of lines) {
                let parsed: any = null;
                try { parsed = JSON.parse(ln); } catch { parsed = null }
                if (parsed && typeof parsed === 'object') {
                  // if LLM emits internal 'thinking' fields, forward separately
                  const thinking = parsed.thinking || parsed.thoughts || parsed.internal_thoughts || parsed.reasoning
                  if (typeof thinking === 'string' && thinking.trim()) {
                    try { onThinking?.(thinking) } catch {}
                  }
                  const extracted = (parsed.response || parsed.text || parsed.chunk) ? sanitizeChunk(JSON.stringify(parsed)) : ''
                  if (extracted && extracted.length && typeof onChunk === 'function') onChunk(extracted);
                } else {
                  const extracted = sanitizeChunk(ln);
                  if (extracted && extracted.length && typeof onChunk === 'function') onChunk(extracted);
                }
              }
            } catch (e) {}
          });
          stream.on('end', () => resolve());
          stream.on('close', () => resolve());
          stream.on('error', (err: any) => reject(err));
        });
        return acc;
      }
    } catch (e) {
      // try next
    }
  }
  // fallback: non-streamed generation
  try {
    const txt = await generateText(prompt, model, Number(temperature) || 0, false, finalOpts);
    return typeof txt === 'string' ? txt : JSON.stringify(txt);
  } catch (e) {
    return '';
  }
}

export function processStreamedFinal(raw: string) {
  try {
    return parseStreamedText(raw);
  } catch {
    return raw;
  }
}
