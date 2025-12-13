import { Router } from 'express';
import { testConnection } from '@/db';
import axios from 'axios';
import { QDRANT_HOST, OLLAMA_HOST } from '@/config';

const router = Router();

async function tryUrls(urls: string[]) {
  for (const u of urls) {
    try {
      const r = await axios.get(u, { timeout: 3000 });
      if (r && (r.status >= 200 && r.status < 300)) return true;
    } catch (e: any) {
      // continue trying next
    }
  }
  return false;
}

router.get('/', async (req, res) => {
  const result: any = { mariadb: false, qdrant: false, ollama: false };
  try {
    await testConnection();
    result.mariadb = true;
  } catch (err) {
    result.mariadb = false;
  }

  try {
    const qOk = await tryUrls([
      `${QDRANT_HOST.replace(/\/$/, '')}/collections`,
      `${QDRANT_HOST.replace(/\/$/, '')}/api/collections`,
    ]);
    result.qdrant = !!qOk;
  } catch (e) {
    result.qdrant = false;
  }

  try {
    const ollamaOk = await tryUrls([
      `${OLLAMA_HOST.replace(/\/$/, '')}/models`,
      `${OLLAMA_HOST.replace(/\/$/, '')}/api/models`,
      `${OLLAMA_HOST.replace(/\/$/, '')}/`,
    ]);
    result.ollama = !!ollamaOk;
  } catch (e) {
    result.ollama = false;
  }

  res.json(result);
});

export default router;
