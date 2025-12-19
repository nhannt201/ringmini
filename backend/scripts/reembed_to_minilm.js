#!/usr/bin/env node
// reembed_to_minilm.js
// Usage: node reembed_to_minilm.js
// This script will (destructively) delete and recreate Qdrant collections for each collection type
// and re-embed contents using the semantic service (MiniLM L6 v2). Use with caution.

const axios = require('axios');
const mysql = require('mysql2/promise');
const dotenv = require('dotenv');

dotenv.config({ path: require('path').resolve(__dirname, '..', '.env') });

const DB_HOST = process.env.DB_HOST || 'pi4:3306';
const DB_USER = process.env.DB_USER || 'ringmini';
const DB_PASSWORD = process.env.DB_PASSWORD || 'ringmini@123';
const DB_NAME = process.env.DB_NAME || 'ringmini';
const SEMANTIC_HOST = process.env.SEMANTIC_HOST || 'http://localhost:8082';
const QDRANT_HOST = process.env.QDRANT_HOST || 'http://pi4:6333';

const BATCH = 64; // embed batch size
const UPSERT_BATCH = 64; // qdrant upsert batch size
const VECTOR_SIZE = 384; // MiniLM L6 v2 dimension

async function main(){
  console.log('Starting re-embed script');
  const db = await mysql.createPool({
    host: DB_HOST.split(':')[0],
    port: Number((DB_HOST.split(':')[1]) || 3306),
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    connectionLimit: 10,
  });

  const semantic = axios.create({ baseURL: SEMANTIC_HOST, timeout: 120000 });
  const qdrant = axios.create({ baseURL: QDRANT_HOST, timeout: 120000 });

  try {
    // map collection_id -> collection type
    const [cols] = await db.query('SELECT id, type FROM collections');
    const idToType = {};
    for (const c of cols) idToType[c.id] = c.type || String(c.id);
    const types = Array.from(new Set(Object.values(idToType)));
    console.log('Found collection types:', types);

    // Delete and recreate each Qdrant collection with 3 named vectors
    for (const t of types) {
      try {
        console.log('Deleting collection', t);
        await qdrant.delete(`/collections/${encodeURIComponent(t)}`).catch(()=>{});
      } catch (e){ console.warn('delete collection failed', t, e.message || e); }
      try {
        const payload = { vectors: {
          vector_question: { size: VECTOR_SIZE, distance: 'Cosine' },
          vector_content: { size: VECTOR_SIZE, distance: 'Cosine' },
          vector_title: { size: VECTOR_SIZE, distance: 'Cosine' }
        } };
        console.log('Creating collection', t, 'with vectors', Object.keys(payload.vectors));
        await qdrant.put(`/collections/${encodeURIComponent(t)}`, payload);
      } catch (e){ console.error('create collection failed', t, e.response?.data || e.message || e); throw e }
    }

    // iterate contents in batches
    let offset = 0;
    const pageSize = 200;
    while (true) {
      const [rows] = await db.query('SELECT id, collection_id, category_id, title, question, context, content FROM contents ORDER BY id ASC LIMIT ? OFFSET ?', [pageSize, offset]);
      if (!rows || rows.length === 0) break;
      console.log('Processing batch offset', offset, 'count', rows.length);

      // Build texts list: for each row we will emit three texts: title, content, and ctx+question
      const texts = [];
      const map = []; // map index -> {rowIndex, field}
      for (let i=0;i<rows.length;i++){
        const r = rows[i];
        const title = String(r.title || '').slice(0,2000);
        const content = String(r.content || '').slice(0,60000);
        // embed only the raw question text (no context or labels)
        const quesText = String(r.question || '').slice(0,60000);
        texts.push(title); map.push({row:i, field:'title'});
        texts.push(content); map.push({row:i, field:'text'});
        texts.push(quesText); map.push({row:i, field:'question'});
      }

      // call semantic embed in chunks of BATCH
      const embeddings = new Array(texts.length).fill(null);
      for (let start=0; start<texts.length; start+=BATCH){
        const slice = texts.slice(start, start+BATCH);
        let res
        try {
          res = await semantic.post('/embed', { texts: slice });
        } catch (e) {
          console.error('semantic embed failure', e.response?.data || e.message || e); throw e
        }
        const embs = res.data?.embeddings || [];
        for (let j=0;j<embs.length;j++) embeddings[start + j] = embs[j];
        // small pause to be polite
        await new Promise(r=>setTimeout(r, 50));
      }

      // Build Qdrant points grouped by collection type
      const pointsByCollection = {};
      for (let i=0;i<rows.length;i++){
        const r = rows[i];
        const qName = idToType[r.collection_id] || String(r.collection_id);
        const idxBase = i*3;
        const vTitle = embeddings[idxBase];
        const vText = embeddings[idxBase+1];
        const vQues = embeddings[idxBase+2];
        if (!vTitle || !vText || !vQues) {
          console.warn('Missing embedding for row', r.id);
          continue;
        }
        const payload = { collection_id: r.collection_id, category_id: r.category_id, content_id: r.id, title: r.title };
        const point = { id: r.id, payload, vectors: { vector_title: vTitle, vector_content: vText, vector_question: vQues } };
        pointsByCollection[qName] = pointsByCollection[qName] || [];
        pointsByCollection[qName].push(point);
      }

      // Upsert per collection in batches
      for (const [col, pts] of Object.entries(pointsByCollection)){
        for (let s=0;s<pts.length;s+=UPSERT_BATCH){
          const chunk = pts.slice(s, s+UPSERT_BATCH);
          try {
            const body = { points: chunk };
            await qdrant.put(`/collections/${encodeURIComponent(col)}/points`, body);
            console.log('Upserted', chunk.length, 'points to', col);
          } catch (e) {
            console.error('Failed upsert to', col, e.response?.data || e.message || e);
            throw e;
          }
          await new Promise(r=>setTimeout(r, 50));
        }
      }

      offset += rows.length;
    }

    console.log('Re-embedding completed successfully');
  } finally {
    try { await db.end(); } catch {};
  }
}

main().catch(err => { console.error('Fatal error', err); process.exit(1) });
