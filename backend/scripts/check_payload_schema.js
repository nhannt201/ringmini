const http = require('http');
const COLLECTION = process.env.COLLECTION || 'ringmini_collections';
const HOST = process.env.HOST || 'pi4';
const PORT = process.env.PORT || 6333;

function postScroll(offset = null, limit = 100) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ limit, offset });
    const opts = { hostname: HOST, port: PORT, path: `/collections/${encodeURIComponent(COLLECTION)}/points/scroll`, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } };
    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', c => data += c.toString());
      res.on('end', () => {
        try { const j = JSON.parse(data); resolve(j); } catch (e) { reject(e) }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

(async ()=>{
  try {
    console.log('Scanning collection', COLLECTION);
    let offset = null;
    let total = 0;
    let missingTitle = 0;
    let missingKeywords = 0;
    do {
      const res = await postScroll(offset, 200);
      const pts = res?.result?.points || res?.points || [];
      for (const p of pts) {
        total++;
        const payload = p.payload || p.result?.payload || {};
        if (!('title' in payload) || payload.title === undefined || payload.title === null || String(payload.title).trim() === '') missingTitle++;
        if (!('keywords' in payload) || payload.keywords === undefined || payload.keywords === null || String(payload.keywords).trim() === '') missingKeywords++;
      }
      offset = res?.result?.next_page_offset ?? res?.next_page_offset ?? null;
    } while (offset);
    console.log('Total points:', total);
    console.log('Missing title count:', missingTitle);
    console.log('Missing keywords count:', missingKeywords);
  } catch (e) {
    console.error('Failed', e && (e.stack || e.message || e));
    process.exit(2);
  }
})();
