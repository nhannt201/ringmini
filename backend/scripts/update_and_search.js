// update_and_search.js
// Usage: node backend/scripts/update_and_search.js
// Updates a content then searches to verify Qdrant updated
const BASE = 'http://localhost:4000/api'
async function req(path, opts={}){ const res = await fetch(BASE+path, opts); const txt = await res.text(); try{return {status:res.status,data:JSON.parse(txt)}}catch(e){return {status:res.status,data:txt}} }
async function post(p,b){ return req(p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}) }
async function put(p,b){ return req(p,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}) }
async function sleep(ms){ return new Promise(r=>setTimeout(r,ms)) }
;(async()=>{
  try{
    const contentId = 39
    console.log('Updating content',contentId)
    const upd = await put(`/contents/${contentId}`, { collection_id:9, category_id:10, title:'Google Search - Tìm kiếm (đã cập nhật)', content:'Nội dung đã được chỉnh sửa để kiểm tra cập nhật vector.', keywords:['tìm kiếm','google'] })
    console.log('update',upd)
    await sleep(1500)
    console.log('Search for "tìm kiếm"')
    const s = await post('/search',{ collectionType:'google_collections', query:'tìm kiếm', limit:5, scoreThreshold:0.05 })
    console.log('search',JSON.stringify(s, null, 2))
  }catch(e){ console.error(e) }
})();
