const http = require('http');
const name = 'ringmini_collections';
const options = {
  hostname: 'pi4',
  port: 6333,
  path: `/collections/${encodeURIComponent(name)}/points/scroll`,
  method: 'POST',
  headers: { 'Content-Type': 'application/json' }
};

const req = http.request(options, (res) => {
  console.error('STATUS', res.statusCode);
  console.error('HEADERS', JSON.stringify(res.headers));
  let data = '';
  res.on('data', chunk => data += chunk.toString());
  res.on('end', () => {
    console.log('-----BODY START-----');
    console.log(data);
    console.log('-----BODY END-----');
    process.exit(0);
  });
});
req.on('error', (err) => { console.error('REQUEST ERROR', err.message); process.exit(2); });
req.write(JSON.stringify({ limit: 20 }));
req.end();
