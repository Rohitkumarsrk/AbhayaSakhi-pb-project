// Zero-dependency server: serves the app + a tiny live-location API.
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000, TTL = 6 * 3600e3, MAX = 5000;
const sessions = new Map(); // id -> {lat,lng,acc,trail,t}
setInterval(() => { for (const [k, v] of sessions) if (Date.now() - v.t > TTL) sessions.delete(k); }, 60e3).unref();

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff', 'Permissions-Policy': 'geolocation=(self)' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const num = (v, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? v : null);

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/api\/sessions\/([a-z0-9]{6,20})$/);
  if (m) {
    const id = m[1];
    if (req.method === 'GET') { const v = sessions.get(id); return v ? send(res, 200, v) : send(res, 404, { error: 'ended' }); }
    if (req.method === 'DELETE') { sessions.delete(id); return send(res, 200, { ok: true }); }
    if (req.method === 'PUT') {
      let body = ''; req.on('data', c => { body += c; if (body.length > 8192) req.destroy(); });
      return req.on('end', () => {
        try {
          const d = JSON.parse(body), lat = num(d.lat, -90, 90), lng = num(d.lng, -180, 180);
          if (lat === null || lng === null) return send(res, 400, { error: 'bad coords' });
          if (!sessions.has(id) && sessions.size >= MAX) return send(res, 503, { error: 'busy' });
          const trail = (Array.isArray(d.trail) ? d.trail : []).slice(-40).map(String).filter(s => /^-?[\d.]+,-?[\d.]+$/.test(s));
          sessions.set(id, { lat, lng, acc: num(d.acc, 0, 1e5) ?? 0, trail, t: Date.now(), live: true });
          send(res, 200, { ok: true });
        } catch { send(res, 400, { error: 'bad json' }); }
      });
    }
    return send(res, 405, { error: 'method' });
  }
  if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
  fs.readFile(path.join(__dirname, 'public', 'index.html'), (e, buf) => e ? send(res, 500, 'error', 'text/plain') : send(res, 200, buf, 'text/html; charset=utf-8'));
}).listen(PORT, () => console.log('Safety app on http://localhost:' + PORT));
