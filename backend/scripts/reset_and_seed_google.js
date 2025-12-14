// reset_and_seed_google.js
// Usage: node backend/scripts/reset_and_seed_google.js
// This script will:
// 1) Delete existing collections via API (force)
// 2) Create a new collection 'Google' (type 'google_collections')
// 3) Create categories and several Vietnamese content items
// 4) Run test searches and print results

const BASE = 'http://localhost:4000/api';

async function req(path, opts={}){
  const res = await fetch(BASE+path, opts);
  const txt = await res.text();
  let data = null; try{ data = JSON.parse(txt) }catch(e){ data = txt }
  return { status: res.status, data };
}

async function del(path){ return req(path, { method: 'DELETE' }); }
async function get(path){ return req(path, { method: 'GET' }); }
async function post(path, body){ return req(path, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body) }); }

function sleep(ms){ return new Promise(r=>setTimeout(r, ms)); }

(async ()=>{
  try{
    console.log('STEP 1: List existing collections');
    const cols = await get('/collections');
    if (Array.isArray(cols.data) && cols.data.length){
      for (const c of cols.data){
        console.log('Deleting collection', c.id, c.name, c.type);
        const d = await del(`/collections/${c.id}?force=true`);
        console.log('->', d.status, d.data);
      }
    } else console.log('No existing collections found');

    console.log('\nSTEP 2: Create Google collection');
    const coll = await post('/collections', { name: 'Google', type: 'google_collections' });
    if (coll.status !== 201) throw new Error('Failed to create collection: '+JSON.stringify(coll));
    const collectionId = coll.data.id;
    console.log('Created collection id', collectionId);

    console.log('\nSTEP 3: Create categories');
    const categories = [ 'Tìm kiếm', 'Gmail', 'Google Maps', 'Google Cloud', 'YouTube', 'Google Workspace' ];
    const catIds = {};
    for (const name of categories){
      const r = await post('/categories', { collection_id: collectionId, name });
      if (r.status === 201) { catIds[name] = r.data.id; console.log('Created category', name, r.data.id); }
      else if (r.status === 409) {
        // fetch categories
        const cs = await get(`/categories?collectionId=${collectionId}`);
        const found = cs.data.find(x=>x.name===name);
        catIds[name] = found?.id; console.log('Category exists, using', found?.id);
      } else { console.log('Category create unexpected', r); }
    }

    console.log('\nSTEP 4: Create contents (Vietnamese)');
    const items = [
      { category: 'Tìm kiếm', title: 'Google Search - Tìm kiếm web', content: 'Google Search là công cụ tìm kiếm trên web của Google, giúp tìm trang web, hình ảnh, tin tức và nhiều nội dung khác.', keywords: ['tìm kiếm','google','web'] },
      { category: 'Gmail', title: 'Gmail - Email miễn phí của Google', content: 'Gmail là dịch vụ email miễn phí của Google với dung lượng lớn, lọc spam hiệu quả và tích hợp với Google Drive.', keywords: ['email','gmail','google'] },
      { category: 'Google Maps', title: 'Google Maps - Bản đồ và dẫn đường', content: 'Google Maps cung cấp bản đồ, chỉ đường, thông tin giao thông thời gian thực và khám phá địa điểm.', keywords: ['maps','bản đồ','dẫn đường'] },
      { category: 'Google Cloud', title: 'Google Cloud Platform', content: 'Google Cloud là nền tảng đám mây cung cấp các dịch vụ máy chủ, lưu trữ, AI và dữ liệu cho doanh nghiệp.', keywords: ['cloud','gcp','đám mây'] },
      { category: 'YouTube', title: 'YouTube - Nền tảng video', content: 'YouTube là nền tảng chia sẻ video lớn nhất, thuộc sở hữu của Google, cho phép upload, xem và kiếm tiền từ video.', keywords: ['youtube','video','google'] },
      { category: 'Google Workspace', title: 'Google Workspace - Công cụ năng suất', content: 'Google Workspace (trước là G Suite) bao gồm Docs, Sheets, Slides, Calendar và Meet cho doanh nghiệp.', keywords: ['workspace','docs','sheets'] },
      { category: 'Gmail', title: 'Bảo mật Gmail và xác thực 2 bước', content: 'Gmail hỗ trợ xác thực hai lớp, mã OTP và bảo vệ tài khoản khỏi tấn công lừa đảo.', keywords: ['bảo mật','2fa','gmail'] },
      { category: 'Google Cloud', title: 'BigQuery - phân tích dữ liệu', content: 'BigQuery là dịch vụ kho dữ liệu phân tích quy mô lớn của Google Cloud, tối ưu cho truy vấn nhanh.', keywords: ['bigquery','dữ liệu','analytics'] },
    ];

    for (const it of items){
      const payload = { collection_id: collectionId, category_id: catIds[it.category], title: it.title, content: it.content, keywords: it.keywords };
      const r = await post('/contents', payload);
      console.log('Create content', it.title, '->', r.status, r.data);
      await sleep(700); // allow embedding/upsert
    }

    console.log('\nSTEP 5: Wait for ingestion');
    await sleep(3000);

    console.log('\nSTEP 6: Run test searches (Vietnamese)');
    const queries = [
      { q: 'dịch vụ email của Google', expect: 'Gmail' },
      { q: 'tìm kiếm trang web', expect: 'Tìm kiếm' },
      { q: 'dịch vụ đám mây của Google', expect: 'Google Cloud' },
      { q: 'nền tảng video', expect: 'YouTube' },
    ];

    for (const t of queries){
      console.log('\nSearch:', t.q);
      const s = await post('/search', { collectionType: 'google_collections', query: t.q, limit: 5, scoreThreshold: 0.2 });
      console.log('status', s.status);
      console.log(JSON.stringify(s.data, null, 2));
    }

    console.log('\nDone.');
    process.exit(0);
  }catch(e){
    console.error('Script failed', e);
    process.exit(1);
  }
})();
