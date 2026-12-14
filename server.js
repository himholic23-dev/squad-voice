// Squad Voice self-host server. Zero dependencies: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const ADMIN = (process.env.ADMIN_EMAIL || '').toLowerCase();
const FILE = path.join(process.env.DATA_DIR || __dirname, 'data.json');
const MEDIA = path.join(process.env.DATA_DIR || __dirname, 'media');
const MAX_UP = 12 * 1024 * 1024;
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
  if (['seen', 'ledger', 'wallet', 'outbox', 'profiles', 'follows', 'roomfollows'].includes(col)) return id === u.uid;
  if (col === 'moments') return id.startsWith(u.uid + '_');
  if (col === 'rooms') return true;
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
      if (col === 'rooms') {
        const old = (data.db.rooms || {})[id], nd = b.data;
        if (!old || !nd || typeof nd !== 'object' || nd.id !== old.id || nd.owner !== old.owner) return { error: 'forbidden' };
        const staff = old.owner === u.uid || (old.admins && old.admins[u.uid]);
        if (!staff) return { error: 'forbidden' };
        if (old.owner !== u.uid && JSON.stringify(nd.admins || {}) !== JSON.stringify(old.admins || {})) return { error: 'forbidden' };
      }
      if (!col || !id || !canWrite(col, id, u)) return { error: 'forbidden' };
      if (JSON.stringify(b.data).length > 256000) return { error: 'too_big' };
      data.db[col] = data.db[col] || {};
      if (b.data === null) delete data.db[col][id]; else data.db[col][id] = b.data;
      dirty = true; pushSubs(col, id); return OK;
    }
    case 'newroom': {
      const name = String(b.name || '').trim().slice(0, 24) || 'Room';
      let id; do { id = String(1000000 + Math.floor(Math.random() * 9000000)); } while ((data.db.rooms || {})[id]);
      const seats = [4, 6, 8].includes(b.seats) ? b.seats : 8;
      const room = { id, name, owner: b.uid, admins: {}, pic: '', seats, theme: 0, created: Date.now(), music: { queue: [], idx: -1, playing: false, startedAt: 0, pos: 0 } };
      (data.db.rooms = data.db.rooms || {})[id] = room; dirty = true; pushSubs('rooms', id);
      return { room };
    }
    case 'delroom': {
      const r = (data.db.rooms || {})[b.id];
      if (!r || r.owner !== b.uid) return { error: 'forbidden' };
      delete data.db.rooms[b.id]; dirty = true; pushSubs('rooms', b.id); return OK;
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
  if (url.pathname === '/time') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ t: Date.now() })); }
  if (url.pathname === '/upload' && req.method === 'POST') {
    const uid = req.headers['x-uid'];
    if (!uid || !data.users[uid]) { res.writeHead(401); return res.end('{"error":"auth"}'); }
    const ct = String(req.headers['content-type'] || '').toLowerCase().split(';')[0];
    const ext = ((String(url.searchParams.get('name') || '').match(/\.([a-z0-9]{2,5})$/i) || [])[1] || '').toLowerCase();
    const okx = ['mp3', 'm4a', 'wav', 'ogg', 'aac', 'flac', 'webm', 'opus'];
    const cmap = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/aac': 'aac', 'audio/flac': 'flac', 'audio/webm': 'webm', 'audio/opus': 'opus' };
    const e = okx.includes(ext) ? ext : cmap[ct];
    if (!e) { res.writeHead(415); return res.end('{"error":"type"}'); }
    const chunks = []; let size = 0, dead = false;
    req.on('data', d => { size += d.length; if (size > MAX_UP) { dead = true; res.writeHead(413); res.end('{"error":"too_big"}'); req.destroy(); } else chunks.push(d); });
    req.on('end', () => {
      if (dead) return;
      const f = crypto.randomBytes(8).toString('hex') + '.' + e;
      try { fs.mkdirSync(MEDIA, { recursive: true }); } catch (x) {}
      fs.writeFile(path.join(MEDIA, f), Buffer.concat(chunks), err => { res.writeHead(err ? 500 : 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(err ? { error: 'io' } : { file: f })); });
    });
    return;
  }
  if (url.pathname.startsWith('/media/')) {
    const f = url.pathname.slice(7);
    if (!/^[a-f0-9]+\.(mp3|m4a|wav|ogg|aac|flac|webm|opus)$/.test(f)) { res.writeHead(404); return res.end(); }
    const p = path.join(MEDIA, f);
    fs.stat(p, (er, st) => {
      if (er) { res.writeHead(404); return res.end(); }
      const ct = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac', webm: 'audio/webm', opus: 'audio/ogg' }[f.split('.').pop()];
      const rg = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
      if (rg) {
        let s0 = rg[1] ? parseInt(rg[1], 10) : 0, en = rg[2] ? parseInt(rg[2], 10) : st.size - 1;
        if (en >= st.size) en = st.size - 1;
        if (isNaN(s0) || s0 > en) { res.writeHead(416); return res.end(); }
        res.writeHead(206, { 'Content-Type': ct, 'Accept-Ranges': 'bytes', 'Content-Range': 'bytes ' + s0 + '-' + en + '/' + st.size, 'Content-Length': en - s0 + 1 });
        fs.createReadStream(p, { start: s0, end: en }).pipe(res);
      } else {
        res.writeHead(200, { 'Content-Type': ct, 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
        fs.createReadStream(p).pipe(res);
      }
    });
    return;
  }
  if (url.pathname === '/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end('window.ICE_EXTRA=' + JSON.stringify(ICE) + ';'); }
  if (url.pathname === '/' || url.pathname === '/index.html') return file(res, 'index.html');
  if (url.pathname === '/shim.js') return file(res, 'shim.js');
  res.writeHead(404); res.end('not found');
}).listen(PORT, () => console.log('Squad Voice running on http://localhost:' + PORT));
