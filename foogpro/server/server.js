'use strict';
// foogpro o'yin serveri: statik o'yin + saqlash + mahallalar (tashqi paketlarsiz, Node 18+)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 4100;
const HOST = process.env.HOST || '127.0.0.1';
const DATA = process.env.DATA_DIR || '/var/lib/foogpro';
const GAME = process.env.GAME_DIR || path.join(__dirname, '..', 'game');
const MAX_M = 10; // mahallada eng ko'pi bilan 10 kishi
const MNAMES = [['Yangiobod', '#ff7a1a'], ['Qorasuv', '#e8414a'], ['Bozor', '#8a5cf0'], ['Olmazor', '#3a8ee6'], ["Chorbog'", '#ffd23f'], ['Navbahor', '#2fb36b'], ['Bodomzor', '#e274a4'], ['Tepalik', '#5a3a22']];

fs.mkdirSync(path.join(DATA, 'players'), { recursive: true });
const WFILE = path.join(DATA, 'world.json');

function writeAtomic(file, text) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

let W;
try { W = JSON.parse(fs.readFileSync(WFILE, 'utf8')); } catch (e) { W = null; }
if (!W || !Array.isArray(W.mahallas)) {
  W = { mahallas: MNAMES.map(([name, c]) => ({ name, c, owner: null, members: [] })), players: {} };
}
let wTimer = null;
function saveWorld() {
  clearTimeout(wTimer);
  wTimer = setTimeout(() => { try { writeAtomic(WFILE, JSON.stringify(W)); } catch (e) { console.error('world save', e); } }, 300);
}
process.on('SIGTERM', () => { try { writeAtomic(WFILE, JSON.stringify(W)); } catch (e) {} process.exit(0); });

const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').slice(0, n);
function cleanLook(l) {
  l = l && typeof l === 'object' ? l : {};
  const col = v => (/^#[0-9a-fA-F]{6}$/.test(v) ? v : undefined);
  return { name: clean(l.name, 16) || 'Futbolchi', skin: col(l.skin), hair: clean(l.hair, 10), hc: col(l.hc), shirt: col(l.shirt), shorts: col(l.shorts), num: Number(l.num) || 10 };
}
function homeOf(pid) { return W.mahallas.findIndex(m => m.members.includes(pid)); }
function pub(pid) {
  const p = W.players[pid];
  return p ? { pid, name: p.name, look: p.look, r: p.r || 30, bp: p.bp ?? 100 } : null;
}
function pubWorld() {
  return W.mahallas.map(m => ({
    name: m.name, c: m.c, owner: m.owner, ownerName: m.owner && W.players[m.owner] ? W.players[m.owner].name : null,
    members: m.members.map(pub).filter(Boolean),
  }));
}
function auth(b) {
  const p = b && W.players[b.pid];
  if (!p || !b.token || p.tokenHash !== hash(b.token)) return null;
  p.last = Date.now();
  return p;
}

// oddiy himoya: IP bo'yicha daqiqasiga 120 so'rov
const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
function limited(ip) { const n = (hits.get(ip) || 0) + 1; hits.set(ip, n); return n > 120; }

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req, max) {
  return new Promise((ok, bad) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > max) { bad(new Error('too_big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { bad(new Error('bad_json')); } });
    req.on('error', bad);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.apk': 'application/vnd.android.package-archive' };
function serveStatic(req, res, p) {
  let rel = decodeURIComponent(p.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(GAME, rel));
  if (!file.startsWith(path.normalize(GAME + path.sep))) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Topilmadi'); }
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400' });
    fs.createReadStream(file).pipe(res);
  });
}

async function api(req, res, route, q) {
  const M = req.method;
  if (route === 'health') return send(res, 200, { ok: true, players: Object.keys(W.players).length });
  if (route === 'world' && M === 'GET') return send(res, 200, { world: pubWorld() });
  if (route === 'save' && M === 'GET') {
    const p = auth({ pid: q.get('pid'), token: q.get('token') });
    if (!p) return send(res, 401, { error: "Kod noto'g'ri" });
    let data = null; try { data = JSON.parse(fs.readFileSync(path.join(DATA, 'players', p.id + '.json'), 'utf8')); } catch (e) {}
    return send(res, 200, { data, home: homeOf(p.id), world: pubWorld(), invites: p.invites || [] });
  }
  if (M !== 'POST' && M !== 'PUT') return send(res, 405, { error: 'method' });
  const b = await readBody(req, route === 'save' ? 400000 : 20000);

  if (route === 'join') {
    const pid = crypto.randomBytes(5).toString('hex');
    const token = crypto.randomBytes(18).toString('base64url');
    const look = cleanLook(b.look);
    W.players[pid] = { id: pid, name: look.name, look, tokenHash: hash(token), created: Date.now(), last: Date.now(), r: 30, bp: 100, invites: [] };
    const open = W.mahallas.map((m, i) => i).filter(i => W.mahallas[i].members.length < MAX_M);
    if (!open.length) return send(res, 503, { error: "Hamma mahallalar to'la" });
    const home = open[Math.floor(Math.random() * open.length)];
    W.mahallas[home].members.push(pid);
    saveWorld();
    return send(res, 200, { pid, token, home, world: pubWorld() });
  }
  const p = auth(b);
  if (!p) return send(res, 401, { error: "Kod noto'g'ri" });

  if (route === 'save') {
    if (!b.data || typeof b.data !== 'object') return send(res, 400, { error: 'data' });
    writeAtomic(path.join(DATA, 'players', p.id + '.json'), JSON.stringify(b.data));
    if (b.data.look) { p.look = cleanLook(b.data.look); p.name = p.look.name; }
    if (b.data.stats) { const s = b.data.stats; p.r = Math.round(((+s.tezlik || 30) + (+s.zarba || 30) + (+s.pas || 30) + (+s.dribling || 30) + (+s.chidam || 30)) / 5); }
    if (b.data.bp != null) p.bp = Math.max(0, Math.round(+b.data.bp) || 0);
    saveWorld();
    return send(res, 200, { ok: true, home: homeOf(p.id), invites: p.invites || [] });
  }
  if (route === 'me') return send(res, 200, { home: homeOf(p.id), world: pubWorld(), invites: p.invites || [] });
  if (route === 'move') {
    const to = Number(b.to), from = homeOf(p.id);
    if (!W.mahallas[to]) return send(res, 400, { error: 'mahalla' });
    if (to === from) return send(res, 200, { home: to, world: pubWorld() });
    if (W.mahallas[to].members.length >= MAX_M) return send(res, 409, { error: "Bu mahallada joy yo'q (10/10)" });
    if (from >= 0) W.mahallas[from].members = W.mahallas[from].members.filter(x => x !== p.id);
    W.mahallas[to].members.push(p.id);
    p.invites = (p.invites || []).filter(v => v.m !== to);
    saveWorld();
    return send(res, 200, { home: to, world: pubWorld() });
  }
  if (route === 'buy') {
    const m = W.mahallas[Number(b.m)];
    if (!m) return send(res, 400, { error: 'mahalla' });
    if (m.owner && m.owner !== p.id) return send(res, 409, { error: `Bu mahalla ${W.players[m.owner] ? W.players[m.owner].name : "boshqa o'yinchi"}niki` });
    m.owner = p.id; saveWorld();
    return send(res, 200, { world: pubWorld() });
  }
  if (route === 'invite') {
    const t = W.players[b.to], from = homeOf(p.id);
    if (!t || b.to === p.id) return send(res, 400, { error: "O'yinchi topilmadi" });
    if (from < 0 || W.mahallas[from].members.length >= MAX_M) return send(res, 409, { error: "Mahallangizda joy yo'q" });
    if (homeOf(t.id) === from) return send(res, 409, { error: 'U allaqachon mahallangizda' });
    t.invites = (t.invites || []).filter(v => v.m !== from);
    t.invites.push({ from: p.id, fromName: p.name, m: from, mName: W.mahallas[from].name, t: Date.now() });
    t.invites = t.invites.slice(-10); saveWorld();
    return send(res, 200, { ok: true });
  }
  if (route === 'invite-reject') {
    p.invites = (p.invites || []).filter(v => v.m !== Number(b.m)); saveWorld();
    return send(res, 200, { invites: p.invites });
  }
  return send(res, 404, { error: 'route' });
}

http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress || '');
  const u = new URL(req.url, 'http://x');
  let p = u.pathname.replace(/^\/foogpro(?=\/|$)/, '');
  if (p.startsWith('/api/')) {
    if (limited(ip)) return send(res, 429, { error: "Juda ko'p so'rov" });
    try { await api(req, res, p.slice(5).replace(/\/$/, ''), u.searchParams); }
    catch (e) { send(res, e.message === 'too_big' ? 413 : 400, { error: e.message }); }
    return;
  }
  serveStatic(req, res, p);
}).listen(PORT, HOST, () => console.log(`foogpro: http://${HOST}:${PORT} (data: ${DATA})`));
