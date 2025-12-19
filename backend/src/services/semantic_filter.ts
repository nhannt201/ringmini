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
  detailed?: Array<{ index: number; excerpt: string; score: number; match: boolean }>;
};

// New implementation: use SEMANTIC_HOST /embed to get embeddings for [userQuestion, ...candidateTexts]
// and compute cosine similarities locally. This avoids relying on a separate /filter endpoint.
export async function filterBySemanticService(userQuestion: string, candidateTexts: string[], threshold?: number): Promise<FilterResult | null> {
  if (!candidateTexts || candidateTexts.length === 0) return { similarities: [], matches: [], related_snippets: [], any_match: false };
  try {
    const url = `${SEMANTIC_HOST.replace(/\/$/, '')}/embed`;
    const texts = [userQuestion, ...candidateTexts];
    const start = Date.now();
    const resp = await axios.post(url, { texts }, { timeout: 20000 });
    const dur = Date.now() - start;
    const mats = resp.data?.embeddings || [];
    if (!Array.isArray(mats) || mats.length < 1) return null;
    const qVec = mats[0];
    const sVecs = mats.slice(1);
    const sims: number[] = [];
    const matches: boolean[] = [];
    const related: string[] = [];
    const thresh = (typeof threshold === 'number') ? threshold : 0.72;
    for (let i = 0; i < sVecs.length; i++) {
      const a = qVec;
      const b = sVecs[i];
      // compute cosine
      let sim = 0;
      try {
        const dot = (a || []).reduce((s: number, v: any, idx: number) => s + (v || 0) * (b[idx] || 0), 0);
        const na = Math.sqrt((a || []).reduce((s: number, v: any) => s + (v || 0) * (v || 0), 0));
        const nb = Math.sqrt((b || []).reduce((s: number, v: any) => s + (v || 0) * (v || 0), 0));
        sim = (na && nb) ? (dot / (na * nb)) : 0;
      } catch (e) { sim = 0; }
      sims.push(sim);
      const ok = sim >= Number(thresh);
      matches.push(ok);
      if (ok) related.push(candidateTexts[i]);
    }

    const diagnostics = { url: `${SEMANTIC_HOST}/embed`, duration_ms: dur, snippets_count: candidateTexts.length, threshold: thresh, matches_count: matches.filter(Boolean).length, sample_sims: sims.slice(0, 5), sample_matches: matches.slice(0, 5) };
    // build detailed per-snippet diagnostics (safe truncation of text)
    const detailed = sims.map((score: number, i: number) => ({ index: i, excerpt: String(candidateTexts[i] || '').slice(0, 300), score, match: !!matches[i] }));

    // persist enhanced JSONL diagnostic entry (one-per-request)
    try {
      const dir = path.dirname(LOG_FILE);
      await mkdir(dir, { recursive: true });
      const entry = {
        timestamp: new Date().toISOString(),
        url,
        duration_ms: dur,
        question_excerpt: String(userQuestion || '').slice(0, 500),
        snippets_count: candidateTexts.length,
        similarities: sims,
        matches,
        related_snippets: related,
        diagnostics,
        detailed
      };
      await appendFile(LOG_FILE, JSON.stringify(entry) + '\n');
    } catch (logErr) { /* ignore logging failures */ }

    return { similarities: sims, matches, related_snippets: related, any_match: matches.some(Boolean), diagnostics, detailed };
  } catch (e: any) {
    try { console.warn('semantic filter embed call failed', { err: e?.message || String(e), host: SEMANTIC_HOST, count: candidateTexts.length }); } catch (ee) {}
    return null;
  }
}

export default { filterBySemanticService };
