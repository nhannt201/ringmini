const axios = require('axios');
(async ()=>{
  try{
    const QDRANT = 'http://pi4:6333';
    const client = axios.create({ baseURL: QDRANT });
    const vector = Array(768).fill(0);
    const variants = [
      { vector, limit: 3 },
      { vector, limit: 3, vector_name: 'vector_text' },
      { vector, limit: 3, vector_name: 'vector_text', with_vectors: false },
    ];
    for(const body of variants){
      try{
        const res = await client.post('/collections/image_collections/points/search', body);
        console.log('ok', JSON.stringify(body), res.status, res.data);
      }catch(e){
        console.error('err', JSON.stringify(body), e.response?.status, e.response?.data);
      }
    }
  }catch(e){ console.error(e); }
})();