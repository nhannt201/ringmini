const axios = require('axios');
(async ()=>{
  try{
    const QDRANT = 'http://pi4:6333';
    const client = axios.create({ baseURL: QDRANT });
    const vector = Array(768).fill(0);
    const body = { vector, limit: 3, vector_name: 'vector_text' };
    const res = await client.post('/collections/image_collections/points/search', body);
    console.log('ok', res.status, JSON.stringify(res.data, null, 2));
  }catch(e){
    if(e?.response) console.error('err', e.response.status, e.response.data);
    else console.error(e.message);
  }
})();