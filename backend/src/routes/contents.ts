import { Router } from 'express';
import pool from '@/db';
import { embedText } from '@/services/ollama';
import { upsertPoint, deletePoint, getCollectionInfo, chooseVectorName, scrollPoints, deletePointsByPayload } from '@/services/qdrant';

const router = Router();

// GET /api/contents?collectionId=1&categoryId=2&page=1&limit=20
router.get('/', async (req, res) => {
  const collectionId = req.query.collectionId as string | undefined;
  const categoryId = req.query.categoryId as string | undefined;
  const q = req.query.q as string | undefined;
  const field = (req.query.field as string | undefined) || 'all';
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(20, Number(req.query.limit) || 20);
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: any[] = [];
  if (collectionId) { where.push('collection_id = ?'); params.push(collectionId); }
  if (categoryId) { where.push('category_id = ?'); params.push(categoryId); }
  if (q) {
    if (field === 'title') {
      where.push('title LIKE ?'); params.push(`%${q}%`);
    } else if (field === 'question') {
      where.push('question LIKE ?'); params.push(`%${q}%`);
    } else if (field === 'context') {
      where.push('context LIKE ?'); params.push(`%${q}%`);
    } else {
      // default: search title, content, question and context
      where.push('(title LIKE ? OR content LIKE ? OR question LIKE ? OR context LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
  }
  const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
  const sql = `SELECT * FROM contents ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  params.push(limit, offset);
  const [rows] = await pool.query(sql, params);
  res.json(rows);
});

function sanitizeInput(s: any){
  try{
    return String(s || '')
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/[\u0000-\u001F\u007F]+/g, '')
      .replace(/[<>]/g, '')
      .trim();
  }catch{ return '' }
}

// POST create content
router.post('/', async (req, res) => {
  let { collection_id, category_id, title, content, question, context } = req.body;
  // sanitize inputs
  title = sanitizeInput(title);
  content = sanitizeInput(content);
  question = sanitizeInput(question);
  context = sanitizeInput(context);
  // require collection, category, title, question and answer(content)
  if (!collection_id || !category_id || !title || !question || !content) return res.status(400).json({ error: 'collection_id, category_id, title, question and content required' });
  if (String(title).length > 120) return res.status(400).json({ error: 'title too long' });
  if (question && String(question).length > 120) return res.status(400).json({ error: 'question too long' });
  if (context && String(context).length > 2000) return res.status(400).json({ error: 'context too long' });
  if (content && String(content).length > 4000) return res.status(400).json({ error: 'content too long' });

  // validate category belongs to collection
  const [catRows] = await pool.query('SELECT id, collection_id FROM categories WHERE id = ?', [category_id]);
  // @ts-ignore
  if (!(catRows as any[]).length) return res.status(400).json({ error: 'category not found' });
  // @ts-ignore
  if ((catRows as any[])[0].collection_id !== Number(collection_id)) return res.status(400).json({ error: 'category does not belong to collection' });

  const conn = await pool.getConnection();
  try {
    const [r] = await conn.query('INSERT INTO contents (collection_id, category_id, title, question, context, content) VALUES (?, ?, ?, ?, ?, ?)', [collection_id, category_id || null, title, question || null, context || null, content || null])
    // @ts-ignore
    const insertId = (r as any).insertId;

    // create embeddings (title, answer/content, context+question) and upsert into qdrant
    try {
      // embed only the raw question text (no prefixed labels or context)
      const questionText = String(question || '').slice(0, 60000);

      // compute embeddings in parallel
      const [titleVec, answerVec, questionVec] = await Promise.all([
        embedText(String(title || '').slice(0, 2000)),
        embedText(String(content || '').slice(0, 60000)),
        embedText(questionText),
      ]);

      // find collection type to know qdrant collection name
      const [cols] = await conn.query('SELECT type FROM collections WHERE id = ?', [collection_id]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      const qName = colRec?.type || String(collection_id);
      // payload
      const payload = { collection_id, category_id, content_id: insertId, title };
      // upsert named vectors: vector_title, vector_answer, vector_question
      const vectors: any = {};
      if (Array.isArray(titleVec) && titleVec.length) vectors.vector_title = titleVec;
      if (Array.isArray(answerVec) && answerVec.length) vectors.vector_content = answerVec;
      if (Array.isArray(questionVec) && questionVec.length) vectors.vector_question = questionVec;
      try {
        await upsertPoint(qName, { id: insertId, vectors, payload });
      } catch (upErr) {
        console.warn('first upsert attempt failed, retrying', upErr);
        try { await new Promise(r => setTimeout(r, 500)); await upsertPoint(qName, { id: insertId, vectors, payload }); } catch (upErr2) { console.warn('upsert retry failed', upErr2); }
      }
    } catch (e) {
      console.warn('embedding/upsert failed', e);
    }

    res.status(201).json({ id: insertId });
  } finally {
    conn.release();
  }
});

// PUT update
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  let { collection_id, category_id, title, content, question, context } = req.body;
  // sanitize
  title = sanitizeInput(title);
  content = sanitizeInput(content);
  question = sanitizeInput(question);
  context = sanitizeInput(context);
  // require title/content to be present on update
  if (!title || !content) return res.status(400).json({ error: 'title and content required' });
  if (title && String(title).length > 120) return res.status(400).json({ error: 'title too long' });
  if (question && String(question).length > 120) return res.status(400).json({ error: 'question too long' });
  if (context && String(context).length > 2000) return res.status(400).json({ error: 'context too long' });
  if (content && String(content).length > 4000) return res.status(400).json({ error: 'content too long' });
  const conn = await pool.getConnection();
  try {
    // fetch existing record to detect collection moves
    const [existingRows] = await conn.query('SELECT id, collection_id FROM contents WHERE id = ?', [id]);
    // @ts-ignore
    if (!(existingRows as any[]).length) return res.status(404).json({ error: 'not found' });
    // @ts-ignore
    const existing = (existingRows as any[])[0];
    await conn.query('UPDATE contents SET collection_id = ?, category_id = ?, title = ?, question = ?, context = ?, content = ? WHERE id = ?', [collection_id, category_id || null, title, question || null, context || null, content || null, id]);

    try {
      // validate category exists and belongs to collection
      const [catRows2] = await conn.query('SELECT id, collection_id FROM categories WHERE id = ?', [category_id]);
      // @ts-ignore
      if (!(catRows2 as any[]).length) return res.status(400).json({ error: 'category not found' });
      // @ts-ignore
      if ((catRows2 as any[])[0].collection_id !== Number(collection_id)) return res.status(400).json({ error: 'category does not belong to collection' });

      // compute embeddings for title, content (answer) and context+question
      // embed only the raw question text (no prefixed labels or context)
      const questionText = String(question || '').slice(0, 60000);
      const [titleVec, answerVec, questionVec] = await Promise.all([
        embedText(String(title || '').slice(0, 2000)),
        embedText(String(content || '').slice(0, 60000)),
        embedText(questionText),
      ]);
      const [cols] = await conn.query('SELECT type FROM collections WHERE id = ?', [collection_id]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      const qName = colRec?.type || String(collection_id);
      try { console.log('upsert updating point', { qName, id: Number(id), titleLen: Array.isArray(titleVec) ? titleVec.length : null }) } catch(e){}
      const vectors: any = {};
      if (Array.isArray(titleVec) && titleVec.length) vectors.vector_title = titleVec;
      if (Array.isArray(answerVec) && answerVec.length) vectors.vector_content = answerVec;
      if (Array.isArray(questionVec) && questionVec.length) vectors.vector_question = questionVec;
      await upsertPoint(qName, { id: Number(id), vectors, payload: { collection_id, category_id, content_id: Number(id), title } });
      // if collection changed, remove old point from previous collection
      if (existing.collection_id && Number(existing.collection_id) !== Number(collection_id)) {
        try {
          const [oldCols] = await conn.query('SELECT type FROM collections WHERE id = ?', [existing.collection_id]);
          // @ts-ignore
          const oldRec = (oldCols as any[])[0];
          const oldQ = oldRec?.type || String(existing.collection_id);
          await deletePoint(oldQ, Number(id));
        } catch (err) {
          console.warn('failed to delete old qdrant point after move', err);
        }
      }
    } catch (e) {
      console.warn('embedding/upsert failed', e);
    }

    res.json({ ok: true });
  } finally {
    conn.release();
  }
});

// DELETE
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  const conn = await pool.getConnection();
  try {
    // find content to know collection
    const [rows] = await conn.query('SELECT id, collection_id FROM contents WHERE id = ?', [id]);
    // @ts-ignore
    if (!(rows as any[]).length) return res.status(404).json({ error: 'not found' });
    // @ts-ignore
    const rec = (rows as any[])[0];
    await conn.query('DELETE FROM contents WHERE id = ?', [id]);
    try {
      // try deleting by point id first (common case)
      const [cols] = await conn.query('SELECT type FROM collections WHERE id = ?', [rec.collection_id]);
      // @ts-ignore
      const colRec = (cols as any[])[0];
      const qName = colRec?.type || String(rec.collection_id);
      try {
        await deletePoint(qName, Number(id));
      } catch (err) {
        try { console.warn('qdrant delete by id failed for collection', qName, String(err)); } catch (e) {}
      }

      // Additionally: scan points in the collection(s) and delete any point whose payload.content_id matches the content id
      const tryCollections = new Set<string>()
      if (qName) tryCollections.add(qName)
      tryCollections.add(String(rec.collection_id))
      try {
        const [allCols] = await conn.query('SELECT DISTINCT type FROM collections');
        // @ts-ignore
        for (const c of (allCols as any[])) if (c?.type) tryCollections.add(c.type)
      } catch (e) {
        // ignore
      }

      for (const col of Array.from(tryCollections)) {
        try {
          // prefer server-side delete by payload if supported
          try {
            await deletePointsByPayload(col, 'content_id', Number(id))
          } catch (payloadErr) {
            // fallback: scroll points and delete matching payloads
            try {
              const pts = await scrollPoints(col, 500, false);
              for (const p of pts) {
                const payload = p.payload || p.result?.payload || {};
                const cid = payload?.content_id ?? payload?.contentId ?? payload?.contentID ?? payload?.contentid;
                if (String(cid) === String(id)) {
                  const pid = p.id ?? p.point_id ?? p.point?.id ?? p.point?.point_id ?? null;
                  if (!pid) {
                    try { console.warn('Unable to determine point id for deletion', { collection: col, payload }) } catch (e) {}
                    continue;
                  }
                  try { await deletePoint(col, pid) } catch (delErr) { console.warn('deletePoint failed for payload match', col, pid, delErr) }
                }
              }
            } catch (scanErr) {
              // ignore scan errors per collection
            }
          }
        } catch (errAll) {
          // ignore per-collection errors
        }
      }
    } catch (e) {
      console.warn('qdrant delete initial attempt failed', e);
    }
    res.json({ ok: true });
  } finally {
    conn.release();
  }
});

export default router;
