/* Wikirace – Freunde (ohne eigenen Server)
 * Jeder Spieler hat einen festen Freundescode. Solange die App offen ist, ist man unter
 * diesem Code über PeerJS erreichbar. Freunde fragen dort kurz nach: „Bist du online, in
 * welcher Lobby bist du?“ – oder schicken eine Einladung.
 */
(() => {
  const PREFIX = 'wikirace-user-v1-';
  const PEER_OPTS = window.WR_PEER_OPTS || { debug: 1 };
  const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const QUERY_TIMEOUT = 8000;

  const ls = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  function randomCode(n) {
    const a = new Uint32Array(n);
    crypto.getRandomValues(a);
    return [...a].map((x) => CHARS[x % CHARS.length]).join('');
  }
  const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 20);

  let myCode = ls.get('wr_fcode', null);
  if (!myCode) { myCode = randomCode(6); ls.set('wr_fcode', myCode); }

  const handlers = {};
  const fire = (t, d) => (handlers[t] || []).forEach((h) => { try { h(d); } catch (e) { console.error(e); } });

  let peer = null;
  let myName = () => '';
  let lobby = null;                  // { code, status, players } – wird vom Spiel gesetzt
  const status = new Map();          // code -> { online, lobby, status, players, checked }
  const pending = new Map();         // code -> resolve-Funktion einer laufenden Abfrage

  const friends = () => ls.get('wr_friends', []);
  const requests = () => ls.get('wr_friend_requests', []);
  const isFriend = (code) => friends().some((f) => f.code === code);

  function saveFriends(list) { ls.set('wr_friends', list); fire('change'); }
  function saveRequests(list) { ls.set('wr_friend_requests', list); fire('change'); }

  function rememberName(code, name) {
    name = cleanName(name);
    if (!name) return;
    const list = friends();
    const f = list.find((x) => x.code === code);
    if (f && f.name !== name) { f.name = name; saveFriends(list); }
  }

  function add(code, name) {
    code = cleanCode(code);
    if (code.length !== 6) return 'Ein Freundescode hat 6 Zeichen.';
    if (code === myCode) return 'Das ist dein eigener Code.';
    const list = friends();
    if (list.some((f) => f.code === code)) return 'Ist schon in deiner Freundesliste.';
    list.push({ code, name: cleanName(name) || 'Freund ' + code.slice(0, 3), added: Date.now() });
    saveFriends(list);
    saveRequests(requests().filter((r) => r.code !== code));
    // Gleich nachfragen – dabei erfährt der andere, dass er hinzugefügt wurde
    refreshOne(code);
    return null;
  }

  function remove(code) {
    saveFriends(friends().filter((f) => f.code !== code));
    status.delete(code);
  }
  function dismissRequest(code) {
    ls.set('wr_friend_dismissed', [...new Set([...ls.get('wr_friend_dismissed', []), code])]);
    saveRequests(requests().filter((r) => r.code !== code));
  }

  // ---------- Eigene Erreichbarkeit ----------
  function myStatus() {
    return { t: 'status', code: myCode, name: myName(), lobby: lobby && lobby.code, state: lobby && lobby.status, players: lobby && lobby.players };
  }

  function onIncoming(c) {
    c.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      const from = msg.from && cleanCode(msg.from.code);
      const name = msg.from && cleanName(msg.from.name);
      if (!from || from.length !== 6) return;
      if (isFriend(from)) rememberName(from, name);
      else if (!requests().some((r) => r.code === from) && !ls.get('wr_friend_dismissed', []).includes(from)) {
        // Jemand hat mich als Freund – als Anfrage anzeigen
        saveRequests([...requests(), { code: from, name: name || 'Unbekannt', at: Date.now() }]);
        fire('request', { code: from, name });
      }
      if (msg.t === 'hello') {
        try { c.send(myStatus()); } catch {}
        setTimeout(() => { try { c.close(); } catch {} }, 1500);
      } else if (msg.t === 'invite') {
        const code = String(msg.lobby || '').toUpperCase().slice(0, 4);
        if (code.length === 4) fire('invite', { code, name: name || 'Ein Freund', from });
        try { c.send({ t: 'ok' }); } catch {}
        setTimeout(() => { try { c.close(); } catch {} }, 1500);
      }
    });
  }

  let tries = 0;
  function start(getName) {
    myName = getName || myName;
    if (peer && !peer.destroyed) return;
    peer = new Peer(PREFIX + myCode, PEER_OPTS);
    peer.on('open', () => { tries = 0; fire('ready'); refreshAll(); });
    peer.on('connection', onIncoming);
    peer.on('disconnected', () => setTimeout(() => { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 2000));
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') {
        const m = String(e.message || '').match(new RegExp(PREFIX + '([A-Z0-9]{6})'));
        if (m && pending.has(m[1])) pending.get(m[1])(null);
        return;
      }
      if (e.type === 'unavailable-id') {
        // Code ist gerade belegt (z. B. App in zwei Tabs offen) – später nochmal
        try { peer.destroy(); } catch {}
        peer = null;
        if (tries++ < 20) setTimeout(() => start(), 5000);
      }
    });
  }

  // ---------- Andere fragen ----------
  function send(code, payload) {
    return new Promise((resolve) => {
      if (!peer || peer.destroyed || !peer.open) return resolve(null);
      let done = false;
      const finish = (v) => {
        if (done) return; done = true;
        pending.delete(code);
        clearTimeout(timer);
        try { c.close(); } catch {}
        resolve(v);
      };
      const timer = setTimeout(() => finish(null), QUERY_TIMEOUT);
      pending.set(code, finish);
      const c = peer.connect(PREFIX + code, { reliable: true });
      c.on('open', () => c.send({ ...payload, from: { code: myCode, name: myName() } }));
      c.on('data', (msg) => finish(msg));
      c.on('error', () => finish(null));
    });
  }

  async function refreshOne(code) {
    const res = await send(code, { t: 'hello' });
    const st = res && res.t === 'status'
      ? { online: true, lobby: res.lobby || null, state: res.state || null, players: res.players || 0, checked: Date.now() }
      : { online: false, checked: Date.now() };
    if (res && res.name) rememberName(code, res.name);
    status.set(code, st);
    fire('status', { code, ...st });
    return st;
  }

  let refreshing = false;
  async function refreshAll() {
    if (refreshing) return;
    refreshing = true;
    try { await Promise.all(friends().map((f) => refreshOne(f.code))); } finally { refreshing = false; }
  }

  async function invite(code, lobbyCode) {
    const res = await send(code, { t: 'invite', lobby: lobbyCode });
    return !!(res && res.t === 'ok');
  }

  window.Friends = {
    code: () => myCode,
    on(t, h) { (handlers[t] = handlers[t] || []).push(h); },
    start, add, remove, dismissRequest, invite, refreshAll, refreshOne,
    list: friends, requests, isFriend,
    status: (code) => status.get(code) || null,
    setLobby(l) { lobby = l; },
  };
})();
