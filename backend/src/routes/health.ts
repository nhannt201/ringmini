import { Router } from 'express';
import { testConnection } from '@/db';
import axios from 'axios';
import { QDRANT_HOST, OLLAMA_HOST } from '@/config';

const router = Router();

router.get('/', async (req, res) => {
  const result: any = { mariadb: false, qdrant: false, ollama: false };
  try {
    await testConnection();
    result.mariadb = true;
  } catch (err) {
    result.mariadb = false;
  }

  try {
    const r = await axios.get(QDRANT_HOST + '/collections').catch(() => null);
    if (r) result.qdrant = true;
  } catch (e) {}

  try {
    const r = await axios.get(OLLAMA_HOST + '/models').catch(() => null);
    if (r) result.ollama = true;
  } catch (e) {}

  res.json(result);
});

export default router;
