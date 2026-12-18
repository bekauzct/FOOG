'use strict';
// foogpro o'yin serveri: statik o'yin + saqlash + mahallalar (tashqi paketlarsiz, Node 18+)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const webpush = require('./push');

const PORT = Number(process.env.PORT) || 4100;
const HOST = process.env.HOST || '127.0.0.1';
const DATA = process.env.DATA_DIR || '/var/lib/foogpro';
const GAME = process.env.GAME_DIR || path.join(__dirname, '..', 'game');
const MAX_M = 10; // mahallada eng ko'pi bilan 10 kishi
const MNAMES = [['Yangiobod', '#ff7a1a'], ['Qorasuv', '#e8414a'], ['Bozor', '#8a5cf0'], ['Olmazor', '#3a8ee6'], ["Chorbog'", '#ffd23f'], ['Navbahor', '#2fb36b'], ['Bodomzor', '#e274a4'], ['Tepalik', '#5a3a22']];

// Barcha mahallalar to'lganda shu ro'yxatdan yangi mahalla ochiladi, ro'yxat tugasa "Mahalla N"
const MEXTRA = ['Chilonzor', 'Yunusobod', 'Sergeli', 'Mirobod', 'Uchtepa', 'Yakkasaroy', 'Bektemir', 'Shayxontohur', 'Bunyodkor', 'Beshyog\'och', 'Ko\'kcha', 'Qatortol', 'Chimboy', 'Bog\'ishamol', 'Oqtepa', 'Qo\'yliq'];
const MCOLORS = ['#ff7a1a', '#e8414a', '#8a5cf0', '#3a8ee6', '#ffd23f', '#2fb36b', '#e274a4', '#5a3a22', '#1fb5a8', '#c8f53a'];
const REF_BONUS = 5000; // taklif havolasi orqali kelganda: yangi o'yinchiga ham, taklif qilganga ham
const REF_DAY_CAP = 10; // bir o'yinchi kuniga eng ko'pi bilan 10 ta taklif uchun bonus oladi
const STATS_KEY = process.env.STATS_KEY || ''; // bo'sh bo'lsa /api/stats yopiq, faqat `node stats.js` ishlaydi

fs.mkdirSync(path.join(DATA, 'players'), { recursive: true });

// Telefon push-bildirishnomalari (Web Push). Kalitlar birinchi ishga tushishda DATA/vapid.json ga yoziladi.
const VAPID = webpush.loadVapid(DATA);
const PUSH_CONTACT = process.env.PUSH_CONTACT || 'https://foog.uz/foogpro/';
// Faqat ma'lum push xizmatlariga yuboriladi (boshqa manzilga so'rov yubortirib bo'lmasin)
const PUSH_HOSTS = (process.env.PUSH_HOSTS || 'fcm.googleapis.com,updates.push.services.mozilla.com,push.services.mozilla.com,push.apple.com,notify.windows.com').split(',').map(x => x.trim()).filter(Boolean);
function okEndpoint(e) {
  try {
    const u = new URL(e);
    const local = process.env.PUSH_TEST === '1' && u.protocol === 'http:' && u.hostname === '127.0.0.1';
    return (u.protocol === 'https:' || local) && PUSH_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch (e) { return false; }
}
function cleanSub(x) {
  if (!x || typeof x !== 'object' || typeof x.endpoint !== 'string' || x.endpoint.length > 1000 || !okEndpoint(x.endpoint)) return null;
  const k = x.keys || {};
  if (typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || k.p256dh.length > 200 || k.auth.length > 100) return null;
  return { endpoint: x.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } };
}
// Bir o'yinchining barcha qurilmalariga xabar; o'chgan obunalar olib tashlanadi
function pushTo(pid, title, body, tag) {
  const p = W.players[pid];
  if (!p || !p.push || !p.push.length) return;
  for (const sub of p.push.slice()) {
    webpush.sendPush(VAPID, sub, { title, body, tag, url: PUSH_CONTACT }, PUSH_CONTACT).then(r => {
      if (r === 'gone') { p.push = (p.push || []).filter(x => x.endpoint !== sub.endpoint); saveWorld(); }
    });
  }
}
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
function addMahalla() {
  const used = new Set(W.mahallas.map(m => m.name));
  let name = MEXTRA.find(n => !used.has(n));
  for (let n = W.mahallas.length + 1; !name; n++) if (!used.has('Mahalla ' + n)) name = 'Mahalla ' + n;
  W.mahallas.push({ name, c: MCOLORS[W.mahallas.length % MCOLORS.length], owner: null, members: [] });
  return W.mahallas.length - 1;
}
// Hech bo'lmasa bitta mahallada joy bo'lsin: hammasi to'lsa, yangisi ochiladi
function ensureOpen() {
  if (!W.mahallas.some(m => m.members.length < MAX_M)) addMahalla();
}
ensureOpen();

// ---------- Kunlik statistika (Toshkent vaqti bo'yicha) ----------
const SFILE = path.join(DATA, 'stats.json');
const dayKey = (t = Date.now()) => new Date(t + 5 * 3600e3).toISOString().slice(0, 10);
let S;
try { S = JSON.parse(fs.readFileSync(SFILE, 'utf8')); } catch (e) { S = null; }
if (!S || typeof S.days !== 'object') S = { days: {} };
function today() {
  const k = dayKey();
  if (!S.days[k]) {
    S.days[k] = { new: [], active: [], viaRef: 0, src: {}, vis: [], vsrc: {} };
    const keys = Object.keys(S.days).sort();
    // 14 kundan eskilarida o'yinchilar ro'yxati o'rniga faqat sonlar qoladi
    for (const d of keys.slice(0, -14)) {
      const v = S.days[d];
      if (Array.isArray(v.new)) v.new = v.new.length;
      if (Array.isArray(v.active)) v.active = v.active.length;
      if (Array.isArray(v.vis)) v.vis = v.vis.length;
    }
    for (const d of keys.slice(0, -400)) delete S.days[d];
  }
  return S.days[k];
}
let sTimer = null;
function saveStats() {
  clearTimeout(sTimer);
  sTimer = setTimeout(() => { try { writeAtomic(SFILE, JSON.stringify(S)); } catch (e) { console.error('stats save', e); } }, 1000);
}
function markActive(pid) {
  const d = today();
  if (!d.active.includes(pid)) { d.active.push(pid); saveStats(); }
}
function markNew(pid, src, viaRef) {
  const d = today();
  d.new.push(pid);
  if (!d.active.includes(pid)) d.active.push(pid);
  if (viaRef) d.viaRef++;
  if (src) d.src[src] = (d.src[src] || 0) + 1;
  saveStats();
}
// Tashrif: o'yinni ochgan qurilma (ro'yxatdan o'tmagan bo'lsa ham), kuniga bir marta sanaladi.
// Qurilma o'yinda tasodifiy belgi yaratadi; serverda faqat uning qisqa xeshi turadi.
function markVisit(vid, src) {
  const d = today();
  if (!Array.isArray(d.vis)) d.vis = [];
  if (!d.vsrc) d.vsrc = {};
  const h = hash('v:' + vid).slice(0, 12);
  if (d.vis.includes(h) || d.vis.length >= 50000) return;
  d.vis.push(h);
  const k = src || "to'g'ridan";
  d.vsrc[k] = (d.vsrc[k] || 0) + 1;
  saveStats();
}
function statsSummary(n) {
  const keys = Object.keys(S.days).sort().slice(-n);
  const cnt = v => (Array.isArray(v) ? v.length : v || 0);
  return keys.map((k, i) => {
    const v = S.days[k], prev = i > 0 ? S.days[keys[i - 1]] : null;
    let back = null; // kecha kelganlardan nechtasi bugun yana o'ynadi
    if (prev && Array.isArray(prev.new) && Array.isArray(v.active) && prev.new.length) back = prev.new.filter(p => v.active.includes(p)).length + '/' + prev.new.length;
    return { day: k, visits: cnt(v.vis), new: cnt(v.new), active: cnt(v.active), viaRef: v.viaRef || 0, back, src: v.src || {}, visitSrc: v.vsrc || {} };
  });
}

let wTimer = null;
function saveWorld() {
  clearTimeout(wTimer);
  wTimer = setTimeout(() => { try { writeAtomic(WFILE, JSON.stringify(W)); } catch (e) { console.error('world save', e); } }, 300);
}
process.on('SIGTERM', () => { try { writeAtomic(WFILE, JSON.stringify(W)); } catch (e) {} try { writeAtomic(SFILE, JSON.stringify(S)); } catch (e) {} process.exit(0); });

const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').slice(0, n);
function cleanLook(l) {
  l = l && typeof l === 'object' ? l : {};
  const col = v => (/^#[0-9a-fA-F]{6}$/.test(v) ? v : undefined);
  return { name: clean(l.name, 16) || 'Futbolchi', skin: col(l.skin), hair: clean(l.hair, 10), hc: col(l.hc), shirt: col(l.shirt), shorts: col(l.shorts), num: Number(l.num) || 10 };
}
// refs: havola orqali kelgan do'stlar soni, refEarned: shu uchun jami bonus (o'yin buni o'zi qo'shadi)
const refInfo = p => ({ refs: p.refs || 0, refEarned: p.refEarned || 0 });
// Yuborilgan takliflar (holati: wait = kutilmoqda, ok = qabul qildi, no = rad etdi, gone = eskirdi)
// va taklif qilganga keladigan xabarlar (notes, tartib raqami n bo'yicha o'yin faqat yangilarini ko'rsatadi)
const sentInfo = p => ({
  sent: (p.sent || []).slice(-10).reverse().map(x => ({ toName: W.players[x.to] ? W.players[x.to].name : x.toName, mName: x.mName, st: x.st, t: x.t })),
  notes: p.notes || [],
});
const info = p => ({ ...refInfo(p), ...sentInfo(p) });
function closeInvite(v, st, target) {
  const s = v && v.from && W.players[v.from];
  if (!s) return;
  const e = (s.sent || []).find(x => x.id && x.id === v.id);
  if (!e || e.st !== 'wait') return;
  e.st = st;
  if (st === 'ok' || st === 'no') {
    s.noteSeq = (s.noteSeq || 0) + 1;
    s.notes = [...(s.notes || []), { n: s.noteSeq, k: st, name: target ? target.name : e.toName, m: v.mName, t: Date.now() }].slice(-20);
    const who = target ? target.name : e.toName;
    if (st === 'ok') pushTo(s.id, 'Taklif qabul qilindi ✅', `${who} taklifingizni qabul qildi va ${v.mName} mahallasiga keldi!`, 'inv-' + v.id);
    else pushTo(s.id, 'Taklif rad etildi', `${who} ${v.mName} mahallasiga taklifingizni rad etdi`, 'inv-' + v.id);
  }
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
  markActive(p.id);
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

const MIME = { '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.apk': 'application/vnd.android.package-archive' };
function serveStatic(req, res, p) {
  let rel = decodeURIComponent(p.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(GAME, rel));
  if (!file.startsWith(path.normalize(GAME + path.sep))) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Topilmadi'); }
    const ext = path.extname(file);
    // APK va apk.json har doim eng yangisi bo'lsin (yangilangandan keyin eski fayl keshdan berilmasin)
    const fresh = ext === '.html' || rel === '/sw.js' || ext === '.webmanifest' || ext === '.apk' || rel === '/apk.json';
    const head = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': fresh ? 'no-cache' : 'public, max-age=86400' };
    if (ext === '.apk') head['Content-Disposition'] = 'attachment; filename="foogpro.apk"';
    res.writeHead(200, head);
    fs.createReadStream(file).pipe(res);
  });
}

async function api(req, res, route, q) {
  const M = req.method;
  if (route === 'health') return send(res, 200, { ok: true, players: Object.keys(W.players).length });
  if (route === 'visit' && M === 'POST') {
    const b = await readBody(req, 2000);
    if (typeof b.v === 'string' && /^[a-z0-9]{8,32}$/.test(b.v)) markVisit(b.v, clean(b.src, 24).toLowerCase().replace(/[^a-z0-9_-]/g, ''));
    return send(res, 200, { ok: true });
  }
  if (route === 'stats' && M === 'GET') {
    if (!STATS_KEY || q.get('key') !== STATS_KEY) return send(res, 403, { error: 'yopiq' });
    return send(res, 200, { players: Object.keys(W.players).length, mahallas: W.mahallas.length, days: statsSummary(30) });
  }
  if (route === 'world' && M === 'GET') return send(res, 200, { world: pubWorld() });
  if (route === 'push-key' && M === 'GET') return send(res, 200, { key: VAPID.publicKey });
  if (route === 'save' && M === 'GET') {
    const p = auth({ pid: q.get('pid'), token: q.get('token') });
    if (!p) return send(res, 401, { error: "Kod noto'g'ri" });
    let data = null; try { data = JSON.parse(fs.readFileSync(path.join(DATA, 'players', p.id + '.json'), 'utf8')); } catch (e) {}
    return send(res, 200, { data, home: homeOf(p.id), world: pubWorld(), invites: p.invites || [], ...info(p) });
  }
  if (M !== 'POST' && M !== 'PUT') return send(res, 405, { error: 'method' });
  const b = await readBody(req, route === 'save' ? 400000 : 20000);

  if (route === 'join') {
    const pid = crypto.randomBytes(5).toString('hex');
    const token = crypto.randomBytes(18).toString('base64url');
    const look = cleanLook(b.look);
    const src = clean(b.src, 24).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const inviter = typeof b.ref === 'string' ? W.players[b.ref] : null;
    W.players[pid] = { id: pid, name: look.name, look, tokenHash: hash(token), created: Date.now(), last: Date.now(), r: 30, bp: 100, invites: [] };
    ensureOpen();
    // Taklif havolasi bilan kelgan bo'lsa, iloji bo'lsa taklif qilganning mahallasiga tushadi
    let home = inviter ? homeOf(inviter.id) : -1;
    if (home < 0 || W.mahallas[home].members.length >= MAX_M) {
      const open = W.mahallas.map((m, i) => i).filter(i => W.mahallas[i].members.length < MAX_M);
      home = open[Math.floor(Math.random() * open.length)];
    }
    W.mahallas[home].members.push(pid);
    let bonus = 0;
    if (inviter) {
      W.players[pid].ref = inviter.id;
      const d = dayKey();
      if (inviter.refDay !== d) { inviter.refDay = d; inviter.refToday = 0; }
      inviter.refs = (inviter.refs || 0) + 1;
      if (inviter.refToday < REF_DAY_CAP) {
        inviter.refToday++;
        inviter.refEarned = (inviter.refEarned || 0) + REF_BONUS;
        bonus = REF_BONUS;
      }
    }
    ensureOpen();
    markNew(pid, src, !!inviter);
    if (inviter) pushTo(inviter.id, "Do'stingiz keldi 🎉", `${look.name} havolangiz orqali o'yinga qo'shildi` + (bonus ? `. Sizga +${bonus} so'm!` : ''), 'ref-' + pid);
    saveWorld();
    return send(res, 200, { pid, token, home, world: pubWorld(), refBonus: bonus, refFrom: inviter ? inviter.name : null });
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
    return send(res, 200, { ok: true, home: homeOf(p.id), invites: p.invites || [], ...info(p) });
  }
  if (route === 'me') return send(res, 200, { home: homeOf(p.id), world: pubWorld(), invites: p.invites || [], ...info(p) });
  if (route === 'move') {
    const to = Number(b.to), from = homeOf(p.id);
    if (!W.mahallas[to]) return send(res, 400, { error: 'mahalla' });
    if (to === from) return send(res, 200, { home: to, world: pubWorld() });
    if (W.mahallas[to].members.length >= MAX_M) return send(res, 409, { error: "Bu mahallada joy yo'q (10/10)" });
    if (from >= 0) W.mahallas[from].members = W.mahallas[from].members.filter(x => x !== p.id);
    W.mahallas[to].members.push(p.id);
    (p.invites || []).filter(v => v.m === to).forEach(v => closeInvite(v, 'ok', p));
    p.invites = (p.invites || []).filter(v => v.m !== to);
    ensureOpen();
    saveWorld();
    return send(res, 200, { home: to, world: pubWorld(), invites: p.invites, ...info(p) });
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
    // Shu mahalladan eski taklif bo'lsa, yangisi uning o'rnini oladi
    (t.invites || []).filter(v => v.m === from).forEach(v => closeInvite(v, 'gone'));
    t.invites = (t.invites || []).filter(v => v.m !== from);
    const v = { id: crypto.randomBytes(4).toString('hex'), from: p.id, fromName: p.name, m: from, mName: W.mahallas[from].name, t: Date.now() };
    t.invites.push(v);
    while (t.invites.length > 10) closeInvite(t.invites.shift(), 'gone');
    // Bitta odamga shu mahallaga qayta taklif: ro'yxatda faqat oxirgisi qoladi
    p.sent = [...(p.sent || []).filter(x => !(x.to === t.id && x.m === from)), { id: v.id, to: t.id, toName: t.name, m: from, mName: v.mName, t: v.t, st: 'wait' }].slice(-30);
    saveWorld();
    pushTo(t.id, 'Yangi taklif ✉', `${p.name} sizni ${v.mName} mahallasiga chaqiryapti`, 'inv-' + v.id);
    return send(res, 200, { ok: true, ...info(p) });
  }
  if (route === 'invite-reject') {
    (p.invites || []).filter(v => v.m === Number(b.m)).forEach(v => closeInvite(v, 'no', p));
    p.invites = (p.invites || []).filter(v => v.m !== Number(b.m)); saveWorld();
    return send(res, 200, { invites: p.invites, ...info(p) });
  }
  if (route === 'push-sub') {
    const sub = cleanSub(b.sub);
    if (!sub) return send(res, 400, { error: 'obuna' });
    // bitta o'yinchi uchun eng ko'pi 3 qurilma
    p.push = [...(p.push || []).filter(x => x.endpoint !== sub.endpoint), sub].slice(-3);
    saveWorld();
    return send(res, 200, { ok: true });
  }
  if (route === 'push-unsub') {
    p.push = (p.push || []).filter(x => x.endpoint !== String(b.endpoint || ''));
    saveWorld();
    return send(res, 200, { ok: true });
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
