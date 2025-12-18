import axios from 'axios';
import { SEMANTIC_HOST } from '@/config';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
const appendFile = promisify(fs.appendFile);
const mkdir = promisify(fs.mkdir);
const LOG_FILE = path.resolve(__dirname, '..', '..', 'logs', 'semantic.log');

type FilterResult = {
  similarities: number[];
  matches: boolean[];
  related_snippets: string[];
  any_match: boolean;
  diagnostics?: any;
};

/**
 * Send the user question and candidate texts to the semantic filter service.
 * @param userQuestion
 * @param candidateTexts array of strings (same order will be returned in `matches`)
 * @param threshold optional threshold override
 */
export async function filterBySemanticService(userQuestion: string, candidateTexts: string[], threshold?: number): Promise<FilterResult | null> {
  if (!candidateTexts || candidateTexts.length === 0) return { similarities: [], matches: [], related_snippets: [], any_match: false };
  try {
    const url = `${SEMANTIC_HOST.replace(/\/$/, '')}/filter`;
    const payload: any = { user_question: userQuestion, snippets: candidateTexts };
    if (typeof threshold === 'number') payload.threshold = threshold;
    const start = Date.now();
    const resp = await axios.post(url, payload, { timeout: 20_000 });
    const dur = Date.now() - start;
    try { console.debug('semantic filter ok', { url, count: candidateTexts.length, duration_ms: dur }); } catch (e) {}
    // persist returned logs (if any) to a local file for later inspection
    try {
      const dir = path.dirname(LOG_FILE);
      await mkdir(dir, { recursive: true });
      const entry: any = {
        timestamp: new Date().toISOString(),
        url,
        duration_ms: dur,
        question_excerpt: String(userQuestion || '').slice(0, 500),
        snippets_count: Array.isArray(candidateTexts) ? candidateTexts.length : 0,
        response: resp.data,
      };
      await appendFile(LOG_FILE, JSON.stringify(entry) + '\n');
    } catch (logErr) {
      try { console.warn('failed to write semantic log', logErr); } catch (ee) {}
    }

    return resp.data as FilterResult;
  } catch (e: any) {
    try { console.warn('semantic filter call failed', { err: e?.message || String(e), host: SEMANTIC_HOST, count: candidateTexts.length }); } catch (ee) {}
    return null;
  }
}

export default { filterBySemanticService };
