/* Wikirace – Netzwerk ohne eigenen Server
 * Der Browser des Hosts verwaltet die Lobby (Klicks, Zeiten, Rangliste).
 * Die anderen Spieler verbinden sich über PeerJS/WebRTC direkt mit ihm.
 * Nach außen bietet `window.Net` dieselbe Schnittstelle wie vorher Socket.io:
 *   Net.on(event, handler)  und  Net.emit(event, data)
 */
(() => {
  const PREFIX = 'wikirace-lobby-v1-';
  const PEER_OPTS = window.WR_PEER_OPTS || { debug: 1 };
  const COUNTDOWN_MS = 3000;
  const MAX_PLAYERS = 20;
  const PING_MS = 4000;
  const TIMEOUT_MS = 15000;
  const HOST_SAVE_KEY = 'wr_hostroom';

  const handlers = {};
  const fire = (t, d) => (handlers[t] || []).forEach((h) => { try { h(d); } catch (e) { console.error(e); } });

  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  let peer = null;      // eigener Peer
  let conn = null;      // Gast: Verbindung zum Host
  let room = null;      // Host: Lobby-Zustand
  let role = null;      // 'host' | 'guest'
  let me = null;        // { playerId, name, code }
  let left = false;     // absichtlich verlassen → nicht neu verbinden
  let timers = [];
  let retries = 0;
  let gen = 0;
  let pending = [];     // Gast: Nachrichten, die während einer Verbindungspause anfallen          // jede Verbindungsrunde bekommt eine Nummer; alte Runden werden ignoriert

  const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
  const every = (fn, ms) => { const t = setInterval(fn, ms); timers.push(t); return t; };

  function stopAll() {
    gen++;
    timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
    timers = [];
    if (room) clearTimeout(room.timer);
    try { conn && conn.close(); } catch {}
    try { peer && peer.destroy(); } catch {}
    peer = null; conn = null; room = null; role = null;
  }

  function makeCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const a = new Uint32Array(4);
    crypto.getRandomValues(a);
    return [...a].map((n) => chars[n % chars.length]).join('');
  }

  const norm = (t) => String(t || '').replace(/_/g, ' ').trim().toLowerCase();
  const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Spieler';

  // ======================= Host: Lobby-Logik =======================
  // Start/Ziel sind sprachunabhängig: { q: Wikidata-ID, de: 'Titel', en: 'Title' }
  const LANGS = ['de', 'en'];
  function cleanRoute(o) {
    if (!o || typeof o !== 'object') return null;
    const r = { q: /^Q\d+$/.test(String(o.q || '')) ? String(o.q) : null };
    for (const l of LANGS) r[l] = o[l] ? String(o[l]).slice(0, 256) : null;
    return r.de || r.en ? r : null;
  }
  const cleanLang = (l) => (LANGS.includes(l) ? l : null);
  // In welcher Sprache spielt jemand? Eigene Wahl, wenn es Start und Ziel dort gibt – sonst eine, in der es beide gibt
  function playLang(p) {
    const s = room.settings;
    const ok = (l) => s.start && s.target && s.start[l] && s.target[l];
    if (ok(p.wlang)) return p.wlang;
    return LANGS.find(ok) || null;
  }

  // ---------- Live-Anzeige: wer liest gerade im selben Artikel? ----------
  function sameArticle(a, b) {
    if (a === b || !a.current || !b.current || !a.connected || !b.connected) return false;
    if (a.q && b.q) return a.q === b.q;
    return a.plang === b.plang && norm(a.current) === norm(b.current);
  }
  const presence = (p) => ({ id: p.id, name: p.name, fcode: p.fcode || null, lang: p.plang, title: p.current, block: p.pos ? p.pos.block : null, frac: p.pos ? p.pos.frac : 0 });
  const liveOn = () => room && room.status === 'playing' && room.settings.live;

  const cleanFcode = (c) => { c = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return c.length === 6 ? c : null; };

  function newPlayer(id, name) {
    return {
      id, name: cleanName(name), fcode: null, wlang: 'de', plang: null, conn: null, local: false, connected: true, lastSeen: Date.now(),
      clicks: 0, path: [], current: null, finished: false, gaveUp: false, time: null,
    };
  }

  function createRoom(code, saved) {
    const r = {
      code, hostId: me.playerId, status: 'lobby', round: 0,
      settings: { mode: 'speed', timeLimit: 10, start: null, target: null, openRoute: false, startBy: null, targetBy: null, live: false, cats: ['music', 'film', 'companies', 'stars', 'places', 'politics', 'general'] },
      wins: {},        // Siegzähler: id -> { name, fcode, wins }
      blocked: [],     // gesperrte Artikel: werden nie wieder vorgeschlagen
      used: [],        // schon gespielte Artikel (Wikidata-ID oder "de:Titel"), damit der Zufall nichts wiederholt
      lastWinner: null,
      players: new Map(), startedAt: null, endsAt: null, timer: null,
    };
    if (saved && saved.code === code) {
      Object.assign(r, { status: saved.status, round: saved.round, settings: saved.settings, startedAt: saved.startedAt, endsAt: saved.endsAt,
        wins: saved.wins || {}, used: saved.used || [], blocked: saved.blocked || [], lastWinner: saved.lastWinner || null });
      if (!Array.isArray(r.settings.cats)) r.settings.cats = ['music', 'film', 'companies', 'stars', 'places', 'politics', 'general'];
      delete r.settings.cat;
      // Gespeicherte Lobby aus einer älteren Version (Start/Ziel als reiner Text)
      if (typeof r.settings.start === 'string') r.settings.start = null;
      if (typeof r.settings.target === 'string') r.settings.target = null;
      for (const p of saved.players) {
        r.players.set(p.id, { ...newPlayer(p.id, p.name), ...p, conn: null, local: false, connected: false, lastSeen: Date.now() });
      }
    }
    return r;
  }

  function send(p, t, d) {
    if (p.local) setTimeout(() => fire(t, d), 0);
    else if (p.conn && p.conn.open) { try { p.conn.send({ t, d }); } catch {} }
  }

  function ranking() {
    const ps = [...room.players.values()];
    const done = ps.filter((p) => p.finished);
    const rest = ps.filter((p) => !p.finished);
    if (room.settings.mode === 'clicks') done.sort((a, b) => a.clicks - b.clicks || a.time - b.time);
    else done.sort((a, b) => a.time - b.time || a.clicks - b.clicks);
    rest.sort((a, b) => a.clicks - b.clicks);
    return [...done, ...rest].map((p) => p.id);
  }

  function publicState() {
    const playing = room.status === 'playing';
    return {
      code: room.code, hostId: room.hostId, status: room.status, settings: room.settings,
      startedAt: room.startedAt, endsAt: room.endsAt, serverNow: Date.now(), round: room.round,
      ranking: room.status === 'results' ? ranking() : null,
      wins: room.wins, used: room.used, blocked: room.blocked, lastWinner: room.lastWinner,
      players: [...room.players.values()].map((p) => ({
        id: p.id, name: p.name, fcode: p.fcode || null, wlang: p.wlang, plang: p.plang, connected: p.connected,
        clicks: p.clicks, finished: p.finished, gaveUp: p.gaveUp, time: p.time,
        path: playing ? null : p.path,       // Wege erst nach der Runde zeigen
        current: playing ? null : p.current,
      })),
    };
  }

  function save() {
    store.set(HOST_SAVE_KEY, {
      code: room.code, status: room.status, round: room.round, settings: room.settings,
      startedAt: room.startedAt, endsAt: room.endsAt, wins: room.wins, used: room.used, blocked: room.blocked, lastWinner: room.lastWinner,
      players: [...room.players.values()].map(({ conn, local, connected, lastSeen, ...rest }) => rest),
    });
  }

  function broadcast() {
    if (!room) return;
    const base = publicState();
    for (const p of room.players.values()) {
      send(p, 'state', { ...base, me: { id: p.id, path: p.path, current: p.current } });
    }
    save();
  }

  function endRound() {
    if (room.status !== 'playing') return;
    clearTimeout(room.timer);
    room.status = 'results';
    // Siegzähler: Platz 1 bekommt einen Sieg (nur wer wirklich angekommen ist)
    const first = room.players.get(ranking()[0]);
    room.lastWinner = null;
    if (first && first.finished) {
      const w = room.wins[first.id] || { name: first.name, fcode: first.fcode || null, wins: 0 };
      w.name = first.name; w.fcode = first.fcode || w.fcode; w.wins += 1;
      room.wins[first.id] = w;
      room.lastWinner = first.id;
    }
    broadcast();
  }

  function armTimer() {
    clearTimeout(room.timer);
    if (room.status === 'playing' && room.endsAt) room.timer = setTimeout(endRound, Math.max(0, room.endsAt - Date.now() + 250));
  }

  function checkRoundEnd() {
    if (room.status !== 'playing') return;
    const active = [...room.players.values()].filter((p) => p.connected);
    if (active.length && active.every((p) => p.finished || p.gaveUp)) endRound();
  }

  function removePlayer(id) {
    room.players.delete(id);
    checkRoundEnd();
    broadcast();
  }

  function joinPlayer(playerId, name, c, fcode, wlang) {
    const id = typeof playerId === 'string' && playerId.length <= 64 ? playerId : String(Math.random()).slice(2);
    let p = room.players.get(id);
    if (p) {
      if (name) p.name = cleanName(name);
      if (p.conn && p.conn !== c) { try { p.conn.close(); } catch {} }
    } else {
      if (room.players.size >= MAX_PLAYERS) {
        if (c) { c.send({ t: 'error_msg', d: 'Die Lobby ist voll.' }); later(() => c.close(), 300); }
        return null;
      }
      p = newPlayer(id, name);
      if (room.status !== 'lobby') p.gaveUp = true; // spielt ab der nächsten Runde mit
      room.players.set(id, p);
    }
    p.conn = c || null;
    p.local = !c;
    if (cleanFcode(fcode)) p.fcode = cleanFcode(fcode);
    if (cleanLang(wlang)) p.wlang = wlang;
    p.connected = true;
    p.lastSeen = Date.now();
    broadcast();
    return p;
  }

  function handle(pid, type, d = {}) {
    const p = room && room.players.get(pid);
    if (!p) return;
    p.lastSeen = Date.now();
    const isHost = pid === room.hostId;
    const fail = (msg) => send(p, 'error_msg', msg);

    switch (type) {
      case 'ping': return;
      case 'rename': p.name = cleanName(d); return broadcast();
      case 'set_wlang': if (cleanLang(d)) { p.wlang = d; broadcast(); } return;

      case 'update_settings': {
        if (room.status === 'playing') return;
        const s = room.settings;
        // Start & Ziel: Host – oder alle, wenn der Host die Route freigegeben hat
        if (!isHost && !s.openRoute) return;
        if (isHost) {
          if (['speed', 'clicks'].includes(d.mode)) s.mode = d.mode;
          if ([3, 5, 10, 15, 20, 30].includes(Number(d.timeLimit))) s.timeLimit = Number(d.timeLimit);
          if ('openRoute' in d) s.openRoute = !!d.openRoute;
          if ('live' in d) s.live = !!d.live;
        }
        if (Array.isArray(d.cats)) {
          const c = [...new Set(d.cats.filter((x) => ['music', 'film', 'companies', 'stars', 'places', 'politics', 'general'].includes(x)))];
          if (c.length) s.cats = c;
        }
        if ('start' in d) { s.start = cleanRoute(d.start); s.startBy = s.start ? p.name : null; }
        if ('target' in d) { s.target = cleanRoute(d.target); s.targetBy = s.target ? p.name : null; }
        return broadcast();
      }

      case 'start_game': {
        if (!isHost || room.status === 'playing') return;
        const { start, target, timeLimit } = room.settings;
        if (!start || !target) return fail('Start- und Zielartikel festlegen.');
        if ((start.q && start.q === target.q) || LANGS.some((l) => start[l] && norm(start[l]) === norm(target[l]))) {
          return fail('Start und Ziel müssen verschieden sein.');
        }
        if (!LANGS.some((l) => start[l] && target[l])) return fail('Start und Ziel gibt es in keiner gemeinsamen Sprache.');
        for (const [id, x] of room.players) {
          if (!x.connected) { room.players.delete(id); continue; }
          x.plang = playLang(x);
          const first = start[x.plang];
          Object.assign(x, { clicks: 0, path: [first], current: first, q: start.q || null, pos: null, finished: false, gaveUp: false, time: null });
        }
        // Gespielte Artikel merken (für den Zufall)
        for (const a of [start, target]) {
          for (const k of [a.q, a.de && 'de:' + a.de, a.en && 'en:' + a.en]) if (k && !room.used.includes(k)) room.used.push(k);
        }
        if (room.used.length > 600) room.used.splice(0, room.used.length - 600);
        room.round += 1;
        room.status = 'playing';
        room.startedAt = Date.now() + COUNTDOWN_MS;
        // Zeitlimit gibt es nur im Modus "Wenigste Klicks"
        room.endsAt = room.settings.mode === 'clicks' ? room.startedAt + timeLimit * 60 * 1000 : null;
        armTimer();
        return broadcast();
      }

      case 'navigate': {
        if (room.status !== 'playing' || d.round !== room.round || p.finished || p.gaveUp) return;
        const now = Date.now();
        if (now < room.startedAt || (room.endsAt && now > room.endsAt + 1000)) return;
        const title = String(d.title || '').slice(0, 256);
        if (!title || norm(title) === norm(p.current)) return;
        const q = /^Q\d+$/.test(String(d.q || '')) ? String(d.q) : null;
        const before = liveOn() ? [...room.players.values()].filter((x) => sameArticle(x, p)) : [];
        p.clicks += 1;
        p.path.push(title);
        p.current = title;
        p.q = q;
        p.pos = null;
        if (liveOn()) {
          // Wer im alten Artikel war, sieht mich dort nicht mehr – und ich sehe, wer im neuen schon liest
          for (const x of before) if (!sameArticle(x, p)) send(x, 'presence', { id: p.id, gone: true });
          for (const x of room.players.values()) if (sameArticle(x, p)) send(p, 'presence', presence(x));
        }
        const target = room.settings.target;
        // Ziel erreicht: gleicher Wikidata-Eintrag (sprachübergreifend) oder gleicher Titel in der eigenen Sprache
        if ((q && target.q && q === target.q) || norm(title) === norm(target[p.plang])) {
          p.finished = true; p.time = now - room.startedAt;
          // "Auf Zeit": Wer zuerst ankommt, beendet die Runde.
          // "Wenigste Klicks": weiter, bis alle fertig sind oder das Zeitlimit abläuft.
          if (room.settings.mode === 'speed') return endRound();
        }
        broadcast();
        return checkRoundEnd();
      }

      case 'pos': {
        // Leseposition: wird nur an Spieler im selben Artikel weitergegeben, nicht gespeichert oder an alle verteilt
        if (!liveOn()) return;
        const block = Number.isInteger(d.block) && d.block >= 0 && d.block < 100000 ? d.block : null;
        const frac = Math.min(1, Math.max(0, Number(d.frac) || 0));
        p.pos = { block, frac };
        for (const x of room.players.values()) if (sameArticle(x, p)) send(x, 'presence', presence(p));
        return;
      }

      case 'give_up':
        if (room.status !== 'playing' || p.finished) return;
        p.gaveUp = true;
        broadcast();
        return checkRoundEnd();

      case 'end_round': if (isHost) endRound(); return;

      case 'reset_wins':
        if (!isHost) return;
        room.wins = {}; room.lastWinner = null;
        return broadcast();

      case 'block': {
        // Artikel sperren (wer Start/Ziel wählen darf)
        if (!isHost && !room.settings.openRoute) return;
        const keys = (Array.isArray(d) ? d : []).map((k) => String(k).slice(0, 260)).filter((k) => /^(Q\d+|(de|en):.+)$/.test(k));
        for (const k of keys) if (!room.blocked.includes(k)) room.blocked.push(k);
        if (room.blocked.length > 1000) room.blocked.splice(0, room.blocked.length - 1000);
        return broadcast();
      }

      case 'reset_blocked':
        if (!isHost) return;
        room.blocked = [];
        return broadcast();

      case 'reset_used':
        if (!isHost) return;
        room.used = [];
        return broadcast();

      case 'back_to_lobby':
        if (!isHost || room.status !== 'results') return;
        room.status = 'lobby';
        return broadcast();

      case 'kick': {
        if (!isHost || d === pid || !room.players.has(d)) return;
        const k = room.players.get(d);
        send(k, 'kicked');
        const c = k.conn;
        later(() => { try { c && c.close(); } catch {} }, 300);
        return removePlayer(d);
      }

      case 'leave':
        if (isHost) {
          for (const x of room.players.values()) if (!x.local) send(x, 'closed');
          store.set(HOST_SAVE_KEY, null);
          left = true;
          setTimeout(stopAll, 300);
        } else {
          try { p.conn && p.conn.close(); } catch {}
          removePlayer(pid);
        }
    }
  }

  function guestGone(pid, c) {
    const p = room && room.players.get(pid);
    if (!p || p.local || (c && p.conn !== c)) return;
    if (!p.connected) return;
    if (liveOn()) for (const x of room.players.values()) if (sameArticle(x, p)) send(x, 'presence', { id: p.id, gone: true });
    p.connected = false;
    p.conn = null;
    broadcast();
    checkRoundEnd();
  }

  function startHost({ name, playerId, resume, fcode, wlang }) {
    stopAll();
    left = false;
    const saved = resume ? store.get(HOST_SAVE_KEY) : null;
    const code = saved ? saved.code : makeCode();
    me = { playerId, name, code, fcode, wlang };
    let tries = 0;

    const open = () => {
      peer = new Peer(PREFIX + code, PEER_OPTS);
      peer.on('open', () => {
        role = 'host';
        room = createRoom(code, saved);
        if (room.status === 'playing' && room.endsAt && Date.now() > room.endsAt) room.status = 'results';
        armTimer();
        joinPlayer(playerId, name, null, fcode, me.wlang);
        fire('connected');
      });
      peer.on('connection', (c) => {
        let pid = null;
        c.on('data', (msg) => {
          if (!msg || typeof msg.t !== 'string' || !room) return;
          if (msg.t === 'join') {
            const p = joinPlayer(msg.d && msg.d.playerId, msg.d && msg.d.name, c, msg.d && msg.d.fcode, msg.d && msg.d.wlang);
            pid = p ? p.id : null;
          } else if (pid) handle(pid, msg.t, msg.d);
        });
        c.on('close', () => guestGone(pid, c));
        c.on('error', () => guestGone(pid, c));
      });
      peer.on('disconnected', () => { if (!left && peer && !peer.destroyed) later(() => peer && !peer.destroyed && peer.reconnect(), 2000); });
      peer.on('error', (e) => {
        if (e.type === 'unavailable-id') {
          try { peer.destroy(); } catch {}
          if (saved && tries++ < 8) return later(open, 2500); // alte ID nach Neuladen noch belegt
          if (!saved) return startHost({ name, playerId, fcode, wlang }); // Code zufällig vergeben → neuer Code
          store.set(HOST_SAVE_KEY, null);
          return fire('error_msg', 'Lobby konnte nicht wiederhergestellt werden.');
        }
        if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type) && !room) {
          fire('error_msg', 'Keine Verbindung zum Vermittlungsserver. Internet prüfen und nochmal versuchen.');
        }
      });
    };
    open();

    // Gäste ohne Lebenszeichen als offline markieren
    every(() => {
      if (!room) return;
      const now = Date.now();
      for (const p of room.players.values()) {
        if (!p.local && p.connected && now - p.lastSeen > TIMEOUT_MS) guestGone(p.id, p.conn);
      }
      // Getrennte Spieler in der Lobby nach 60 s entfernen
      if (room.status === 'lobby') {
        for (const p of [...room.players.values()]) if (!p.connected && now - p.lastSeen > 60000) removePlayer(p.id);
      }
    }, 5000);
  }

  // ======================= Gast =======================
  function startGuest({ code, name, playerId, fcode, wlang }) {
    stopAll();
    left = false;
    code = String(code || '').toUpperCase().trim();
    me = { playerId, name, code, fcode, wlang };
    store.set(HOST_SAVE_KEY, null);
    let opened = false;
    const my = gen;
    const alive = () => my === gen && !left;
    const retry = (ms) => later(() => alive() && startGuest({ ...me, code }), ms);

    peer = new Peer(PEER_OPTS);
    peer.on('open', () => {
      if (!alive()) return;
      conn = peer.connect(PREFIX + code, { reliable: true });
      const c = conn;
      const timeout = later(() => {
        if (!opened && alive()) {
          if (retries > 0 && retries++ < 10) return retry(0);
          fire('error_msg', 'Lobby nicht gefunden.'); stopAll();
        }
      }, 12000);
      c.on('open', () => {
        if (!alive()) return;
        opened = true; retries = 0; clearTimeout(timeout);
        role = 'guest';
        c.send({ t: 'join', d: { name: me.name, playerId, fcode: me.fcode, wlang: me.wlang } });
        for (const m of pending.splice(0)) c.send(m);
        every(() => c.open && c.send({ t: 'ping' }), PING_MS);
        fire('connected');
      });
      c.on('data', (msg) => {
        if (!msg || typeof msg.t !== 'string' || !alive()) return;
        if (msg.t === 'closed' || msg.t === 'kicked') left = true;
        fire(msg.t, msg.d);
      });
      c.on('close', () => {
        if (!alive() || conn !== c || !opened) return;
        fire('disconnect');
        if (retries++ < 10) retry(2000);
        else fire('error_msg', 'Verbindung zum Host verloren.');
      });
    });
    peer.on('error', (e) => {
      if (!alive()) return;
      if (e.type === 'peer-unavailable') {
        if (retries > 0 && retries++ < 10) return retry(3000); // Host lädt vielleicht gerade neu
        fire('error_msg', 'Lobby nicht gefunden.');
        stopAll();
      } else if (['network', 'server-error', 'socket-error'].includes(e.type) && !opened) {
        fire('error_msg', 'Keine Verbindung zum Vermittlungsserver. Internet prüfen und nochmal versuchen.');
      }
    });
  }

  // ======================= Öffentliche Schnittstelle =======================
  window.Net = {
    on(t, h) { (handlers[t] = handlers[t] || []).push(h); },
    emit(type, data) {
      if (type === 'set_wlang' && me) me.wlang = data; // fürs Wiederverbinden merken
      if (type === 'create_room') return startHost(data || {});
      if (type === 'resume_host') return startHost({ ...(data || {}), resume: true });
      if (type === 'join_room') { pending = []; retries = 0; return startGuest(data || {}); }
      if (role === 'host' && room) {
        handle(me.playerId, type, data);
      } else if (conn && conn.open) {
        conn.send({ t: type, d: data });
        if (type === 'leave') { left = true; setTimeout(stopAll, 300); }
      } else if (type === 'leave') {
        left = true; pending = []; stopAll();
      } else if (me && !left) {
        pending.push({ t: type, d: data }); // wird nach dem Wiederverbinden nachgeschickt
      }
    },
    canResumeHost(code) {
      const s = store.get(HOST_SAVE_KEY);
      return !!(s && s.code === code);
    },
  };
})();
