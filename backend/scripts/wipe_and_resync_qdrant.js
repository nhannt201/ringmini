require('dotenv').config();
const http = require('http');
const axios = require('axios');
const mysql = require('mysql2/promise');

const QDRANT = process.env.QDRANT_HOST || 'http://pi4:6333';
const OLLAMA = process.env.OLLAMA_HOST || 'http://pi4:11434';
const DB_HOST = process.env.DB_HOST || 'pi4:3306';
const DB_USER = process.env.DB_USER || 'ringmini';
const DB_PASSWORD = process.env.DB_PASSWORD || 'ringmini@123';
const DB_NAME = process.env.DB_NAME || 'ringmini';

async function embedText(text) {
  const body = { model: 'embeddinggemma:latest', input: text };
  const tries = ['/embed', '/api/embed', '/api/embeddings', '/embeddings'];
  for (const p of tries) {
    try {
      const res = await axios.post(OLLAMA + p, body, { timeout: 120000 });
      if (res && res.data) {
        if (Array.isArray(res.data) && res.data[0]?.embedding) return res.data[0].embedding;
        if (res.data?.embedding) return res.data.embedding;
        if (res.data?.embeddings) return res.data.embeddings[0];
        return res.data;
      }
    } catch (e) {
      // try next
    }
  }
  throw new Error('Ollama embedding failed');
}

async function deleteCollection(name) {
  try {
    const res = await axios.delete(`${QDRANT}/collections/${encodeURIComponent(name)}`);
    console.log('Deleted collection', name, res.status);
  } catch (e) {
    if (e.response && e.response.status === 404) {
      console.log('Collection not found (ok):', name);
    } else {
      console.warn('Failed deleting collection', name, e.message);
    }
  }
}

async function createCollection(name, vectorSize = 768, vectorName = 'vector_text') {
  const payload = { vectors: { [vectorName]: { size: vectorSize, distance: 'Cosine' } } };
  try {
    const res = await axios.put(`${QDRANT}/collections/${encodeURIComponent(name)}`, payload);
    console.log('Created collection', name, res.status);
  } catch (e) {
    if (e.response && e.response.status === 409) console.log('Collection exists:', name);
    else console.warn('Create collection failed', name, e.message);
  }
}

async function upsertBatch(collection, points) {
  try {
    const body = { points };
    const res = await axios.put(`${QDRANT}/collections/${encodeURIComponent(collection)}/points`, body, { timeout: 120000 });
    console.log(`Upserted ${points.length} points into ${collection} -> status ${res.status}`);
  } catch (e) {
    console.error('Upsert batch failed', e?.response?.data || e.message || e);
  }
}

(async ()=>{
  const [dbHost, dbPort] = (DB_HOST || 'pi4:3306').split(':');
  const conn = await mysql.createConnection({ host: dbHost, port: dbPort || 3306, user: DB_USER, password: DB_PASSWORD, database: DB_NAME });
  try {
    // get collections
    const [collections] = await conn.query('SELECT id, type FROM collections');
    console.log('Found collections:', collections.length);
    for (const col of collections) {
      const qName = col.type || String(col.id);
      console.log('\n=== Resync collection', qName, '===');
      // delete collection
      await deleteCollection(qName);
      // determine vector size using Ollama
      let vectorSize = 768;
      try { const vec = await embedText('test'); if (Array.isArray(vec)) vectorSize = vec.length; } catch (e) { console.warn('embed test failed, using default size 768') }
      await createCollection(qName, vectorSize, 'vector_text');

      // fetch contents for this collection
      const [contents] = await conn.query('SELECT id, collection_id, category_id, title, content, keywords FROM contents WHERE collection_id = ?', [col.id]);
      console.log('Contents to upsert:', contents.length);
      const batchSize = 25;
      for (let i = 0; i < contents.length; i += batchSize) {
        const batch = contents.slice(i, i + batchSize);
        const points = [];
        for (const c of batch) {
          const textForEmbed = String(c.content || '').slice(0, 60000);
          let vector = null;
          try { vector = await embedText(textForEmbed) } catch (e) { console.warn('embed failed for id', c.id, e.message); vector = new Array(vectorSize).fill(0) }
          const payload = { collection_id: c.collection_id, category_id: c.category_id, content_id: c.id, title: c.title || '', keywords: c.keywords || '' };
          points.push({ id: c.id, payload, vectors: { vector_text: vector } });
        }
        await upsertBatch(qName, points);
      }
    }
    console.log('\nResync complete');
  } catch (e) {
    console.error('Resync failed', e && (e.stack || e.message || e));
  } finally {
    conn.end();
  }
})();
