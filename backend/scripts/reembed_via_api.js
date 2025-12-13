const axios = require('axios');
(async ()=>{
  try{
    const API = 'http://localhost:4000';
    const client = axios.create({ baseURL: API, timeout: 20000 });
    const contentsRes = await client.get('/api/contents');
    const items = contentsRes.data || [];
    console.log('contents', items.length);
    for(const it of items){
      try{
        const body = { collection_id: it.collection_id, category_id: it.category_id, title: it.title, content: it.content };
        await client.put('/api/contents/' + it.id, body);
        console.log('re-embedded', it.id);
      }catch(e){ console.error('failed', it.id, e.response?.data || e.message); }
    }
  }catch(e){ console.error(e.response?.data || e.message); }
})();