// Tiny static dev server (no dependencies). Serves the project root; "/" -> dist/dev.html
// POST /__shot?name=x with a data URL body saves shots/x.jpg (debug captures while the browser pane is hidden)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const port = Number(process.env.PORT || 5173);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

// The POST endpoints write files, and the browser pane also opens outside sites: refuse a POST sent by a page from
// another site (browsers mark those with Origin / Sec-Fetch-Site; tools like curl send neither)
const fromThisMachine = (req) => {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const o = req.headers.origin;
  return !o || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(o);
};

const handler = (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && !fromThisMachine(req)) { res.writeHead(403); res.end(); return; }
  if (req.method === 'POST' && url.pathname === '/__shot') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const b64 = body.replace(/^data:image\/\w+;base64,/, '');
      const name = (url.searchParams.get('name') || 'shot').replace(/[^\w-]/g, '');
      fs.mkdirSync(path.join(root, 'shots'), { recursive: true });
      fs.writeFileSync(path.join(root, 'shots', name + '.jpg'), Buffer.from(b64, 'base64'));
      res.writeHead(200); res.end('ok');
    });
    return;
  }
  // POST /__save?path=docs/assets/people/x.glb writes converter output (dev tool, only inside docs/assets/)
  if (req.method === 'POST' && url.pathname === '/__save') {
    const rel = path.normalize(url.searchParams.get('path') || '');
    const file = path.join(root, rel);
    if (!rel.startsWith(path.join('docs', 'assets') + path.sep) || !file.startsWith(path.join(root, 'docs', 'assets'))) { res.writeHead(403); res.end(); return; }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.concat(chunks));
      res.writeHead(200); res.end('ok');
    });
    return;
  }
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/dist/dev.html';
  if (p.startsWith('/assets/')) p = '/docs' + p; // runtime assets (realistic people) live in docs/assets
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
};

// loopback only: other machines on the network have no business here
for (const host of ['127.0.0.1', '::1']) {
  http.createServer(handler).listen(port, host, () => console.log(`dev server: http://localhost:${port} (${host})`))
    .on('error', (e) => console.warn(`dev server ${host}: ${e.message}`));
}
