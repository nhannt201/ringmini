const axios = require('axios');
const { OLLAMA_HOST, QDRANT_HOST } = { OLLAMA_HOST: 'http://pi4:11434', QDRANT_HOST: 'http://pi4:6333' };
(async ()=>{
  try{
    const client = axios.create({ baseURL: OLLAMA_HOST });
    const res = await client.post('/embed', { model: 'embeddinggemma:latest', input: 'test' }).catch(()=>null);
    let vec = null;
    if(res && res.data){
      if(Array.isArray(res.data) && res.data[0]?.embedding) vec=res.data[0].embedding;
      else if(res.data?.embedding) vec=res.data.embedding;
    }
    const size = Array.isArray(vec)?vec.length:1536;
    console.log('detected embedding size', size);
    const qclient = axios.create({ baseURL: QDRANT_HOST });
    const payload = { vectors: { vector_text: { size, distance: 'Cosine' } } };
    const name = 'image_collections';
    const r = await qclient.put(`/collections/${encodeURIComponent(name)}`, payload).catch(e=>{console.error('qdrant error',e?.response?.data||e.message); return null});
    console.log('qdrant create response', r? r.status : 'failed');
  }catch(e){ console.error(e); }
})();
