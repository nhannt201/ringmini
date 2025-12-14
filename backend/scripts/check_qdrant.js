const http = require('http');
const url = 'http://pi4:6333/collections';

const req = http.get(url, (res) => {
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
req.setTimeout(10000, () => { console.error('REQUEST TIMEOUT'); req.abort(); process.exit(3); });
