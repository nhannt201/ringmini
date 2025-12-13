const axios = require('axios');
const http = require('http');

const API_HOST = 'http://localhost:4000';
const OLLAMA = 'http://pi4:11434';
const QDRANT = 'http://pi4:6333';

function apiReq(path, body){
  return axios.post(API_HOST+path, body).then(r=>r.data).catch(e=>{console.error('api err',e.response?.data||e.message); throw e});
}

(async ()=>{
  try{
    const content = { collection_id: 2, category_id: null, title: 'Check Upsert', content: 'Nội dung kiểm tra embedding' };
    const created = await apiReq('/api/contents', content);
    console.log('created content', created);

    // get embedding for same text
    const client = axios.create({ baseURL: OLLAMA, timeout: 20000 });
    const tries = ['/embed','/api/embed','/api/embeddings','/embeddings'];
    let vector = null;
    for(const path of tries){
      try{
        const embedRes = await client.post(path, { model: 'embeddinggemma:latest', input: content.content });
        if(embedRes?.data){
          if(Array.isArray(embedRes.data) && embedRes.data[0]?.embedding) { vector = embedRes.data[0].embedding; break; }
          if(embedRes.data?.embedding) { vector = embedRes.data.embedding; break; }
          if(embedRes.data?.embeddings) { vector = embedRes.data.embeddings[0]; break; }
        }
      }catch(e){ /* try next */ }
    }
    console.log('embed length', vector?vector.length:null);
    if(!vector) return;

    const qclient = axios.create({ baseURL: QDRANT });
    const searchBody = { vector, limit: 10, vector_name: 'vector_text' };
    const sr = await qclient.post('/collections/' + encodeURIComponent('image_collections') + '/points/search', searchBody);
    console.log('qdrant search', sr.data);
  }catch(e){ console.error(e); }
})();
