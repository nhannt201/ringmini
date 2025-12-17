import express from 'express';
import cors from 'cors';
import { PORT, CORS_ORIGIN } from '@/config';
import { testConnection, ensureTables } from '@/db';
import health from '@/routes/health';
import collections from '@/routes/collections';
import categories from '@/routes/categories';
import contents from '@/routes/contents';
import search from '@/routes/search';
import chat from '@/routes/chat';
import publicChat from '@/routes/public_chat';
import sampleQuestions from '@/routes/sample_questions';
import publicSampleQuestions from '@/routes/public_sample_questions';
import admin from '@/routes/admin';
import chatHistory from '@/routes/chat_history';
import fetchTitle from '@/routes/fetch_title';
import stats from '@/routes/stats';
import chatSettings from '@/routes/chat_settings';
import publicChatSettings from '@/routes/public_chat_settings';
import { spawn } from 'child_process';
import path from 'path';

const app = express();
app.use(express.json());
// enable CORS for the frontend dev origin (configurable via CORS_ORIGIN)
// In development, allow all origins for convenience. In production, use configured origin.
if (process.env.NODE_ENV !== 'production') {
  app.use(cors({ origin: true, credentials: true }));
} else {
  const corsOptions = CORS_ORIGIN === '*' ? { origin: true } : { origin: CORS_ORIGIN, credentials: true };
  app.use(cors(corsOptions));
}

app.use('/api/health', health);
app.use('/api/collections', collections);
app.use('/api/categories', categories);
app.use('/api/contents', contents);
app.use('/api/search', search);
app.use('/api/chat', chat);
app.use('/api/stats', stats);
app.use('/api/chat/settings', chatSettings);
app.use('/api/public/chat/settings', publicChatSettings);
app.use('/api/public/chat', publicChat);
app.use('/api/chat/history', chatHistory);
app.use('/api/fetch-title', fetchTitle);
app.use('/api/admin', admin);
app.use('/api/sample_questions', sampleQuestions);
app.use('/api/public/sample_questions', publicSampleQuestions);

app.get('/', (req, res) => res.send({ name: 'ringmini backend' }));

async function start() {
  try {
    await testConnection();
    await ensureTables();
    console.log('DB connected and tables ensured');
  } catch (err) {
    console.error('DB error', err);
  }
  app.listen(PORT, () => console.log('Server listening on', PORT));

  // Reconciliation: run the CLI script once on startup and then every hour
  try {
    const shouldRun = process.env.RECONCILE_DISABLED !== '1' && process.env.RECONCILE_DISABLED !== 'true';
    if (shouldRun) {
      const scriptPath = path.join(process.cwd(), 'scripts', 'reconcile_public_cache.js');
      function runReconcile() {
        try {
          console.log('Starting reconcile_public_cache.js', scriptPath);
          const p = spawn(process.execPath, [scriptPath], { stdio: 'inherit' });
          p.on('error', (err) => console.warn('reconcile spawn error', err));
          p.on('close', (code) => console.log('reconcile process exited', code));
        } catch (e) {
          console.warn('reconcile failed to start', e);
        }
      }
      // run now (best-effort)
      runReconcile();
      // schedule hourly (3600_000 ms)
      const intervalMs = Number(process.env.RECONCILE_INTERVAL_MS || String(60 * 60 * 1000));
      setInterval(runReconcile, intervalMs);
    }
  } catch (e) {
    console.warn('reconcile scheduling error', e);
  }
}

start();
