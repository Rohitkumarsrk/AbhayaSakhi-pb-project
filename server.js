// Zero-dependency server: app + live-location API + community heatmap API.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000, TTL = 6 * 3600e3, MAX = 5000;
const DATA = path.join(process.env.DATA_DIR || __dirname, 'reports.json');
const G = 0.0015;                       // cell size in degrees (~165 m)
const W = { 'Poor lighting': 1, 'Harassment': 3, 'Stalking / followed': 3, 'Isolated stretch': 1.5, 'Unsafe transport stop': 2 };
const HALF_LIFE = 72 * 3600e3, KEEP = 30 * 24 * 3600e3, SALT = process.env.SALT || 'sakhi';
const sessions = new Map();
let reports = [], dirty = false; // {i,j,c,t,d}
try { reports = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch {}
setInterval(() => {
  for (const [k, v] of sessions) if (Date.now() - v.t > TTL) sessions.delete(k);
  const n = reports.length; reports = reports.filter(r => Date.now() - r.t < KEEP); if (reports.length !== n) dirty = true;
  if (dirty) { try { fs.writeFileSync(DATA, JSON.stringify(reports)); dirty = false; } catch {} }
}, 30e3).unref();

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff', 'Permissions-Policy': 'geolocation=(self)' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const num = (v, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? v : null);
const readJSON = (req, res, cb) => { let b = ''; req.on('data', c => { b += c; if (b.length > 8192) req.destroy(); });
  req.on('end', () => { try { cb(JSON.parse(b)); } catch { send(res, 400, { error: 'bad json' }); } }); };
const ipHits = new Map();
const limited = ip => { const now = Date.now(), a = (ipHits.get(ip) || []).filter(t => now - t < 3600e3); a.push(now); ipHits.set(ip, a); return a.length > 30; };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  // ---- community reports
  if (url.pathname === '/api/reports' && req.method === 'POST') {
    return readJSON(req, res, d => {
      const lat = num(d.lat, -90, 90), lng = num(d.lng, -180, 180);
      if (lat === null || lng === null || !(d.cat in W) || !/^[a-z0-9-]{8,40}$/.test(d.dev || '')) return send(res, 400, { error: 'invalid' });
      if (limited(ip)) return send(res, 429, { error: 'too many reports, try later' });
      const i = Math.floor(lat / G), j = Math.floor(lng / G), dev = crypto.createHash('sha256').update(SALT + d.dev).digest('hex').slice(0, 16), now = Date.now();
      if (reports.some(r => r.d === dev && r.i === i && r.j === j && now - r.t < 600e3)) return send(res, 429, { error: 'already reported here recently' });
      reports.push({ i, j, c: d.cat, t: now, d: dev }); if (reports.length > 20000) reports.shift(); dirty = true;
      send(res, 200, { ok: true });
    });
  }
  if (url.pathname === '/api/heatmap' && req.method === 'GET') {
    const s = +url.searchParams.get('s'), w = +url.searchParams.get('w'), n = +url.searchParams.get('n'), e = +url.searchParams.get('e');
    if (![s, w, n, e].every(Number.isFinite) || n - s > 2 || e - w > 2 || n < s || e < w) return send(res, 400, { error: 'bad bounds' });
    const i0 = Math.floor(s / G), i1 = Math.floor(n / G), j0 = Math.floor(w / G), j1 = Math.floor(e / G), cells = new Map(), now = Date.now();
    for (const r of reports) {
      if (r.i < i0 || r.i > i1 || r.j < j0 || r.j > j1) continue;
      const k = r.i + ',' + r.j, c = cells.get(k) || { i: r.i, j: r.j, devs: new Map(), cats: {}, last: 0 };
      const wt = W[r.c] * Math.pow(0.5, (now - r.t) / HALF_LIFE);
      c.devs.set(r.d, Math.max(c.devs.get(r.d) || 0, wt)); // one device counts once per cell (anti-spam)
      c.cats[r.c] = (c.cats[r.c] || 0) + 1; c.last = Math.max(c.last, r.t); cells.set(k, c);
    }
    const out = [...cells.values()].slice(0, 500).map(c => ({ i: c.i, j: c.j, n: c.devs.size, verified: c.devs.size >= 2,
      score: +[...c.devs.values()].reduce((a, b) => a + b, 0).toFixed(2), cats: c.cats, last: c.last }));
    return send(res, 200, out);
  }

  // ---- live location sessions
  const m = url.pathname.match(/^\/api\/sessions\/([a-z0-9]{6,20})$/);
  if (m) {
    const id = m[1];
    if (req.method === 'GET') { const v = sessions.get(id); return v ? send(res, 200, v) : send(res, 404, { error: 'ended' }); }
    if (req.method === 'DELETE') { sessions.delete(id); return send(res, 200, { ok: true }); }
    if (req.method === 'PUT') return readJSON(req, res, d => {
      const lat = num(d.lat, -90, 90), lng = num(d.lng, -180, 180);
      if (lat === null || lng === null) return send(res, 400, { error: 'bad coords' });
      if (!sessions.has(id) && sessions.size >= MAX) return send(res, 503, { error: 'busy' });
      const trail = (Array.isArray(d.trail) ? d.trail : []).slice(-40).map(String).filter(s => /^-?[\d.]+,-?[\d.]+$/.test(s));
      sessions.set(id, { lat, lng, acc: num(d.acc, 0, 1e5) ?? 0, trail, t: Date.now(), live: true });
      send(res, 200, { ok: true });
    });
    return send(res, 405, { error: 'method' });
  }
  if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
  const pubDir = path.join(__dirname, 'public');
  if (url.pathname === '/AbhayaSakhiLogo.png' || url.pathname === '/AbhayaLogo.png') {
    const requested = url.pathname === '/AbhayaLogo.png' ? 'AbhayaLogo.png' : 'AbhayaSakhiLogo.png';
    return fs.readFile(path.join(pubDir, requested), (er, buf) => {
      if (!er) return send(res, 200, buf, 'image/png');
      fs.readFile(path.join(pubDir, 'AbhayaLogo.png'), (er2, buf2) => er2 ? send(res, 404, 'not found', 'text/plain') : send(res, 200, buf2, 'image/png'));
    });
  }
  const MIME = { '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
  const rel = url.pathname.replace(/^\/+/, '');
  const ext = path.extname(rel).toLowerCase();
  if (rel && ext in MIME) {
    const filePath = path.resolve(pubDir, rel);
    if (filePath.startsWith(pubDir + path.sep)) {
      return fs.readFile(filePath, (er, buf) => er ? send(res, 404, 'not found', 'text/plain') : send(res, 200, buf, MIME[ext]));
    }
  }
  fs.readFile(path.join(pubDir, 'index.html'), (er, buf) => er ? send(res, 500, 'error', 'text/plain') : send(res, 200, buf, 'text/html; charset=utf-8'));
}).listen(PORT, () => console.log('Safety app on http://localhost:' + PORT));
