// test_qdrant_flow.js
// Usage: node backend/scripts/test_qdrant_flow.js
// Creates a collection, category, many contents, then performs a vector search.

const BASE = 'http://localhost:4000/api';

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch(e) { data = text; }
  return { status: res.status, data };
}

async function get(path) {
  const res = await fetch(`${BASE}${path}`);
  const text = await res.text();
  try { return JSON.parse(text); } catch(e) { return text; }
}

function sleep(ms){ return new Promise(r=>setTimeout(r,ms)); }

(async ()=>{
  try {
    console.log('1) Create collection');
    const name = 'Test Collection';
    const type = 'test_collections';
    const cRes = await post('/collections', { name, type });
    let collectionId = null;
    if (cRes.status === 201) {
      console.log('Created collection', cRes.data);
      collectionId = cRes.data.id;
    } else if (cRes.status === 409) {
      console.log('Collection exists, fetching list');
      const cols = await get('/collections');
      const found = Array.isArray(cols) && cols.find(c=>c.type===type) || cols?.find?.(c=>c.name===name);
      if (found) collectionId = found.id;
      console.log('Using collection', found || cols[0]);
    } else {
      console.log('collections POST unexpected', cRes.status, cRes.data);
      const cols = await get('/collections');
      console.log('collections:', cols);
      const found = Array.isArray(cols) && cols.find(c=>c.type===type) || cols?.[0];
      collectionId = found?.id;
    }
    if (!collectionId) throw new Error('No collection id available');

    console.log('2) Create category');
    const catName = 'Test Category';
    const catRes = await post('/categories', { collection_id: collectionId, name: catName });
    let categoryId = null;
    if (catRes.status === 201) {
      categoryId = catRes.data.id;
      console.log('Created category', categoryId);
    } else if (catRes.status === 409) {
      console.log('Category exists, fetching categories');
      const cats = await get(`/categories?collectionId=${collectionId}`);
      const found = Array.isArray(cats) && cats.find(c=>c.name===catName);
      categoryId = found?.id;
      console.log('Using category', found);
    } else {
      console.log('categories POST unexpected', catRes.status, catRes.data);
      const cats = await get(`/categories?collectionId=${collectionId}`);
      categoryId = cats?.[0]?.id;
    }
    if (!categoryId) throw new Error('No category id available');

    console.log('3) Create many contents (will call Ollama embedding + upsert to Qdrant)');
    const items = [
      { title: 'Embedding test one', content: 'This content mentions embedding and vector search.', keywords: ['embedding','test'] },
      { title: 'Embedding test two', content: 'Another embedding example to be found by search.', keywords: ['embedding','example'] },
      { title: 'Irrelevant doc', content: 'This document does not contain the marker keyword.', keywords: ['other'] },
      { title: 'Embedding final', content: 'Final document that includes embedding keyword for search tests.', keywords: ['embedding','final'] },
    ];

    const createdIds = [];
    for (const it of items) {
      const body = { collection_id: collectionId, category_id: categoryId, title: it.title, content: it.content, keywords: it.keywords };
      const res = await post('/contents', body);
      console.log('create content', res.status, res.data);
      if (res.status === 201 && res.data?.id) createdIds.push(res.data.id);
      // wait a bit for embedding/upsert to complete
      await sleep(600);
    }

    console.log('Created content ids:', createdIds);

    console.log('4) Wait briefly for Qdrant ingestion');
    await sleep(2000);

    console.log('5) Run vector search for "embedding"');
    const sRes = await post('/search', { collectionType: type, query: 'embedding', limit: 10 });
    console.log('search status', sRes.status);
    console.log('search result', JSON.stringify(sRes.data, null, 2));

    process.exit(0);
  } catch (e) {
    console.error('Test flow failed', e);
    process.exit(1);
  }
})();
