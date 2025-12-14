const http = require('http');
const fetch = globalThis.fetch || require('node-fetch');

function req(opts, body) {
  return new Promise((res, rej) => {
    const r = http.request(opts, (resp) => {
      let d = '';
      resp.on('data', (c) => (d += c));
      resp.on('end', () => res({ status: resp.statusCode, body: d }));
    });
    r.on('error', rej);
    if (body) r.write(body);
    r.end();
  });
}

(async () => {
  try {
    console.log('POST /api/collections');
    const colBody = JSON.stringify({ name: 'Hình ảnh', type: 'image_collections' });
    const c = await req({ hostname: 'localhost', port: 4000, path: '/api/collections', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(colBody) } }, colBody);
    console.log('create collection', c.status, c.body);
    const list = await req({ hostname: 'localhost', port: 4000, path: '/api/collections', method: 'GET' });
    console.log('collections', list.body);
    const cols = JSON.parse(list.body || '[]');
    const created = cols.find((x) => x.name === 'Hình ảnh');
    if (!created) { console.log('no created'); process.exit(0); }
    console.log('created', created);

    console.log('POST /api/categories');
    const catBody = JSON.stringify({ collection_id: created.id, name: 'Cat for Hinh anh 4' });
    const cat = await req({ hostname: 'localhost', port: 4000, path: '/api/categories', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(catBody) } }, catBody);
    console.log('cat', cat.status, cat.body);
    let catId = null;
    if (cat.status === 201) {
      catId = JSON.parse(cat.body).id;
    } else {
      // try fetch existing categories for the collection and find by name
      try {
        const cl = await req({ hostname: 'localhost', port: 4000, path: `/api/categories?collectionId=${created.id}`, method: 'GET' });
        const catList = JSON.parse(cl.body || '[]');
        const found = catList.find((x) => x.name === 'Cat for Hinh anh 4');
        if (found) catId = found.id;
        else if (Array.isArray(catList) && catList.length>0) catId = catList[0].id;
      } catch (e) { /* ignore */ }
    }

    console.log('POST /api/contents');
    const contBody = JSON.stringify({ collection_id: created.id, category_id: catId, title: 'Tiêu đề', content: 'Nội dung test để tạo embedding', keywords: 'test,script' });
    const cont = await req({ hostname: 'localhost', port: 4000, path: '/api/contents', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(contBody) } }, contBody);
    console.log('cont', cont.status, cont.body);

    await new Promise(r => setTimeout(r, 1500));
    try {
      const q = await (await fetch('http://pi4:6333/collections')).text();
      console.log('qcollections', q);
    } catch (e) { console.log('qfetch err', e.message); }

    try {
      const qp = await (await fetch('http://pi4:6333/collections/' + encodeURIComponent('image_collections') + '/points/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vector: [], limit: 10, vector_name: 'vector_text' }) })).text();
      console.log('qpoints', qp);
    } catch (e) { console.log('qpoints err', e.message); }

    const sb = JSON.stringify({ collectionId: created.id, query: 'Nội dung test', limit: 5 });
    const sr = await req({ hostname: 'localhost', port: 4000, path: '/api/search', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(sb) } }, sb);
    console.log('search', sr.status, sr.body);

  } catch (e) {
    console.error('flow err', e);
  }
})();
