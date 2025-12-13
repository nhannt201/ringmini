const axios = require('axios');
const { QDRANT_HOST } = { QDRANT_HOST: 'http://pi4:6333' };
(async ()=>{
  try{
    const name = 'image_collections';
    const q = axios.create({ baseURL: QDRANT_HOST });
    console.log('Deleting collection if exists:', name);
    await q.delete(`/collections/${encodeURIComponent(name)}`).catch(()=>null);
    const payload = { vectors: { vector_text: { size: 768, distance: 'Cosine' } } };
    const r = await q.put(`/collections/${encodeURIComponent(name)}`, payload).catch(e=>{ console.error('create error', e?.response?.data || e?.message); return null });
    console.log('recreate response', r? r.status : 'failed');
  }catch(e){ console.error(e); }
})();