// سيرفر خفيف بدون أي اعتماديات لـ Raspberry Pi: يقدّم التطبيق + بروكسي لتجاوز CORS (مع إعادة كتابة m3u8)
// التشغيل:  npm run prepare:web && node server/server.js   (المنفذ 8787)
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 8787;
const ROOT = fs.existsSync(path.join(__dirname, '..', 'www')) ? path.join(__dirname, '..', 'www') : path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': '*' };

function proxy(req, res, target, hops = 0) {
  let u;
  try { u = new URL(target); } catch (_) { res.writeHead(400, CORS); return res.end('bad url'); }
  if (!/^https?:$/.test(u.protocol) || hops > 5) { res.writeHead(400, CORS); return res.end('bad url'); }
  const lib = u.protocol === 'https:' ? https : http;
  const headers = { 'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0', Accept: '*/*' };
  if (req.headers.range) headers.Range = req.headers.range;
  const up = lib.request(u, { method: 'GET', headers, timeout: 30000 }, (r) => {
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
      r.resume();
      return proxy(req, res, new URL(r.headers.location, u).toString(), hops + 1);
    }
    const ct = String(r.headers['content-type'] || '');
    const isPlaylist = /mpegurl/i.test(ct) || /\.m3u8(\?|$)/i.test(u.pathname + u.search);
    if (isPlaylist && r.statusCode === 200) {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        const base = u.toString();
        const wrap = (x) => `/proxy?url=${encodeURIComponent(new URL(x, base).toString())}`;
        const text = Buffer.concat(chunks).toString('utf8').split(/\r?\n/).map((line) => {
          if (!line.trim()) return line;
          if (line.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, p) => `URI="${wrap(p)}"`);
          return wrap(line.trim());
        }).join('\n');
        res.writeHead(200, { ...CORS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
        res.end(text);
      });
      return;
    }
    const h = { ...CORS };
    for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (r.headers[k]) h[k] = r.headers[k];
    res.writeHead(r.statusCode, h);
    r.pipe(res);
    req.on('close', () => up.destroy());
  });
  up.on('timeout', () => up.destroy());
  up.on('error', () => { if (!res.headersSent) res.writeHead(502, CORS); res.end(); });
  up.end();
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/proxy') {
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    return proxy(req, res, u.searchParams.get('url') || '');
  }
  let p = path.normalize(decodeURIComponent(u.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p === '/' || p === '\\') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, '0.0.0.0', () => console.log(`R-34 IPTV يعمل على: http://<IP-الراسبيري>:${PORT}`));
