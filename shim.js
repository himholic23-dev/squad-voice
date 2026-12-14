// Gives the page the same window.claude.use('room'|'db'|'user') API it had on Claude, backed by server.js
(function () {
  function g(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function st(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var uid = g('sv_uid');
  if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); st('sv_uid', uid); }
  var cid = 'c' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  var profile = null, rooms = {}, subs = {}, sidN = 0, opened = false;

  function post(op, b) {
    b = b || {}; b.op = op; b.uid = uid; b.cid = cid;
    return fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.error) throw new Error(j.error); return j; });
  }
  function dec(p) { return { peer: p.peer, by: p.by, kind: 'viewer', presence: p.presence || {}, isMe: p.by === uid, sameTab: p.peer === cid }; }
  function route(m) {
    var r, x;
    if (m.t === 'peers') {
      r = rooms[m.room]; if (!r) return;
      r.last = m.peers.map(dec);
      var left = (m.left || []).map(dec);
      r.ph.forEach(function (f) { f({ peers: r.last, joined: [], left: left }); });
    } else if (m.t === 'moment') {
      r = rooms[m.room]; if (!r) return;
      (r.th[m.topic] || []).forEach(function (f) { f({ data: m.data, peer: m.peer, by: m.by, isMe: m.by === uid, sameTab: m.peer === cid, topic: m.topic }); });
    } else if (m.t === 'snap') {
      x = subs[m.sid]; if (!x) return;
      if (m.kind === 'col') x.cb({ docs: m.docs.map(function (d) { return { id: d.id, data: function () { return d.d; } }; }) });
      else x.cb({ exists: m.exists, id: m.id, data: function () { return m.d; } });
    }
  }
  function connect() {
    return new Promise(function (res) {
      var es = new EventSource('/events?cid=' + cid + '&uid=' + uid);
      es.onmessage = function (e) { try { route(JSON.parse(e.data)); } catch (x) {} };
      es.onopen = function () {
        Object.keys(rooms).forEach(function (n) { post('join', { room: n }).catch(function () {}); });
        Object.keys(subs).forEach(function (id) { post('sub', { sid: id, kind: subs[id].kind, path: subs[id].path }).catch(function () {}); });
        if (!opened) { opened = true; res(); }
      };
    });
  }
  function mkRoom(name) {
    var r = rooms[name] = rooms[name] || { th: {}, ph: [], last: [] };
    return {
      on: function (t, f) { (r.th[t] = r.th[t] || []).push(f); },
      emit: function (t, d) { return post('emit', { room: name, topic: t, data: d }); },
      presence: function (p) { return post('presence', { room: name, patch: p }); },
      onPeers: function (f) { r.ph.push(f); if (r.last.length) f({ peers: r.last, joined: [], left: [] }); },
      peers: function () { return r.last; },
      leave: function () { delete rooms[name]; return post('leave', { room: name }); }
    };
  }
  var lobby = null;
  function roomMod() {
    if (lobby) return lobby;
    lobby = mkRoom('__lobby');
    lobby.join = function (n) { var r = mkRoom('r:' + n); return post('join', { room: 'r:' + n }).then(function () { return r; }); };
    post('join', { room: '__lobby' }).catch(function () {});
    return lobby;
  }
  function sub(kind, path, cb) {
    var id = 's' + (++sidN); subs[id] = { kind: kind, path: path, cb: cb };
    post('sub', { sid: id, kind: kind, path: path }).catch(function () {});
    return function () { delete subs[id]; post('unsub', { sid: id }).catch(function () {}); };
  }
  var dbMod = {
    collection: function (p) { return { onSnapshot: function (cb) { return sub('col', p, cb); } }; },
    doc: function (p) {
      var a = p.split('/');
      return {
        set: function (d) { return post('set', { path: a[0], id: a[1], data: d }); },
        get: function () { return post('get', { path: a[0], id: a[1] }).then(function (r) { return { exists: r.exists, id: a[1], data: function () { return r.d; } }; }); },
        onSnapshot: function (cb) { return sub('doc', p, cb); }
      };
    }
  };
  var userMod = {
    id: function () { return Promise.resolve(uid); },
    me: function () { return Promise.resolve({ name: profile.name }); },
    email: function () { return Promise.resolve(profile.email); },
    canEdit: function () { return Promise.resolve(!!profile.admin); },
    isOwner: function () { return Promise.resolve(!!profile.admin); }
  };

  function login() {
    return new Promise(function (res) {
      var saved = null; try { saved = JSON.parse(g('sv_profile')); } catch (e) {}
      function done(p) {
        post('login', { name: p.name, email: p.email }).then(function (j) {
          profile = { name: p.name, email: p.email, admin: !!j.admin }; st('sv_profile', JSON.stringify(p)); res();
        }).catch(function () { setTimeout(function () { done(p); }, 2000); });
      }
      if (saved && saved.name && saved.email) return done(saved);
      var o = document.createElement('div');
      o.style.cssText = 'position:fixed;inset:0;z-index:99;background:#fff;display:grid;place-items:center;font-family:system-ui,sans-serif;padding:20px';
      o.innerHTML = '<div style="max-width:340px;width:100%;text-align:center"><div style="font-size:44px">\uD83C\uDFA7</div><h2>Squad Voice</h2><p style="color:#777">Log in with your name and email</p>' +
        '<input id="sl_n" placeholder="Your name" maxlength="20" style="width:100%;padding:12px;margin:6px 0;border:1px solid #ddd;border-radius:10px;font-size:16px">' +
        '<input id="sl_e" type="email" placeholder="you@example.com" style="width:100%;padding:12px;margin:6px 0;border:1px solid #ddd;border-radius:10px;font-size:16px">' +
        '<button id="sl_b" style="width:100%;padding:14px;margin-top:8px;border:0;border-radius:12px;background:linear-gradient(90deg,#ff6b8b,#ff9a5a);color:#fff;font-size:16px;font-weight:700">Log in</button></div>';
      document.body.appendChild(o);
      document.getElementById('sl_b').onclick = function () {
        var n = document.getElementById('sl_n').value.trim(), e = document.getElementById('sl_e').value.trim();
        if (!n || e.indexOf('@') < 1) return;
        o.remove(); done({ name: n, email: e });
      };
    });
  }
  var ready = login().then(connect);
  window.claude = { api: post, use: function (n) { return ready.then(function () { return n === 'room' ? roomMod() : n === 'db' ? dbMod : n === 'user' ? userMod : null; }); } };
})();
