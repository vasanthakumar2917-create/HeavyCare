const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'heavycare.json');
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel === '/' || rel === '') rel = '/index.html';

  const filePath = path.normalize(path.join(ROOT, rel));

  // Block anything outside the project, and the data and server files
  const blocked =
    !filePath.startsWith(ROOT + path.sep) ||
    filePath.startsWith(DATA_DIR + path.sep) ||
    filePath === path.join(ROOT, 'server.js');

  if (blocked || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlPath = req.url.split('?')[0];

  try {
    if (urlPath === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
    }

    if (urlPath === '/api/state' && req.method === 'GET') {
      if (!fs.existsSync(DATA_FILE)) return sendJson(res, 200, null);
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      return sendJson(res, 200, JSON.parse(raw));
    }

    if (urlPath === '/api/state' && req.method === 'PUT') {
      const body = await readBody(req);
      let data;
      try {
        data = JSON.parse(body);
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON' });
      }
      if (!data || typeof data !== 'object' || !data.settings || !data.vehicles) {
        return sendJson(res, 400, { ok: false, error: 'Data must contain settings and vehicles' });
      }
      fs.mkdirSync(DATA_DIR, { recursive: true });
      // Write to a temp file first, then rename, so a crash can't corrupt the data
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmp, DATA_FILE);
      return sendJson(res, 200, { ok: true });
    }

    if (urlPath.startsWith('/api/')) {
      return sendJson(res, 404, { ok: false, error: 'Not found' });
    }

    if (req.method === 'GET') return serveStatic(req, res, urlPath);

    res.writeHead(405);
    res.end();
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { ok: false, error: 'Server error' });
  }
});

server.listen(PORT, () => {
  console.log('HeavyCare backend running');
  console.log(`  On this PC : http://localhost:${PORT}`);
  console.log(`  On phone   : http://<your-PC-IPv4>:${PORT}  (same Wi-Fi)`);
  console.log(`  Data file  : ${DATA_FILE}`);
});