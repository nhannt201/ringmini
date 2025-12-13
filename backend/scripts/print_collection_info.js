const axios = require('axios');
(async ()=>{
  try{
    const QDRANT = 'http://pi4:6333';
    const client = axios.create({ baseURL: QDRANT });
    const res = await client.get('/collections/image_collections');
    console.log(JSON.stringify(res.data, null, 2));
  }catch(e){ console.error(e.response?.data || e.message); }
})();