// Squad Voice self-host server. Zero dependencies: node server.js
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const ADMIN = (process.env.ADMIN_EMAIL || '').toLowerCase();
const FILE = path.join(process.env.DATA_DIR || __dirname, 'data.json');
let data = { users: {}, db: {} };
try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) {}
let dirty = false;
setInterval(() => { if (dirty) { dirty = false; fs.writeFile(FILE, JSON.stringify(data), () => {}); } }, 2000);

const clients = new Map(); // cid -> {res, uid, pres:{room:{}}, joined:Set, subs:Map}
const rooms = new Map();   // room -> Set(cid)

function send(c, m) { try { c.res.write('data: ' + JSON.stringify(m) + '\n\n'); } catch (e) {} }
function peersOf(name) {
  const r = rooms.get(name); if (!r) return [];
  return [...r].map(cid => { const c = clients.get(cid); return c && { peer: cid, by: c.uid, presence: c.pres[name] || {} }; }).filter(Boolean);
}
function bcast(name, left) {
  const r = rooms.get(name); if (!r) return;
  const peers = peersOf(name);
  r.forEach(cid => { const c = clients.get(cid); if (c) send(c, { t: 'peers', room: name, peers, left: left || [] }); });
}
function leaveRoom(cid, name) {
  const c = clients.get(cid), r = rooms.get(name);
  if (!r || !r.has(cid)) return;
  r.delete(cid);
  const left = [{ peer: cid, by: c ? c.uid : '', presence: {} }];
  if (c) { c.joined.delete(name); delete c.pres[name]; }
  if (r.size === 0) rooms.delete(name); else bcast(name, left);
}
function colSnap(col) {
  const d = data.db[col] || {};
  return Object.keys(d).map(id => ({ id, d: d[id] }));
}
function pushSubs(col, id) {
  clients.forEach(c => c.subs.forEach((x, sid) => {
    if (x.kind === 'col' && x.path === col) send(c, { t: 'snap', sid, kind: 'col', docs: colSnap(col) });
    if (x.kind === 'doc' && x.path === col + '/' + id) { const v = (data.db[col] || {})[id]; send(c, { t: 'snap', sid, kind: 'doc', id, exists: !!v, d: v || null }); }
  }));
}
function canWrite(col, id, u) {
  if (col === 'players') return !!u.admin;
  if (col === 'orders') return !!u.admin || id === u.uid;
  if (['seen', 'ledger', 'wallet', 'outbox'].includes(col)) return id === u.uid;
  return false;
}
const OK = { ok: true };
function api(b) {
  if (b.op === 'login') {
    const name = String(b.name || '').slice(0, 20) || 'Player', email = String(b.email || '').slice(0, 80);
    if (!b.uid) return { error: 'bad_request' };
    let u = data.users[b.uid];
    if (!u) { u = data.users[b.uid] = { admin: Object.keys(data.users).length === 0 && !ADMIN }; }
    u.name = name; u.email = email;
    if (ADMIN && email.toLowerCase() === ADMIN) u.admin = true;
    dirty = true;
    return { admin: !!u.admin };
  }
  const u = data.users[b.uid], c = clients.get(b.cid);
  if (!u || !c || c.uid !== b.uid) return { error: 'no_session' };
  u.uid = b.uid;
  switch (b.op) {
    case 'join': {
      const n = String(b.room || '').slice(0, 60); if (!n) return { error: 'bad_room' };
      if (!rooms.has(n)) rooms.set(n, new Set());
      rooms.get(n).add(b.cid); c.joined.add(n); bcast(n); return OK;
    }
    case 'leave': leaveRoom(b.cid, String(b.room)); return OK;
    case 'emit': {
      const r = rooms.get(b.room); if (!r || !r.has(b.cid)) return { error: 'not_in_room' };
      const m = { t: 'moment', room: b.room, topic: String(b.topic || '').slice(0, 30), data: b.data, peer: b.cid, by: b.uid };
      if (JSON.stringify(m).length > 6000) return { error: 'too_big' };
      r.forEach(id => { const x = clients.get(id); if (x) send(x, m); });
      return OK;
    }
    case 'presence': {
      const r = rooms.get(b.room); if (!r || !r.has(b.cid)) return { error: 'not_in_room' };
      const p = Object.assign({}, c.pres[b.room]);
      Object.keys(b.patch || {}).forEach(k => { if (b.patch[k] === null) delete p[k]; else p[k] = b.patch[k]; });
      if (JSON.stringify(p).length > 4096) return { error: 'too_big' };
      c.pres[b.room] = p; bcast(b.room); return OK;
    }
    case 'sub': {
      const sid = String(b.sid), kind = b.kind === 'doc' ? 'doc' : 'col', p = String(b.path || '');
      c.subs.set(sid, { kind, path: p });
      if (kind === 'col') send(c, { t: 'snap', sid, kind, docs: colSnap(p) });
      else { const [col, id] = p.split('/'); const v = (data.db[col] || {})[id]; send(c, { t: 'snap', sid, kind, id, exists: !!v, d: v || null }); }
      return OK;
    }
    case 'unsub': c.subs.delete(String(b.sid)); return OK;
    case 'set': {
      const col = String(b.path || ''), id = String(b.id || '');
      if (!col || !id || !canWrite(col, id, u)) return { error: 'forbidden' };
      if (JSON.stringify(b.data).length > 256000) return { error: 'too_big' };
      (data.db[col] = data.db[col] || {})[id] = b.data; dirty = true; pushSubs(col, id); return OK;
    }
    case 'get': { const v = (data.db[b.path] || {})[b.id]; return { exists: !!v, d: v || null }; }
  }
  return { error: 'bad_op' };
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
function file(res, name) {
  fs.readFile(path.join(__dirname, name), (e, buf) => {
    if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] || 'text/plain', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}
const ICE = [];
if (process.env.TURN_URL) ICE.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER || '', credential: process.env.TURN_PASS || '' });

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/events') {
    const cid = url.searchParams.get('cid'), uid = url.searchParams.get('uid');
    if (!cid || !uid || !data.users[uid]) { res.writeHead(401); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': ok\n\n');
    const c = { res, uid, pres: {}, joined: new Set(), subs: new Map() };
    clients.set(cid, c);
    const hb = setInterval(() => { try { res.write(': hb\n\n'); } catch (e) {} }, 20000);
    req.on('close', () => { clearInterval(hb); [...c.joined].forEach(n => leaveRoom(cid, n)); clients.delete(cid); });
    return;
  }
  if (url.pathname === '/api' && req.method === 'POST') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 300000) req.destroy(); });
    req.on('end', () => {
      let out; try { out = api(JSON.parse(body)); } catch (e) { out = { error: 'bad_json' }; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
    });
    return;
  }
  if (url.pathname === '/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end('window.ICE_EXTRA=' + JSON.stringify(ICE) + ';'); }
  if (url.pathname === '/' || url.pathname === '/index.html') return file(res, 'index.html');
  if (url.pathname === '/shim.js') return file(res, 'shim.js');
  res.writeHead(404); res.end('not found');
}).listen(PORT, () => console.log('Squad Voice running on http://localhost:' + PORT));
