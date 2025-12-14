const axios = require('axios');

// Read host from env or use default
const host = process.env.QDRANT_HOST || 'http://pi4:6333';
console.log('Probing Qdrant host:', host);

async function tryOpenApi() {
  try {
    const r = await axios.get(host + '/openapi.json');
    console.log('/openapi.json fetched, paths include:', Object.keys(r.data.paths || {}).slice(0,20));
  } catch (e) {
    console.warn('openapi.json not available:', e.message);
  }
}

async function getCollectionInfo(collection){
  try{
    const r = await axios.get(`${host}/collections/${encodeURIComponent(collection)}`);
    console.log('Collection info:', JSON.stringify(r.data.result || r.data).slice(0,1000));
  }catch(e){
    if (e.response) console.log('Collection info error:', e.response.status, JSON.stringify(e.response.data).slice(0,400));
    else console.log('Collection info error:', e.message);
  }
}

async function probeSearch(collection, vector) {
  const url = `${host}/collections/${encodeURIComponent(collection)}/points/search`;
  const attempts = [];
  attempts.push({ body: { vector, limit: 5, vector_name: 'vector_text', with_payload: true }, desc: 'vector + vector_name' });
  attempts.push({ body: { vector: { vector_text: vector }, limit: 5, with_payload: true }, desc: 'named vector object' });
  attempts.push({ body: { vector, limit: 5, with_payload: true }, desc: 'vector only' });
    // Additional shapes to try
    attempts.push({ body: { named_vectors: { vector_text: vector }, limit: 5, with_payload: true }, desc: 'named_vectors object' });
    attempts.push({ body: { vectors: { vector_text: vector }, limit: 5, with_payload: true }, desc: 'vectors object' });
    attempts.push({ body: { vector: { named_vectors: { vector_text: vector } }, limit: 5, with_payload: true }, desc: 'vector.named_vectors' });
    attempts.push({ body: { vector: { vectors: { vector_text: vector } }, limit: 5, with_payload: true }, desc: 'vector.vectors' });
    attempts.push({ body: { vector: { name: 'vector_text', values: vector }, limit: 5, with_payload: true }, desc: 'vector.name+values' });
    attempts.push({ body: { vector: { name: 'vector_text', vector: vector }, limit: 5, with_payload: true }, desc: 'vector.name+vector' });
    attempts.push({ body: { vector: { name: 'vector_text', value: vector }, limit: 5, with_payload: true }, desc: 'vector.name+value' });

  for (const a of attempts) {
    try {
      console.log('\nAttempt:', a.desc, JSON.stringify(a.body).slice(0,200));
      const res = await axios.post(url, a.body, { timeout: 20000 });
      console.log('Success:', res.status, JSON.stringify(res.data).slice(0,400));
    } catch (err) {
      if (err.response) {
        console.log('Response error:', err.response.status, JSON.stringify(err.response.data).slice(0,400));
      } else {
        console.log('Error:', err.message);
      }
    }
  }
}

(async ()=>{
  await tryOpenApi();
  // Use a dummy vector matching expected size (768) to avoid size-mismatch errors
  const vecSize = 768;
  const v = new Array(vecSize).fill(0.001);
  const collection = process.argv[2] || 'test_collections';
  await getCollectionInfo(collection);
  await probeSearch(collection, v);
})();
