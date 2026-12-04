/* Wikirace – Client */
(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  // ---------- Identität & Speicher ----------
  const store = {
    get(k, d = null) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  };
  let playerId = store.get('wr_pid');
  if (!playerId) {
    playerId = (crypto.randomUUID && crypto.randomUUID()) || String(Math.random()).slice(2) + Date.now();
    store.set('wr_pid', playerId);
  }
  let roomCode = store.get('wr_room');
  const urlCode = new URLSearchParams(location.search).get('room');
  if (urlCode) $('#join-code').value = urlCode.toUpperCase();
  $('#name').value = store.get('wr_name', '');

  let S = null;            // letzter Zustand vom Host
  let offset = 0;          // Hostzeit - lokale Zeit
  const now = () => Date.now() + offset;
  let loadedRound = 0;
  let stack = [];          // eigener Verlauf für "Zurück"
  let currentTitle = null;
  let busy = false;
  let finishShownRound = 0;

  // ---------- Hilfen ----------
  function toast(msg, ms = 2600) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = (ms) => {
    if (ms == null) return '–';
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const norm = (t) => String(t || '').replace(/_/g, ' ').trim().toLowerCase();
  const me = () => S && S.players.find((p) => p.id === playerId);
  const isHost = () => S && S.hostId === playerId;
  const canRoute = () => !!S && (S.hostId === playerId || !!S.settings.openRoute);
  const getName = () => { const n = $('#name').value.trim(); store.set('wr_name', n); return n; };
  const show = (view) => { for (const v of $$('.view')) v.hidden = v.id !== `view-${view}`; };

  const I = (n, cls = '') => `<svg class="ico${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const COLORS = ['#3366cc', '#14866d', '#d73333', '#ac6600', '#6b4ba1', '#0e7490', '#b32424', '#447ff5', '#00af89', '#c2185b'];
  function colorOf(p) {
    let h = 0;
    for (const c of (p.fcode || p.id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return COLORS[h % COLORS.length];
  }
  function avatar(p) {
    const initial = (p.name.trim()[0] || '?').toUpperCase();
    return `<span class="avatar" style="background:${colorOf(p)}">${esc(initial)}</span>`;
  }

  // ---------- Wikipedia ----------
  // Jeder spielt Wikipedia in seiner eigenen Sprache
  const LANGS = ['de', 'en'];
  const myWL = () => { const l = store.get('wr_wlang'); return LANGS.includes(l) ? l : 'de'; };
  // Sprache, in der ich gerade spiele / die Lobby-Vorschau sehe
  function lang() {
    const m = S && me();
    if (S && S.status !== 'lobby' && m && m.plang) return m.plang;
    const st = S && S.settings, my = myWL();
    if (st && st.start && st.target) {
      if (st.start[my] && st.target[my]) return my;
      const l = LANGS.find((x) => st.start[x] && st.target[x]);
      if (l) return l;
    }
    return my;
  }
  // Titel eines Start-/Zielartikels in der passenden Sprache
  const T = (o) => (!o ? '' : o[lang()] || o[myWL()] || o.de || o.en || '');
  const LANG_NAME = { de: 'Deutsch', en: 'Englisch' };
  const api = (params, l = lang()) => {
    const u = new URL(`https://${l}.wikipedia.org/w/api.php`);
    Object.entries({ format: 'json', formatversion: 2, origin: '*', ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
    return fetch(u, { headers: { 'Api-User-Agent': 'Wikirace-Party-Game/1.0' } }).then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  };

  const cache = new Map();
  async function fetchArticle(title) {
    const key = lang() + '|' + norm(title);
    if (cache.has(key)) return cache.get(key);
    const d = await api({ action: 'parse', page: title, prop: 'text|displaytitle|properties', redirects: 1, disableeditsection: 1, disablelimitreport: 1, useskin: 'vector-2022' });
    if (d.error) throw new Error(d.error.info || 'Artikel nicht gefunden');
    const props = d.parse.properties || {};
    const q = Array.isArray(props) ? (props.find((x) => x.name === 'wikibase_item') || {})['*'] : props.wikibase_item;
    const res = { title: d.parse.title, displaytitle: d.parse.displaytitle, html: d.parse.text, q: q || null };
    cache.set(key, res);
    cache.set(lang() + '|' + norm(res.title), res);
    return res;
  }

  async function resolveTitle(title, l = lang()) {
    const d = await api({ action: 'query', titles: title, redirects: 1, prop: 'pageprops', ppprop: 'disambiguation' }, l);
    const p = d.query && d.query.pages && d.query.pages[0];
    if (!p || p.missing || p.invalid || p.ns !== 0) return null;
    if (p.pageprops && 'disambiguation' in p.pageprops) return null;
    return p.title;
  }

  // Artikel in der eigenen Sprache → sprachunabhängiger Eintrag { q, de, en }
  async function routeObj(title, l) {
    const other = l === 'de' ? 'en' : 'de';
    const d = await api({ action: 'query', titles: title, redirects: 1, prop: 'pageprops|langlinks', ppprop: 'wikibase_item', lllang: other }, l);
    const p = d.query.pages[0];
    return { q: (p.pageprops && p.pageprops.wikibase_item) || null, [l]: p.title, [other]: p.langlinks && p.langlinks[0] ? p.langlinks[0].title : null };
  }

  const infoCache = new Map();
  function articleInfo(title, l = lang()) {
    const key = l + '|' + title;
    if (!infoCache.has(key)) {
      infoCache.set(key, api({ action: 'query', titles: title, redirects: 1, prop: 'extracts|pageimages', exintro: 1, explaintext: 1, exsentences: 3, pithumbsize: 400 }, l)
        .then((d) => d.query.pages[0])
        .catch(() => { infoCache.delete(key); return null; }));
    }
    return infoCache.get(key);
  }

  const NAMESPACES = /^(datei|file|bild|image|kategorie|category|hilfe|help|wikipedia|wp|spezial|special|portal|vorlage|template|benutzer|benutzerin|user|diskussion|talk|mediawiki|modul|module|draft|entwurf|wikt|wiktionary|commons|s|q|n|b|v|voy|species|meta|mw|de|en|[a-z ]+[ -](diskussion|talk))$/i;

  function linkTitle(a) {
    const href = a.getAttribute('href') || '';
    if (a.classList.contains('new')) return null;             // roter Link
    let path;
    const abs = href.match(/^(?:https?:)?\/\/([a-z-]+)\.wikipedia\.org\/wiki\/(.*)$/i);
    if (href.startsWith('/wiki/')) path = href.slice(6);
    else if (href.startsWith('./')) path = href.slice(2);
    else if (abs && abs[1].toLowerCase() === lang()) path = abs[2];
    else return null;                                         // extern, Bearbeiten, andere Sprache …
    let t = path.split('#')[0].split('?')[0];
    try { t = decodeURIComponent(t); } catch { return null; }
    t = t.replace(/_/g, ' ').trim();
    if (!t) return null;
    const i = t.indexOf(':');
    if (i > 0 && NAMESPACES.test(t.slice(0, i).trim())) return null;
    return t;
  }

  // ---------- Hell / Dunkel ----------
  const theme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const themeClass = () => (theme() === 'dark' ? 'skin-theme-clientpref-night' : 'skin-theme-clientpref-day');
  const ICON_SUN = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/></svg>';
  const ICON_MOON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 14.6A8.4 8.4 0 0 1 9.4 3.8a8.4 8.4 0 1 0 10.8 10.8z"/></svg>';
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    store.set('wr_theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === 'dark' ? '#101418' : '#ffffff';
    for (const b of $$('.theme-btn')) {
      const icon = t === 'dark' ? ICON_SUN : ICON_MOON;
      b.innerHTML = b.classList.contains('theme-menu') ? `${icon}<span>${t === 'dark' ? 'Heller Modus' : 'Dunkler Modus'}</span>` : icon;
      b.setAttribute('aria-label', t === 'dark' ? 'Heller Modus' : 'Dunkler Modus');
      b.title = t === 'dark' ? 'Heller Modus' : 'Dunkler Modus';
    }
    const fd = document.getElementById('wiki-frame').contentDocument;
    if (fd && fd.documentElement) {
      fd.documentElement.classList.toggle('skin-theme-clientpref-day', t !== 'dark');
      fd.documentElement.classList.toggle('skin-theme-clientpref-night', t === 'dark');
    }
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('.theme-btn')) applyTheme(theme() === 'dark' ? 'light' : 'dark');
  });
  applyTheme(theme());

  // ---------- Kein Zoomen (Pinch, Strg+Mausrad, Strg +/-) ----------
  // Nur senkrecht scrollen – und nur dort, wo es wirklich etwas zu scrollen gibt.
  // Verhindert seitliches Verschieben und das Nachfedern der Seite am Rand (iOS).
  function lockTouch(doc) {
    const win = doc.defaultView;
    let sx = 0, sy = 0;
    const scrollable = (el, axis) => {
      const cs = win.getComputedStyle(el);
      return axis === 'y'
        ? /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1
        : /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    };
    doc.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }
    }, { passive: true });
    doc.addEventListener('touchmove', (e) => {
      if (e.touches.length > 1) return e.preventDefault();
      const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
      const axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      let el = e.target.nodeType === 1 ? e.target : e.target.parentElement;
      for (; el; el = el.parentElement) {
        if (!scrollable(el, axis)) continue;
        if (axis === 'x') return; // z. B. die Weg-Leiste im Spiel
        const top = el.scrollTop <= 0, bottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
        if ((top && dy > 0) || (bottom && dy < 0)) e.preventDefault();
        return;
      }
      const se = doc.scrollingElement;
      if (axis === 'y' && se && se.scrollHeight > se.clientHeight + 1 && win.getComputedStyle(doc.body).position !== 'fixed') {
        const top = se.scrollTop <= 0, bottom = se.scrollTop + se.clientHeight >= se.scrollHeight - 1;
        if ((top && dy > 0) || (bottom && dy < 0)) e.preventDefault();
        return;
      }
      e.preventDefault();
    }, { passive: false });
  }

  function noZoom(doc) {
    lockTouch(doc);
    doc.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    doc.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0', 'Add', 'Subtract'].includes(e.key)) e.preventDefault();
    });
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) doc.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
    let lastTouch = 0;
    doc.addEventListener('touchend', (e) => { // Doppeltippen-Zoom verhindern
      const t = Date.now();
      if (t - lastTouch < 300 && !e.target.closest('a, button, input')) e.preventDefault();
      lastTouch = t;
    }, { passive: false });
  }
  noZoom(document);

  // ---------- Artikel-Rahmen im Original-Wikipedia-Design ----------
  const TEXT = {
    de: { toc: 'Inhalt', top: '(Anfang)', hide: 'verbergen', tocBtn: 'Inhaltsverzeichnis', sub: 'Aus Wikipedia, der freien Enzyklopädie', art: 'Artikel', talk: 'Diskussion', read: 'Lesen', edit: 'Bearbeiten', hist: 'Versionsgeschichte',
      foot: 'Der Text ist unter der Lizenz <a data-allow href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">„Creative-Commons Namensnennung – Weitergabe unter gleichen Bedingungen“</a> verfügbar. Autoren siehe Versionsgeschichte des Artikels auf Wikipedia.' },
    en: { toc: 'Contents', top: '(Top)', hide: 'hide', tocBtn: 'Table of contents', sub: 'From Wikipedia, the free encyclopedia', art: 'Article', talk: 'Talk', read: 'Read', edit: 'Edit', hist: 'View history',
      foot: 'Text is available under the <a data-allow href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">Creative Commons Attribution-ShareAlike License 4.0</a>. Authors: see the article history on Wikipedia.' },
  };
  const WIKI_MODULES = 'ext.cite.styles|ext.kartographer.style|ext.wikimediamessages.styles|mediawiki.page.gallery.styles|site.styles|skins.vector.styles|wikibase.client.init';
  const FRAME_CSS = `
    html, body { background: var(--background-color-base, #fff); overscroll-behavior: none; max-width: 100%; -webkit-text-size-adjust: 100%; }
    html { overflow-x: hidden; overflow-y: auto; }
    body { overflow: visible !important; }
    body { -webkit-tap-highlight-color: transparent; }
    a, img { -webkit-touch-callout: none; -webkit-user-drag: none; }
    html, body, body * { touch-action: pan-y; }
    .mw-parser-output { overflow-x: hidden; }
    .mw-parser-output table, .mw-parser-output img, .mw-parser-output figure, .mw-parser-output .thumbinner { max-width: 100% !important; }
    .mw-parser-output img { height: auto; }
    .mw-parser-output pre { white-space: pre-wrap; overflow-wrap: anywhere; }
    .mw-page-container { padding: 0 24px; min-width: 0; max-width: 1260px; margin: 0 auto; }
    .mw-page-container-inner { display: block; }
    .mw-content-container { max-width: 960px; margin: 0 auto; }
    .vector-page-titlebar { padding-top: 14px; }
    #siteSub { display: block; margin-top: 8px; font-size: 0.8125rem; color: var(--color-subtle, #54595d); }
    .wr-toolbar { display: flex; justify-content: space-between; border-bottom: 1px solid var(--border-color-base, #a2a9b1); margin: 0 0 4px; font-size: .875rem; }
    .wr-toolbar span { display: inline-block; padding: 6px 2px 5px; margin-right: 14px; color: var(--color-progressive, #36c); }
    .wr-toolbar span.sel { color: var(--color-base, #202122); border-bottom: 2px solid var(--color-base, #202122); margin-bottom: -1px; }
    .wr-toolbar span.off { color: var(--color-disabled, #a2a9b1); }
    a.wr-dead, a.wr-dead:visited, a.wr-dead:hover { color: inherit !important; text-decoration: none !important; cursor: default; background: none !important; }
    a.wr-dead.new { color: var(--color-destructive, #d73333) !important; }
    a.wr-link { cursor: pointer; }
    .wr-hit { background: var(--background-color-success-subtle, #dff2eb) !important; border-radius: 2px; outline: 2px solid var(--border-color-success, #099979); }
    /* Dunkelmodus: Tabellen/Infoboxen mit fest eingebauten hellen Farben lesbar machen */
    html.skin-theme-clientpref-night .mw-parser-output table,
    html.skin-theme-clientpref-night .mw-parser-output .infobox,
    html.skin-theme-clientpref-night .mw-parser-output [style*="background"]:not(img):not(span),
    html.skin-theme-clientpref-night .mw-parser-output td,
    html.skin-theme-clientpref-night .mw-parser-output th {
      background-color: #1b1f24 !important; color: #eaecf0 !important; border-color: #3a3f45 !important;
    }
    html.skin-theme-clientpref-night .mw-parser-output th,
    html.skin-theme-clientpref-night .mw-parser-output tr[style*="background"] > *,
    html.skin-theme-clientpref-night .mw-parser-output td[style*="background"],
    html.skin-theme-clientpref-night .mw-parser-output th[style*="background"] { background-color: #27292d !important; }
    html.skin-theme-clientpref-night .mw-parser-output [style*="color:"]:not(a) { color: inherit !important; }
    html.skin-theme-clientpref-night .mw-parser-output img { background: transparent; }
    .wr-foot { margin: 40px 0 28px; padding-top: 12px; border-top: 1px solid var(--border-color-subtle, #c8ccd1); font-size: .75rem; color: var(--color-subtle, #54595d); }
    .wr-scroll { overflow-x: auto; max-width: 100%; }
    /* Live-Anzeige der Mitspieler */
    #mw-content-text { position: relative; }
    #wr-presence { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 5; pointer-events: none; }
    .wr-mark { position: absolute; left: -14px; transition: top .45s ease, opacity .3s; }
    .wr-mark .bar { position: absolute; left: 0; top: 0; width: 4px; height: 26px; border-radius: 2px; background: var(--c); box-shadow: 0 0 0 2px var(--background-color-base, #fff); }
    .wr-mark .tag {
      position: absolute; left: 0; top: -19px; white-space: nowrap; color: #fff; background: var(--c);
      font: 700 11px/1 -apple-system, 'Segoe UI', Roboto, sans-serif; padding: 3px 7px; border-radius: 4px 4px 4px 0;
      box-shadow: 0 1px 4px rgba(0,0,0,.25);
    }
    .wr-here { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0 0; font-size: 12px; color: var(--color-subtle, #54595d); }
    .wr-here:empty { display: none; }
    .wr-here .p { display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px 2px 3px; border-radius: 99px; background: var(--background-color-interactive-subtle, #f8f9fa); border: 1px solid var(--border-color-subtle, #c8ccd1); color: var(--color-base, #202122); font-weight: 600; }
    .wr-here .p.jump { cursor: pointer; }
    .wr-here .p.jump:hover { border-color: var(--c); }
    .wr-here .dot { width: 16px; height: 16px; border-radius: 50%; background: var(--c); color: #fff; font-size: 10px; display: grid; place-items: center; }
    @media (max-width: 720px) { .wr-mark { left: -11px; } }
    /* Inhaltsverzeichnis wie in Vector 2022 */
    .wr-layout { display: block; }
    .wr-layout > .mw-content-container { grid-area: auto !important; grid-column: auto !important; grid-row: auto !important; min-width: 0; }
    .vector-page-titlebar { display: block !important; }
    .mw-body { display: block !important; }
    html.wr-has-toc.wr-toc-pinned .wr-layout { display: grid; grid-template-columns: 216px minmax(0, 1fr); column-gap: 32px; }
    .wr-toc { display: none; font-size: .875rem; }
    html.wr-has-toc.wr-toc-pinned .wr-toc {
      display: block; position: sticky; top: 0; align-self: start; max-height: 100vh; overflow-y: auto;
      padding: 22px 6px 28px 0; scrollbar-width: thin; overscroll-behavior: contain;
    }
    html.wr-toc-open .wr-toc {
      display: block; position: fixed; top: 0; left: 0; bottom: 0; width: min(320px, 86vw); z-index: 101;
      background: var(--background-color-base, #fff); color: var(--color-base, #202122);
      box-shadow: 0 0 28px rgba(0,0,0,.28); padding: 18px 16px 28px; overflow-y: auto; overscroll-behavior: contain;
    }
    .wr-backdrop { display: none; }
    html.wr-toc-open .wr-backdrop { display: block; position: fixed; inset: 0; z-index: 100; background: rgba(0,0,0,.35); }
    .wr-toc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 6px; margin-bottom: 6px; border-bottom: 1px solid var(--border-color-subtle, #c8ccd1); }
    .wr-toc-title { font-weight: 700; }
    .wr-toc-close {
      font: inherit; font-size: .8125rem; color: var(--color-base, #202122); background: var(--background-color-interactive-subtle, #f8f9fa);
      border: 1px solid var(--border-color-base, #a2a9b1); border-radius: 2px; padding: 1px 8px; cursor: pointer;
    }
    .wr-toc-list, .wr-toc-list ul { list-style: none; margin: 0; padding: 0; }
    .wr-toc-list li { margin: 0; }
    .wr-toc-list ul { display: none; padding-left: 14px; }
    .wr-toc-list li.expanded > ul { display: block; }
    .wr-toc-row { display: flex; align-items: flex-start; }
    .wr-toc-toggle {
      flex: none; width: 18px; height: 26px; margin-left: -18px; padding: 0; border: 0; background: none; cursor: pointer;
      color: var(--color-subtle, #54595d); font-size: 10px; line-height: 26px; transition: transform .15s;
    }
    .wr-toc-list li.expanded > .wr-toc-row .wr-toc-toggle { transform: rotate(90deg); }
    .wr-toc-list { padding-left: 18px; }
    .wr-toc-link { display: block; padding: 4px 0; line-height: 1.35; color: var(--color-progressive, #36c) !important; text-decoration: none !important; }
    .wr-toc-link:hover { text-decoration: underline !important; }
    .wr-toc-list li.active > .wr-toc-row .wr-toc-link { color: var(--color-base, #202122) !important; font-weight: 700; }
    .wr-titlerow { display: flex; align-items: center; gap: 6px; width: 100%; }
    .wr-titlerow .firstHeading { flex: 1; min-width: 0; text-align: left; margin: 0; }
    .wr-toc-btn {
      display: none; flex: none; width: 34px; height: 34px; align-items: center; justify-content: center; padding: 0; cursor: pointer;
      border: 1px solid transparent; border-radius: 2px; background: none; color: var(--color-base, #202122);
    }
    .wr-toc-btn:hover { background: var(--background-color-interactive-subtle, #eaecf0); }
    .wr-toc-btn svg { width: 20px; height: 20px; fill: currentColor; }
    html.wr-has-toc:not(.wr-toc-pinned) .wr-toc-btn { display: inline-flex; }
    @media (max-width: 720px) {
      .mw-page-container { padding: 0 14px; }
      .wr-toolbar span.off { display: none; }
      .mw-parser-output .infobox, .mw-parser-output table.float-right, .mw-parser-output .float-right,
      .mw-parser-output figure, .mw-parser-output .thumb, .mw-parser-output .tright, .mw-parser-output .infobox_v2,
      .mw-parser-output table[style*="float:right"], .mw-parser-output table[style*="float: right"] {
        float: none !important; clear: both !important; margin: 12px auto !important; max-width: 100% !important;
      }
      .mw-parser-output .infobox, .mw-parser-output table[style*="float"] { width: 100% !important; }
      .mw-parser-output img { max-width: 100%; height: auto; }
      .firstHeading { font-size: 1.75rem; }
      .mw-parser-output table { width: auto !important; }
      .mw-parser-output td, .mw-parser-output th { overflow-wrap: anywhere; }
    }`;

  const frame = $('#wiki-frame');
  let frameLang = null;
  let frameReady = null;

  function frameShell(l) {
    const t = TEXT[l] || TEXT.de;
    const css = `https://${l}.wikipedia.org/w/load.php?lang=${l}&modules=${encodeURIComponent(WIKI_MODULES)}&only=styles&skin=vector-2022`;
    return `<!doctype html>
<html class="client-js vector-feature-limited-width-clientpref-1 vector-feature-limited-width-content-enabled vector-toc-not-available ${themeClass()}" lang="${l}" dir="ltr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<base href="https://${l}.wikipedia.org/wiki/">
<link rel="stylesheet" href="${css}"><style>${FRAME_CSS}</style></head>
<body class="skin-vector skin-vector-search-vue mediawiki ltr sitedir-ltr mw-hide-empty-elt ns-0 ns-subject skin-vector-2022 action-view">
<div class="mw-page-container"><div class="mw-page-container-inner"><div class="wr-layout">
<div class="wr-backdrop" data-toc-close></div>
<nav id="wr-toc" class="wr-toc" aria-label="${t.toc}">
  <div class="wr-toc-head"><span class="wr-toc-title">${t.toc}</span><button type="button" class="wr-toc-close" data-toc-close>${t.hide}</button></div>
  <ul id="wr-toc-list" class="wr-toc-list"></ul>
</nav>
<div class="mw-content-container">
<main id="content" class="mw-body">
  <header class="mw-body-header vector-page-titlebar"><div class="wr-titlerow">
    <button type="button" class="wr-toc-btn" data-toc-open title="${t.tocBtn}" aria-label="${t.tocBtn}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1 3h3v2H1zm5 0h13v2H6zM1 9h3v2H1zm5 0h13v2H6zm-5 6h3v2H1zm5 0h13v2H6z"/></svg></button>
    <h1 id="firstHeading" class="firstHeading mw-first-heading"></h1></div></header>
  <div class="wr-toolbar"><div><span class="sel">${t.art}</span><span class="off">${t.talk}</span></div><div><span class="sel">${t.read}</span><span class="off">${t.edit}</span><span class="off">${t.hist}</span></div></div>
  <div id="bodyContent" class="vector-body">
    <div id="siteSub" class="noprint">${t.sub}</div>
    <div id="wr-here" class="wr-here"></div>
    <div id="mw-content-text" class="mw-body-content"></div>
  </div>
  <footer class="wr-foot">${t.foot}</footer>
</main></div></div></div></div></body></html>`;
  }

  function ensureFrame(l) {
    if (frameLang === l && frameReady) return frameReady;
    frameLang = l;
    frameReady = new Promise((resolve) => {
      frame.onload = () => {
        const doc = frame.contentDocument;
        doc.addEventListener('click', onFrameClick, true);
        doc.addEventListener('auxclick', (e) => e.preventDefault(), true);
        noZoom(doc);
        frame.contentWindow.addEventListener('scroll', () => { requestAnimationFrame(updateTocActive); sendPos(); }, { passive: true });
        frame.contentWindow.addEventListener('resize', () => renderPresence());
        frame.contentWindow.addEventListener('resize', () => layoutToc(doc));
        resolve(doc);
      };
      frame.srcdoc = frameShell(l);
    });
    return frameReady;
  }

  async function renderArticle(art) {
    const doc = await ensureFrame(lang());
    // Erst in einem <template> aufbereiten (lädt noch keine Bilder), dann einsetzen
    const tpl = doc.createElement('template');
    tpl.innerHTML = art.html;
    const box = tpl.content;
    box.querySelectorAll('.mw-editsection, script, .mw-empty-elt').forEach((n) => n.remove());
    for (const a of box.querySelectorAll('a')) {
      const href = a.getAttribute('href') || '';
      if (href.startsWith('#')) continue;                  // Fußnoten & Abschnitte
      const t = linkTitle(a);
      if (t) { a.dataset.wr = t; a.classList.add('wr-link'); }
      else a.classList.add('wr-dead');
      a.removeAttribute('title');
    }
    for (const img of box.querySelectorAll('img')) { img.loading = 'lazy'; img.decoding = 'async'; }
    doc.getElementById('mw-content-text').replaceChildren(box);
    const h1 = doc.getElementById('firstHeading');
    h1.innerHTML = art.displaytitle && !/<(script|a)\b/i.test(art.displaytitle) ? art.displaytitle : esc(art.title);
    doc.title = art.title;
    buildToc(doc);
    buildBlocks(doc);
    others.clear();
    renderPresence();
    doc.documentElement.classList.remove('wr-toc-open');
    doc.scrollingElement.scrollTop = 0;
    doc.body.scrollTop = 0;
  }

  // ---------- Live: wo lesen die anderen gerade? ----------
  // Position = Nummer des Textblocks (Absatz, Überschrift, Liste …) + Anteil darin.
  // Bei gleichem Artikel in gleicher Sprache ist die Blockreihenfolge überall gleich – auch bei anderer Bildschirmbreite.
  let blocks = [];
  const others = new Map();   // id -> { name, fcode, lang, title, block, frac, t }
  const liveOn = () => S && S.status === 'playing' && S.settings.live;

  function buildBlocks(doc) {
    const c = doc.getElementById('mw-content-text');
    blocks = [...c.querySelectorAll('p, h2, h3, h4, li, figure, table, dl, blockquote, pre')]
      .filter((el) => !el.parentElement.closest('table, li, figure, dl, blockquote, .navbox'));
    let layer = doc.getElementById('wr-presence');
    if (!layer) { layer = doc.createElement('div'); layer.id = 'wr-presence'; }
    c.prepend(layer);
  }

  function myPos() {
    const win = frame.contentWindow;
    if (!win || !blocks.length) return null;
    const line = win.innerHeight * 0.33;
    let i = 0;
    for (let k = 0; k < blocks.length; k++) {
      const r = blocks[k].getBoundingClientRect();
      if (r.height === 0) continue;
      if (r.top <= line) i = k; else break;
    }
    const r = blocks[i].getBoundingClientRect();
    return { block: i, frac: r.height ? Math.min(1, Math.max(0, (line - r.top) / r.height)) : 0 };
  }

  let lastPosSent = 0, posTimer = null;
  function sendPos(force) {
    if (!liveOn()) return;
    const now = Date.now();
    if (!force && now - lastPosSent < 400) {
      clearTimeout(posTimer);
      posTimer = setTimeout(() => sendPos(true), 420);
      return;
    }
    const pos = myPos();
    if (!pos) return;
    lastPosSent = now;
    socket.emit('pos', pos);
  }

  function renderPresence() {
    const doc = frame.contentDocument;
    if (!doc) return;
    const layer = doc.getElementById('wr-presence');
    const here = doc.getElementById('wr-here');
    if (!layer || !here) return;
    const now = Date.now();
    for (const [id, o] of others) if (now - o.t > 15000) others.delete(id);   // kein Lebenszeichen mehr
    const myLang = lang();
    const list = liveOn() ? [...others.entries()] : [];
    // Leiste oben: wer ist auch hier?
    here.innerHTML = list.length ? '<span>Auch hier:</span>' + list.map(([id, o]) => {
      const c = colorOf({ id, fcode: o.fcode });
      const other = o.lang && o.lang !== myLang ? ` (${o.lang.toUpperCase()})` : '';
      const jump = o.lang === myLang && norm(o.title) === norm(currentTitle) && o.block != null;
      return `<span class="p${jump ? ' jump' : ''}" ${jump ? `data-jump="${esc(id)}" title="Zu ${esc(o.name)} springen"` : ''} style="--c:${c}"><span class="dot">${esc((o.name[0] || '?').toUpperCase())}</span>${esc(o.name)}${other}</span>`;
    }).join('') : '';
    // Markierungen am Textrand (nur gleiche Sprache, gleicher Titel)
    const lr = layer.getBoundingClientRect();
    const marks = [];
    for (const [id, o] of list) {
      if (o.lang !== myLang || norm(o.title) !== norm(currentTitle) || o.block == null || !blocks[o.block]) continue;
      const r = blocks[o.block].getBoundingClientRect();
      marks.push({ id, o, top: r.top - lr.top + o.frac * r.height });
    }
    marks.sort((a, b) => a.top - b.top);
    let prev = -1e9, shift = 0;
    const keep = new Set();
    for (const m of marks) {
      shift = m.top - prev < 24 ? shift + 1 : 0;   // dicht beieinander: Schilder nebeneinander statt übereinander
      prev = m.top;
      let el = layer.querySelector(`[data-id="${CSS.escape(m.id)}"]`);
      if (!el) {
        el = doc.createElement('div');
        el.className = 'wr-mark'; el.dataset.id = m.id;
        el.innerHTML = '<span class="bar"></span><span class="tag"></span>';
        layer.appendChild(el);
      }
      el.style.setProperty('--c', colorOf({ id: m.id, fcode: m.o.fcode }));
      el.querySelector('.tag').textContent = m.o.name;
      el.style.top = `${Math.round(m.top)}px`;
      el.querySelector('.tag').style.marginLeft = `${shift * 4}px`;
      el.style.zIndex = String(10 + shift);
      el.querySelector('.tag').style.transform = `translateX(${shift * 100}%)`;
      keep.add(m.id);
    }
    for (const el of [...layer.children]) if (!keep.has(el.dataset.id)) el.remove();
  }

  // ---------- Schwierigkeit einer Route ----------
  // Schaut ins Link-Netz von Wikipedia: Links vom Start, Links zum Ziel (auch über Weiterleitungen)
  // und – wenn nötig – eine Stufe dazwischen. Daraus: kürzester Weg, Anzahl Wege, Stufe 1–5.
  const diffCache = new Map();
  async function fetchPaged(params, l, pick, maxPages) {
    let items = [], cont = {}, complete = false;
    for (let i = 0; i < maxPages; i++) {
      const d = await api({ ...params, ...cont }, l);
      items.push(...pick(d));
      if (!d.continue) { complete = true; break; }
      cont = d.continue;
    }
    return { items, complete };
  }

  async function computeDifficulty(start, target, l, stage = () => {}) {
    stage('Links im Startartikel lesen');
    const out = await fetchPaged({ action: 'query', titles: start, prop: 'links', plnamespace: 0, pllimit: 'max', redirects: 1 }, l,
      (d) => ((d.query && d.query.pages && d.query.pages[0] && d.query.pages[0].links) || []).map((x) => x.title), 4);
    // Wer verlinkt das Ziel? (direkt oder über eine Weiterleitung)
    stage('Wer verlinkt das Ziel?');
    const redirects = new Set();
    const inb = await fetchPaged({ action: 'query', list: 'backlinks', bltitle: target, blnamespace: 0, bllimit: 'max', blredirect: 1, redirects: 1 }, l,
      (d) => ((d.query && d.query.backlinks) || []).flatMap((b) => {
        if (b.redirect) { redirects.add(b.title); return (b.redirlinks || []).map((x) => x.title); }
        return [b.title];
      }), 4);
    const outSet = new Set(out.items), inSet = new Set(inb.items);
    const base = { inbound: inSet.size, inboundMore: !inb.complete };
    if (outSet.has(target) || [...redirects].some((r) => outSet.has(r))) return { ...base, d: 1, ways: 1, path: [start, target] };
    const two = out.items.filter((t) => inSet.has(t) && t !== start);
    if (two.length) return { ...base, d: 2, ways: two.length, waysMore: !out.complete || !inb.complete, path: [start, two[0], target] };
    // Eine Stufe tiefer: führt ein Artikel vom Start zu einem, der das Ziel verlinkt?
    stage('Wege dazwischen suchen');
    const sample = inb.items.slice(0, 150);
    let pairs = 0, example = null;
    for (let i = 0; i < sample.length && !(pairs > 25); i += 50) {
      const chunk = sample.slice(i, i + 50);
      let cont = {};
      for (let b = 0; b < 2; b++) {
        const d = await api({ action: 'query', generator: 'links', titles: start, gplnamespace: 0, gpllimit: 'max',
          prop: 'links', pltitles: chunk.join('|'), pllimit: 'max', redirects: 1, ...cont }, l);
        for (const p of (d.query && d.query.pages) || []) {
          for (const lk of p.links || []) { pairs++; if (!example) example = [start, p.title, lk.title, target]; }
        }
        if (!d.continue || !d.continue.gplcontinue) break;
        cont = { gplcontinue: d.continue.gplcontinue };
      }
    }
    if (pairs) return { ...base, d: 3, ways: pairs, waysMore: true, path: example };
    return { ...base, d: 4, ways: 0, path: null };
  }

  const LEVELS = [null,
    { label: 'Sehr leicht', c: '#14866d' }, { label: 'Leicht', c: '#4caf50' }, { label: 'Mittel', c: '#e8b100' },
    { label: 'Schwer', c: '#ef6c00' }, { label: 'Sehr schwer', c: '#d73333' }];
  // Geschätzte Klicks, die Spieler wirklich brauchen (man findet selten den kürzesten Weg)
  function estClicks(r) {
    let e = r.d === 1 ? 1 : r.d === 2 ? (r.ways >= 8 ? 2 : 3) : r.d === 3 ? (r.ways >= 10 ? 5 : 6) : 8;
    if (r.d >= 2 && !r.inboundMore && r.inbound < 25) e += r.d >= 4 ? 3 : 2;   // kaum Wege ins Ziel hinein → länger suchen
    return e;
  }
  // Stufe aus den geschätzten Klicks: schwer erst ab etwa 8 Klicks
  function levelOf(r) {
    const e = estClicks(r);
    return e <= 2 ? 1 : e <= 4 ? 2 : e <= 7 ? 3 : e <= 10 ? 4 : 5;
  }
  function routeDifficulty() {
    const st = S && S.settings;
    if (!st || !st.start || !st.target) return null;
    const l = lang(), s = T(st.start), t = T(st.target);
    if (!s || !t) return null;
    const key = l + '|' + s + '|' + t;
    if (!diffCache.has(key)) {
      const entry = { stage: 'Wikipedia-Links werden durchsucht' };
      entry.promise = computeDifficulty(s, t, l, (txt) => { entry.stage = txt; }).catch(() => { diffCache.delete(key); return null; });
      diffCache.set(key, entry);
    }
    const e = diffCache.get(key);
    return { key, promise: e.promise, entry: e };
  }
  function diffText(r) {
    const plus = r.waysMore ? '+' : '';
    if (r.d === 1) return 'Direkter Link – das Ziel ist mit 1 Klick erreichbar';
    if (r.d === 2) return `Mindestens 2 Klicks · ${r.ways}${plus} ${r.ways === 1 ? 'Weg' : 'Wege'} mit 2 Klicks`;
    if (r.d === 3) return `Mindestens 3 Klicks · ${r.ways}${plus} ${r.ways === 1 ? 'Weg' : 'Wege'} mit 3 Klicks gefunden`;
    return 'Mindestens 4 Klicks – kein kurzer Weg gefunden';
  }
  const estText = (r) => { const e = estClicks(r); return e >= 11 ? 'über 10 Klicks' : `etwa ${e} ${e === 1 ? 'Klick' : 'Klicks'}`; };
  let diffShown = null;
  function renderDifficulty() {
    const box = $('#route-diff');
    const rd = routeDifficulty();
    if (!rd) { box.hidden = true; diffShown = null; return; }
    if (diffShown === rd.key) return;
    diffShown = rd.key;
    box.hidden = false;
    box.className = 'route-diff calc';
    box.style.removeProperty('--c');
    box.innerHTML = `<div class="rd-meter wave">${[1, 2, 3, 4, 5].map(() => '<i></i>').join('')}</div>
      <div class="rd-label">Schwierigkeit wird berechnet<span class="dots"><b>.</b><b>.</b><b>.</b></span></div>
      <div class="rd-text"><span class="rd-stage">${esc(rd.entry.stage)}</span></div>`;
    // Anzeige, woran gerade gerechnet wird
    const stageEl = box.querySelector('.rd-stage');
    let shownStage = rd.entry.stage;
    const tick = setInterval(() => {
      if (diffShown !== rd.key || !box.contains(stageEl)) return clearInterval(tick);
      if (rd.entry.stage !== shownStage) {
        shownStage = rd.entry.stage;
        stageEl.classList.remove('in'); void stageEl.offsetWidth;
        stageEl.textContent = shownStage; stageEl.classList.add('in');
      }
    }, 150);
    const started = Date.now();
    rd.promise.then(async (r) => {
      clearInterval(tick);
      // kurz stehen lassen, damit die Animation nicht nur aufblitzt
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((res) => setTimeout(res, wait));
      if (diffShown !== rd.key) return;
      if (!r) { box.hidden = true; return; }
      const lv = levelOf(r), L = LEVELS[lv];
      box.className = 'route-diff done';
      box.style.setProperty('--c', L.c);
      box.innerHTML = `<div class="rd-meter" title="Stufe ${lv} von 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= lv ? 'on' : ''}" style="--i:${i}"></i>`).join('')}</div>
        <div class="rd-label" style="color:${L.c}">${L.label}</div>
        <div class="rd-text">Schwierigkeit dieser Route · Details siehst du nach der Runde</div>`;
    });
  }

  // ---------- Inhaltsverzeichnis ----------
  let tocHeads = [];
  const tocHidden = () => store.get('wr_toc_hidden') === '1';

  function layoutToc(doc) {
    const pinned = tocHeads.length > 0 && !tocHidden() && doc.defaultView.innerWidth >= 1000;
    doc.documentElement.classList.toggle('wr-toc-pinned', pinned);
    if (pinned) doc.documentElement.classList.remove('wr-toc-open');
    document.body.classList.toggle('toc-avail', tocHeads.length > 0 && !pinned);
  }

  // Verzeichnis öffnen (Knopf neben der Überschrift oder in der Spielleiste)
  function openToc() {
    const doc = frame.contentDocument;
    if (!doc || !tocHeads.length) return;
    if (doc.defaultView.innerWidth >= 1000 && tocHidden()) { store.set('wr_toc_hidden', null); layoutToc(doc); }
    else doc.documentElement.classList.toggle('wr-toc-open');
    // aktuellen Abschnitt in der Liste sichtbar machen
    const nav = doc.getElementById('wr-toc'), act = doc.querySelector('#wr-toc-list li.active');
    if (nav && act) nav.scrollTop = Math.max(0, act.offsetTop - nav.clientHeight / 3);
  }

  function buildToc(doc) {
    const t = TEXT[lang()] || TEXT.de;
    const content = doc.getElementById('mw-content-text');
    const heads = [...content.querySelectorAll('h2, h3')].filter((h) => !h.closest('table, .navbox, .infobox, .toc, #toc'));
    tocHeads = [];
    const list = doc.getElementById('wr-toc-list');
    list.innerHTML = '';
    const mkItem = (id, text, cls) => {
      const li = doc.createElement('li');
      li.className = cls;
      li.innerHTML = `<div class="wr-toc-row"><a class="wr-toc-link" href="#${encodeURIComponent(id)}" data-toc="${esc(id)}"></a></div>`;
      li.querySelector('a').textContent = text;
      return li;
    };
    list.appendChild(mkItem('', t.top, 'wr-toc-top active'));
    let lastH2 = null;
    heads.forEach((h, i) => {
      const anchor = h.id ? h : h.querySelector('[id]');
      let id = anchor ? anchor.id : '';
      if (!id) { id = 'wr-sec-' + i; h.id = id; }
      const text = h.textContent.replace(/\s+/g, ' ').trim();
      if (!text) return;
      const level = h.tagName === 'H2' ? 2 : 3;
      const li = mkItem(id, text, 'lvl' + level);
      if (level === 2 || !lastH2) {
        list.appendChild(li);
        if (level === 2) lastH2 = li;
      } else {
        let ul = lastH2.querySelector(':scope > ul');
        if (!ul) {
          ul = doc.createElement('ul');
          lastH2.appendChild(ul);
          const btn = doc.createElement('button');
          btn.type = 'button'; btn.className = 'wr-toc-toggle'; btn.dataset.tocToggle = ''; btn.textContent = '▶';
          btn.setAttribute('aria-label', 'Unterabschnitte');
          lastH2.querySelector('.wr-toc-row').prepend(btn);
        }
        ul.appendChild(li);
      }
      tocHeads.push({ id, el: h, li });
    });
    doc.documentElement.classList.toggle('wr-has-toc', tocHeads.length > 0);
    layoutToc(doc);
    updateTocActive();
  }

  function updateTocActive() {
    const doc = frame.contentDocument;
    if (!doc || !tocHeads.length) return;
    let cur = null;
    const line = 40; // Abschnitt gilt als aktiv, sobald seine Überschrift oben angekommen ist
    for (const h of tocHeads) {
      if (h.el.getBoundingClientRect().top <= line) cur = h; else break;
    }
    const list = doc.getElementById('wr-toc-list');
    list.querySelectorAll('li.active').forEach((li) => li.classList.remove('active'));
    const li = cur ? cur.li : list.querySelector('.wr-toc-top');
    li.classList.add('active');
    // Abschnitt mit Unterpunkten aufklappen
    const parent = li.classList.contains('lvl3') ? li.parentElement.closest('li') : li;
    if (parent && parent.querySelector(':scope > ul') && !parent.dataset.userToggled) {
      list.querySelectorAll('li.expanded').forEach((x) => { if (x !== parent && !x.dataset.userToggled) x.classList.remove('expanded'); });
      parent.classList.add('expanded');
    }
  }

  function tocClick(e) {
    const doc = frame.contentDocument;
    const html = doc.documentElement;
    const target = e.target;
    if (target.closest('[data-toc-open]')) { openToc(); return true; }
    if (target.closest('[data-toc-close]')) {
      if (html.classList.contains('wr-toc-open')) html.classList.remove('wr-toc-open');
      else { store.set('wr_toc_hidden', '1'); layoutToc(doc); }
      return true;
    }
    const tg = target.closest('[data-toc-toggle]');
    if (tg) {
      const li = tg.closest('li');
      li.classList.toggle('expanded');
      li.dataset.userToggled = '1';
      return true;
    }
    const link = target.closest('[data-toc]');
    if (link) {
      const id = link.dataset.toc;
      if (!id) { doc.scrollingElement.scrollTop = 0; updateTocActive(); }
      else {
        const el = doc.getElementById(id);
        if (el) {
          // Direkt hinspringen; falls darüber Bilder nachladen und den Text verschieben, nachkorrigieren
          const se = doc.scrollingElement;
          const jump = () => {
            const off = el.getBoundingClientRect().top - 10;
            if (Math.abs(off) > 4) se.scrollTop = Math.max(0, se.scrollTop + off);
            updateTocActive();
          };
          jump();
          [150, 450, 900, 1600].forEach((ms) => setTimeout(jump, ms));
        }
      }
      html.classList.remove('wr-toc-open');
      return true;
    }
    return false;
  }

  async function loadArticle(title) {
    $('#article-loading').hidden = false;
    try {
      const art = await fetchArticle(title);
      await renderArticle(art);
      return art;
    } finally {
      $('#article-loading').hidden = true;
    }
  }

  function onFrameClick(e) {
    const j = e.target.closest('[data-jump]');
    if (j) {
      e.preventDefault();
      const o = others.get(j.dataset.jump), doc = frame.contentDocument;
      if (o && blocks[o.block]) {
        const r = blocks[o.block].getBoundingClientRect();
        doc.scrollingElement.scrollTop += r.top + o.frac * r.height - frame.contentWindow.innerHeight * 0.33;
      }
      return;
    }
    if (e.target.closest('.wr-toc, .wr-toc-btn, .wr-backdrop')) {
      e.preventDefault();
      tocClick(e);
      return;
    }
    const a = e.target.closest('a');
    if (!a) return;
    if (a.hasAttribute('data-allow')) return;            // Lizenz-Link
    const href = a.getAttribute('href') || '';
    e.preventDefault();
    if (href.startsWith('#')) {
      const doc = frame.contentDocument;
      const el = doc.getElementById(decodeURIComponent(href.slice(1)));
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (a.dataset.wr) go(a.dataset.wr);
  }

  function canPlay() {
    const m = me();
    return S && S.status === 'playing' && now() >= S.startedAt && m && !m.finished && !m.gaveUp;
  }

  async function go(title, isBack = false) {
    if (!canPlay() || busy) return;
    if (norm(title) === norm(currentTitle)) return;
    busy = true;
    const round = S.round;
    try {
      const art = await loadArticle(title);
      if (!S || S.round !== round || S.status !== 'playing') return;
      currentTitle = art.title;
      if (!isBack) stack.push(art.title);
      socket.emit('navigate', { title: art.title, q: art.q, round });
      renderTrail();
      setTimeout(() => sendPos(true), 300);
    } catch (e) {
      toast('Artikel konnte nicht geladen werden: ' + e.message);
    } finally {
      busy = false;
    }
  }

  $('#btn-toc').onclick = () => openToc();
  $('#btn-back').onclick = () => {
    if (stack.length < 2) return toast('Du bist schon am Start.');
    if (!canPlay() || busy) return;
    const prev = stack[stack.length - 2];
    stack.pop();
    go(prev, true).then(() => { if (norm(currentTitle) !== norm(prev)) stack.push(prev); });
  };

  function renderTrail() {
    const el = $('#g-path');
    el.innerHTML = stack.map((t, i) => `<span class="step${i === stack.length - 1 ? ' cur' : ''}">${esc(t)}</span>`).join('<span class="sep">›</span>');
    el.scrollLeft = el.scrollWidth;
  }

  // ---------- Vorschau ----------
  async function peek(title, label = 'Ziel') {
    $('#peek-eyebrow').textContent = label;
    $('#peek-title').textContent = title;
    $('#peek-text').textContent = 'Lade …';
    $('#peek-img').hidden = true;
    $('#peek').hidden = false;
    const p = await articleInfo(title);
    if (!p) { $('#peek-text').textContent = 'Vorschau nicht verfügbar.'; return; }
    $('#peek-text').textContent = p.extract || '';
    if (p.thumbnail) { $('#peek-img').src = p.thumbnail.source; $('#peek-img').hidden = false; }
  }
  $('#peek-close').onclick = () => ($('#peek').hidden = true);
  $('#peek').onclick = (e) => { if (e.target.id === 'peek') $('#peek').hidden = true; };
  $('#g-target-btn').onclick = () => S && peek(T(S.settings.target));

  // ---------- Netzwerk ----------
  const socket = window.Net;
  const F = window.Friends;

  // Live-Anzeige: Positionen der anderen empfangen
  socket.on('presence', (d) => {
    if (!d || !d.id || d.id === playerId) return;
    if (d.gone) others.delete(d.id);
    else others.set(d.id, { ...d, t: Date.now() });
    renderPresence();
  });
  // Regelmäßig: Lebenszeichen senden, alte Markierungen entfernen, nachladende Bilder berücksichtigen
  setInterval(() => {
    if (!liveOn()) { if (others.size) { others.clear(); renderPresence(); } return; }
    sendPos(true);
    renderPresence();
  }, 4000);


  socket.on('state', (st) => {
    offset = st.serverNow - Date.now();
    const prevStatus = S && S.status;
    S = st;
    roomCode = st.code;
    store.set('wr_room', roomCode);
    if (new URLSearchParams(location.search).get('room') !== roomCode) history.replaceState(null, '', `?room=${roomCode}`);
    F.setLobby({ code: st.code, status: st.status, players: st.players.length });
    render(prevStatus);
  });
  socket.on('error_msg', (msg) => {
    toast(msg, 4000);
    if (/nicht gefunden|verloren|wiederhergestellt|Vermittlungsserver/.test(msg) && (!S || !/Vermittlungsserver/.test(msg))) leaveLocal();
  });
  socket.on('kicked', () => { leaveLocal(); toast('Du wurdest aus der Lobby entfernt.'); });
  socket.on('closed', () => { leaveLocal(); toast('Der Host hat die Lobby geschlossen.', 4000); });
  socket.on('disconnect', () => toast('Verbindung verloren – verbinde neu …', 4000));

  function leaveLocal() {
    F.setLobby(null);
    S = null; roomCode = null; loadedRound = 0; stack = []; currentTitle = null;
    store.set('wr_room', null);
    history.replaceState(null, '', location.pathname);
    $$('.overlay').forEach((o) => (o.hidden = true));
    show('home');
  }

  // ---------- Startseite ----------
  $('#btn-create').onclick = () => {
    if (!getName()) { $('#name').focus(); return toast('Bitte zuerst einen Namen eingeben.'); }
    toast('Lobby wird erstellt …');
    socket.emit('create_room', { name: getName(), playerId, fcode: F.code(), wlang: myWL() });
  };
  const join = () => {
    const code = $('#join-code').value.trim().toUpperCase();
    if (!getName()) { $('#name').focus(); return toast('Bitte zuerst einen Namen eingeben.'); }
    if (code.length !== 4) { $('#join-code').focus(); return toast('Der Code hat 4 Zeichen.'); }
    roomCode = code;
    toast('Verbinde …');
    socket.emit('join_room', { code, name: getName(), playerId, fcode: F.code(), wlang: myWL() });
  };
  $('#btn-join').onclick = join;
  $('#join-code').onkeydown = (e) => { if (e.key === 'Enter') join(); };
  $('#name').onkeydown = (e) => { if (e.key === 'Enter') ($('#join-code').value ? join() : $('#btn-create').click()); };

  // ---------- Lobby ----------
  const inviteLink = () => `${location.origin}${location.pathname}?room=${roomCode}`;
  async function copyInvite() {
    const link = inviteLink();
    try { await navigator.clipboard.writeText(link); toast('Einladungslink kopiert!'); }
    catch { prompt('Link zum Teilen:', link); }
  }
  $('#btn-copy').onclick = copyInvite;

  // ---------- QR-Code zum Einladen ----------
  function qrSvg(text) {
    const qr = window.qrcode(0, 'M');   // Fehlerkorrektur M – gut lesbar, auch auf Bildschirmen
    qr.addData(text, 'Byte');
    qr.make();
    const n = qr.getModuleCount(), q = 2; // 2 Felder Ruhezone, der Rest kommt vom weißen Kasten
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + q} ${y + q}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * q} ${n + 2 * q}" shape-rendering="crispEdges"><path fill="#202122" d="${d}"/></svg>`;
  }
  $('#btn-qr').onclick = () => {
    if (!roomCode) return;
    if (!window.qrcode) return toast('QR-Code wird noch geladen – gleich nochmal versuchen.');
    $('#qr-box').innerHTML = qrSvg(inviteLink());
    $('#qr-code-text').textContent = roomCode;
    $('#qr-share').hidden = !navigator.share;
    $('.qr-actions').classList.toggle('single', !navigator.share);
    $('#qr-pop').hidden = false;
  };
  $('#qr-close').onclick = () => ($('#qr-pop').hidden = true);
  $('#qr-pop').onclick = (e) => { if (e.target.id === 'qr-pop') $('#qr-pop').hidden = true; };
  $('#qr-copy').onclick = copyInvite;
  $('#qr-share').onclick = async () => {
    try { await navigator.share({ title: 'Wikirace', text: `Komm in meine Wikirace-Lobby! Code: ${roomCode}`, url: inviteLink() }); }
    catch (err) { if (!err || err.name !== 'AbortError') copyInvite(); }
  };
  $('#btn-leave').onclick = () => {
    if (isHost() && S.players.length > 1 && !confirm('Wenn du als Host gehst, wird die Lobby für alle geschlossen. Trotzdem verlassen?')) return;
    socket.emit('leave'); leaveLocal();
  };

  for (const [id, key] of [['#set-mode', 'mode'], ['#set-time', 'timeLimit']]) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !isHost()) return;
      socket.emit('update_settings', { [key]: key === 'timeLimit' ? Number(b.dataset.v) : b.dataset.v });
    });
  }

  async function setArticle(which, raw) {
    raw = raw.trim();
    if (!raw || !canRoute()) return;
    const input = $(which === 'start' ? '#in-start' : '#in-target');
    input.disabled = true;
    try {
      const my = myWL();
      const t = await resolveTitle(raw, my);
      if (!t) toast(`„${raw}“ gibt es nicht (oder ist eine Begriffsklärung).`);
      else {
        const obj = await routeObj(t, my);
        socket.emit('update_settings', { [which]: obj });
        input.value = ''; input.blur();
        const other = LANGS.find((l) => !obj[l]);
        if (other) toast(`„${t}“ gibt es nicht auf ${LANG_NAME[other]} – wer ${LANG_NAME[other]} spielt, spielt diese Runde auf ${LANG_NAME[my]}.`, 5000);
      }
    } catch { toast('Wikipedia nicht erreichbar.'); }
    input.disabled = false;
  }

  function suggest(input, list) {
    let timer;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) return;
      timer = setTimeout(async () => {
        try {
          const d = await api({ action: 'opensearch', search: q, limit: 8, namespace: 0 }, myWL());
          list.innerHTML = (d[1] || []).map((t) => `<option value="${esc(t)}">`).join('');
        } catch {}
      }, 200);
    });
  }
  for (const w of ['start', 'target']) {
    const input = $(`#in-${w}`);
    suggest(input, $(`#dl-${w}`));
    input.addEventListener('change', () => setArticle(w, input.value));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') setArticle(w, input.value); });
  }

  // ---------- Zufall mit Gedächtnis ----------
  const CAT_KEYS = ['music', 'film', 'companies', 'stars', 'places', 'politics', 'general'];
  const curCats = () => (S && Array.isArray(S.settings.cats) && S.settings.cats.length ? S.settings.cats : CAT_KEYS);
  function catPool(cats) {
    const A = window.ARTICLES || {};
    return [...new Set(cats.flatMap((k) => A[k] || []))];
  }
  // Gesperrt = in dieser Lobby oder auf diesem Gerät gesperrt
  const localBlocked = () => { try { return JSON.parse(localStorage.getItem('wr_blocked') || '[]'); } catch { return []; } };
  function isBlocked(o) {
    const keys = typeof o === 'string' ? ['de:' + o] : [o.q, o.de && 'de:' + o.de, o.en && 'en:' + o.en].filter(Boolean);
    const all = new Set([...(S && S.blocked ? S.blocked : []), ...localBlocked()]);
    return keys.some((k) => all.has(k));
  }
  // Gespielt = in dieser Lobby (vom Host gemerkt) oder auf diesem Gerät schon vorgeschlagen
  const localUsed = () => { try { return JSON.parse(localStorage.getItem('wr_used') || '[]'); } catch { return []; } };
  function wasUsed(deTitle) {
    const k = 'de:' + deTitle;
    return (S && S.used && S.used.includes(k)) || localUsed().includes(k) || isBlocked(deTitle);
  }
  function rememberLocal(objs) {
    const list = localUsed();
    for (const o of objs) if (o.de && !list.includes('de:' + o.de)) list.push('de:' + o.de);
    try { localStorage.setItem('wr_used', JSON.stringify(list.slice(-800))); } catch {}
  }
  function forgetCat(cats) {
    const inCat = new Set(catPool(cats).map((t) => 'de:' + t));
    try { localStorage.setItem('wr_used', JSON.stringify(localUsed().filter((k) => !inCat.has(k)))); } catch {}
    if (isHost()) socket.emit('reset_used');
  }

  // n bekannte Artikel aus den gewählten Themen – ohne gespielte, vorgeschlagene, gesperrte und ohne "avoid"
  async function pickKnown(n, avoid) {
    const my = myWL(), cats = curCats();
    const avoidSet = new Set(avoid.filter(Boolean));
    let pool = catPool(cats).filter((t) => !wasUsed(t) && !avoidSet.has(t));
    if (pool.length < n) {
      forgetCat(cats);
      pool = catPool(cats).filter((t) => !isBlocked(t) && !avoidSet.has(t));
      toast('Alle Artikel aus diesen Themen waren schon dran – es geht von vorne los.', 4000);
    }
    pool.sort(() => Math.random() - 0.5);
    const picked = [];
    for (const cand of pool) {
      if (picked.length === n) break;
      const o = await routeObj(cand, 'de').catch(() => null);   // Listen sind auf Deutsch – Übersetzung kommt von Wikipedia
      if (!o || !o.de || !o[my]) continue;                       // muss es in meiner Sprache geben
      if (o.q && S.used && S.used.includes(o.q)) continue;
      if (isBlocked(o) || picked.some((x) => x.de === o.de)) continue;
      picked.push(o);
    }
    return picked;
  }

  // Nur Start oder nur Ziel neu würfeln
  async function rerollSlot(which, btn) {
    if (!canRoute()) return;
    if (btn) btn.disabled = true;
    try {
      const st = S.settings, other = which === 'start' ? st.target : st.start;
      const cur = st[which];
      const [o] = await pickKnown(1, [cur && cur.de, other && other.de]);
      if (o) { socket.emit('update_settings', { [which]: o }); rememberLocal([o]); }
      else toast('Kein weiterer Artikel gefunden.');
    } catch { toast('Wikipedia nicht erreichbar.'); }
    if (btn) btn.disabled = false;
  }

  // Artikel sperren – in der Lobby und auf diesem Gerät – und gleich ersetzen
  async function blockSlot(which, btn) {
    if (!canRoute()) return;
    const o = S.settings[which];
    if (!o) return;
    const keys = [o.q, o.de && 'de:' + o.de, o.en && 'en:' + o.en].filter(Boolean);
    try {
      const list = localBlocked();
      for (const k of keys) if (!list.includes(k)) list.push(k);
      localStorage.setItem('wr_blocked', JSON.stringify(list.slice(-1000)));
    } catch {}
    socket.emit('block', keys);
    toast(`„${T(o)}“ gesperrt – wird nie wieder vorgeschlagen`);
    await rerollSlot(which, btn);
  }

  async function randomPair(hard) {
    if (!canRoute()) return;
    const btns = [$('#btn-random'), $('#btn-random-hard')];
    btns.forEach((b) => (b.disabled = true));
    try {
      let start, target;
      const my = myWL();
      if (hard) {
        for (let tries = 0; tries < 5 && !(start && target); tries++) {
          const d = await api({ action: 'query', generator: 'random', grnnamespace: 0, grnlimit: 10, prop: 'pageprops', ppprop: 'disambiguation' }, my);
          const good = d.query.pages.filter((p) => !(p.pageprops && 'disambiguation' in p.pageprops)).map((p) => p.title);
          start = start || good[0];
          target = target || good.find((t) => t !== start);
        }
        if (start && target) {
          const [a, b] = await Promise.all([routeObj(start, my), routeObj(target, my)]);
          socket.emit('update_settings', { start: a, target: b });
        } else toast('Keine Artikel gefunden – nochmal versuchen.');
      } else {
        const picked = await pickKnown(2, []);
        if (picked.length === 2) {
          socket.emit('update_settings', { start: picked[0], target: picked[1] });
          rememberLocal(picked);
        } else toast('Keine Artikel gefunden – nochmal versuchen.');
      }
    } catch { toast('Wikipedia nicht erreichbar.'); }
    btns.forEach((b) => (b.disabled = false));
  }
  $('#set-cat').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !canRoute()) return;
    const cur = curCats(), v = b.dataset.v;
    let next;
    if (v === 'all') next = cur.length === CAT_KEYS.length ? ['music', 'film', 'companies', 'stars'] : [...CAT_KEYS];
    else if (cur.length === CAT_KEYS.length) next = [v];                       // aus "Alle" heraus: nur dieses Thema
    else next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    if (!next.length) return toast('Mindestens ein Thema muss an sein.');
    socket.emit('update_settings', { cats: next });
  });
  $$('[data-reroll]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); rerollSlot(b.dataset.reroll, b); }));
  $$('[data-block]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); blockSlot(b.dataset.block, b); }));
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-reset-wins]') && isHost() && confirm('Siegzähler für alle auf 0 setzen?')) socket.emit('reset_wins');
    if (e.target.closest('[data-reset-blocked]') && isHost() && confirm('Alle gesperrten Artikel wieder freigeben?')) {
      socket.emit('reset_blocked'); try { localStorage.removeItem('wr_blocked'); } catch {} toast('Alle Sperren aufgehoben');
    }
    if (e.target.closest('[data-reset-used]') && isHost()) { socket.emit('reset_used'); try { localStorage.removeItem('wr_used'); } catch {} toast('Gedächtnis gelöscht – alle Artikel sind wieder möglich'); }
  });
  $('#set-live').onchange = (e) => {
    if (!isHost()) return;
    socket.emit('update_settings', { live: e.target.checked });
    toast(e.target.checked ? 'Live-Anzeige an – im selben Artikel seht ihr euch' : 'Live-Anzeige aus');
  };
  $('#set-openroute').onchange = (e) => {
    if (!isHost()) return;
    socket.emit('update_settings', { openRoute: e.target.checked });
    toast(e.target.checked ? 'Alle dürfen jetzt Start & Ziel wählen' : 'Nur du wählst jetzt Start & Ziel');
  };
  $('#btn-random').onclick = () => randomPair(false);
  $('#btn-random-hard').onclick = () => randomPair(true);
  $('#card-start').onclick = () => S && S.settings.start && peek(T(S.settings.start), 'Start');
  $('#card-target').onclick = () => S && S.settings.target && peek(T(S.settings.target), 'Ziel');
  $('#set-wlang').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === myWL()) return;
    store.set('wr_wlang', b.dataset.v);
    socket.emit('set_wlang', b.dataset.v);
    if (S && S.status === 'lobby') renderLobby();
  });

  $('#btn-start').onclick = () => socket.emit('start_game');
  $('#lobby-players').addEventListener('click', (e) => {
    const fb = e.target.closest('[data-addfriend]');
    if (fb) {
      const err = F.add(fb.dataset.addfriend, fb.dataset.name);
      toast(err || `${fb.dataset.name} ist jetzt dein Freund`);
      if (S && S.status === 'lobby') renderLobby();
      return;
    }
    const b = e.target.closest('[data-kick]');
    if (b && confirm('Spieler entfernen?')) socket.emit('kick', b.dataset.kick);
  });

  // ---------- Spiel ----------
  $('#btn-menu').onclick = (e) => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; };
  document.addEventListener('click', () => ($('#menu').hidden = true));
  $('#btn-giveup').onclick = () => { if (confirm('Wirklich aufgeben?')) socket.emit('give_up'); };
  $('#btn-endround').onclick = () => { if (confirm('Runde für alle beenden?')) socket.emit('end_round'); };
  $('#btn-players').onclick = () => $('#sidebar').classList.toggle('open');
  $('#sidebar-close').onclick = () => $('#sidebar').classList.remove('open');
  $('#fin-close').onclick = () => ($('#finished-overlay').hidden = true);

  // ---------- Ergebnis ----------
  $('#btn-again').onclick = () => socket.emit('back_to_lobby');

  // ---------- Darstellung ----------
  const modeName = (m) => (m === 'clicks' ? 'Wenigste Klicks' : 'Auf Zeit');
  const modeIcon = (m) => I(m === 'clicks' ? 'pointer' : 'timer');

  function render(prevStatus) {
    document.body.classList.toggle('is-host', isHost());
    document.body.classList.toggle('can-route', canRoute());
    if (S.status === 'lobby') renderLobby();
    else if (S.status === 'playing') renderGame();
    else renderResults();
    if (S.status !== 'playing') { $('#countdown').hidden = true; $('#finished-overlay').hidden = true; }
    if (prevStatus === 'playing' && S.status !== 'playing') $('#sidebar').classList.remove('open');
  }

  function playerRow(p, extra = '') {
    const tags = [];
    if (p.id === S.hostId) tags.push('<span class="tag">Host</span>');
    if (p.id === playerId) tags.push('<span class="tag you">Du</span>');
    if (!p.connected) tags.push('<span class="tag">offline</span>');
    const pl = S.status === 'lobby' ? p.wlang : (p.plang || p.wlang);
    const w = S.wins && S.wins[p.id];
    if (w && w.wins) tags.push(`<span class="tag win" title="${w.wins} ${w.wins === 1 ? 'Sieg' : 'Siege'}">${I('trophy')} ${w.wins}</span>`);
    if (pl && S.players.some((x) => (S.status === 'lobby' ? x.wlang : (x.plang || x.wlang)) !== pl)) tags.push(`<span class="tag lang" title="spielt auf ${LANG_NAME[pl] || pl}">${String(pl).toUpperCase()}</span>`);
    return `<li class="${p.connected ? '' : 'offline'}">${avatar(p)}<span class="pname">${esc(p.name)}</span>${tags.join('')}${extra}</li>`;
  }

  const shownCards = {};
  async function renderCard(which, obj) {
    const el = $(`#card-${which}`);
    const title = T(obj);
    if (!title) {
      shownCards[which] = null;
      el.className = 'acard empty';
      el.innerHTML = canRoute() ? `Unten suchen oder ${I('dice')} würfeln` : 'Noch nicht gewählt';
      return;
    }
    const key = lang() + '|' + title;
    if (shownCards[which] === key) return;
    shownCards[which] = key;
    el.className = 'acard set';
    el.innerHTML = `<div class="acard-body"><div class="acard-title">${esc(title)}</div><div class="acard-text">…</div></div>`;
    const p = await articleInfo(title);
    if (shownCards[which] !== key) return;
    el.innerHTML = `${p && p.thumbnail ? `<img src="${esc(p.thumbnail.source)}" alt="">` : ''}
      <div class="acard-body"><div class="acard-title">${esc(title)}</div><div class="acard-text">${esc(p && p.extract ? p.extract : '')}</div></div>`;
  }

  function renderLobby() {
    show('lobby');
    const st = S.settings;
    $('#lobby-code').textContent = S.code;
    $('#player-count').textContent = S.players.length;
    $('#lobby-players').innerHTML = S.players.map((p) => {
      let extra = '';
      if (p.id !== playerId && p.fcode && !F.isFriend(p.fcode) && p.fcode !== F.code()) {
        extra += `<button class="add-btn" data-addfriend="${esc(p.fcode)}" data-name="${esc(p.name)}" title="Als Freund hinzufügen">${I('plus')} Freund</button>`;
      }
      if (isHost() && p.id !== playerId) extra += `<button class="kick" data-kick="${esc(p.id)}" title="Entfernen">✕</button>`;
      return playerRow(p, extra);
    }).join('');
    renderInviteList();
    $$('#set-mode button').forEach((b) => { b.classList.toggle('on', b.dataset.v === st.mode); b.disabled = !isHost(); });
    $('#mode-desc').textContent = st.mode === 'clicks'
      ? 'Wenigste Klicks gewinnen – läuft, bis alle fertig sind oder die Zeit um ist'
      : 'Wer zuerst ankommt, gewinnt – dann ist die Runde vorbei';
    $$('#set-wlang .chip').forEach((b) => b.classList.toggle('on', b.dataset.v === myWL()));
    {
      const my = myWL(), l = lang();
      const hint = $('#wlang-hint');
      hint.hidden = !(st.start && st.target) || l === my;
      if (!hint.hidden) hint.textContent = `Diese Route gibt es nicht auf ${LANG_NAME[my]} – du spielst diese Runde auf ${LANG_NAME[l]}.`;
    }
    for (const [id, v] of [['#set-time', String(st.timeLimit)]]) {
      $$(`${id} .chip`).forEach((b) => { b.classList.toggle('on', b.dataset.v === v); b.disabled = !isHost(); });
    }
    $('#time-row').hidden = st.mode !== 'clicks';
    renderCard('start', st.start);
    renderCard('target', st.target);
    $('#set-openroute').checked = !!st.openRoute;
    $('#set-live').checked = !!st.live;
    $('#set-live').disabled = !isHost();
    $('#set-openroute').disabled = !isHost();
    {
      const cats = curCats(), all = cats.length === CAT_KEYS.length;
      $$('#set-cat .chip').forEach((b) => b.classList.toggle('on', b.dataset.v === 'all' ? all : !all && cats.includes(b.dataset.v)));
    }
    {
      const n = (S.used || []).filter((k) => k.startsWith('de:')).length || Math.ceil((S.used || []).length / 3);
      const nb = new Set([...(S.blocked || []).filter((k) => k.startsWith('de:')), ...localBlocked().filter((k) => k.startsWith('de:'))]).size;
      const parts = [];
      if (n) parts.push(`${I('history')} ${n} schon gespielt${isHost() ? ' · <button data-reset-used>vergessen</button>' : ''}`);
      if (nb) parts.push(`${I('ban')} ${nb} gesperrt${isHost() ? ' · <button data-reset-blocked>freigeben</button>' : ''}`);
      $('#used-info').innerHTML = parts.length ? parts.join(' &nbsp;·&nbsp; ') + ' – wird nicht mehr gewürfelt' : '';
    }
    for (const w of ['start', 'target']) $(`.acard-tools[data-slot="${w}"]`).hidden = !st[w];
    renderDifficulty();
    {
      const total = Object.values(S.wins || {}).reduce((a, w) => a + w.wins, 0);
      const box = $('#wins-box');
      box.hidden = !total;
      if (total) box.innerHTML = `${I('trophy')}<span class="wb-text">${total} ${total === 1 ? 'Runde' : 'Runden'} gewertet</span>${isHost() ? '<button class="link-btn" data-reset-wins>zurücksetzen</button>' : ''}`;
    }
    const by = (who) => (who && (st.openRoute || who !== (S.players.find((p) => p.id === S.hostId) || {}).name) ? ` <span class="by">· gewählt von ${esc(who)}</span>` : '');
    $('#eyebrow-start').innerHTML = 'Start' + by(st.startBy);
    $('#eyebrow-target').innerHTML = 'Ziel' + by(st.targetBy);
    $('#host-hint').textContent = isHost() ? '' : 'Ändern kann nur der Host';
    $('#btn-start').disabled = !(st.start && st.target);
    $('#wait-host').hidden = isHost();
  }

  function sortRace(players, mode) {
    return [...players].sort((a, b) =>
      (b.finished - a.finished) ||
      (a.finished && b.finished ? (mode === 'clicks' ? a.clicks - b.clicks || a.time - b.time : a.time - b.time) : 0) ||
      (a.gaveUp - b.gaveUp) || a.clicks - b.clicks);
  }

  function renderGame() {
    show('game');
    const st = S.settings;
    $('#g-target').textContent = T(st.target);
    $('#mode-label').innerHTML = modeIcon(st.mode) + ' ' + (st.mode === 'clicks' ? `${modeName(st.mode)} · ${st.timeLimit} min` : modeName(st.mode));
    $('#g-timer-label').textContent = st.mode === 'clicks' ? 'Restzeit' : 'Zeit';
    $('#cd-start').textContent = T(st.start);
    $('#cd-target').textContent = T(st.target);
    const m = me();
    $('#g-clicks').textContent = m ? m.clicks : 0;
    $('#g-players-count').textContent = S.players.length;

    if (loadedRound !== S.round) {
      loadedRound = S.round;
      stack = S.me.path && S.me.path.length ? [...S.me.path] : [T(st.start)];
      currentTitle = S.me.current || T(st.start);
      others.clear();
      loadArticle(currentTitle).then(() => setTimeout(() => sendPos(true), 300)).catch((e) => toast('Startartikel konnte nicht geladen werden: ' + e.message));
      renderTrail();
    }

    $('#game-players').innerHTML = sortRace(S.players, st.mode).map((p) => {
      let status = `<span class="pstat">${p.clicks} ${p.clicks === 1 ? 'Klick' : 'Klicks'}</span>`;
      if (p.finished) status = `<span class="pstat done">✓ ${st.mode === 'clicks' ? `${p.clicks} Klicks` : fmtTime(p.time)}</span>`;
      else if (p.gaveUp) status = `<span class="pstat gave">aufgegeben</span>`;
      return playerRow(p, status);
    }).join('');

    const out = !m || m.finished || m.gaveUp;
    $('#btn-giveup').hidden = out;
    $('#btn-back').disabled = out;
    $('#btn-menu').hidden = out && !isHost();

    if (m && m.finished && finishShownRound !== S.round) {
      finishShownRound = S.round;
      $('#fin-text').textContent = `${fmtTime(m.time)} min · ${m.clicks} ${m.clicks === 1 ? 'Klick' : 'Klicks'}`;
      $('#finished-overlay').hidden = false;
    }
    tick();
  }

  function renderResults() {
    show('results');
    const st = S.settings;
    const byId = Object.fromEntries(S.players.map((p) => [p.id, p]));
    const ranked = (S.ranking || []).map((id) => byId[id]).filter(Boolean);
    const winner = ranked.find((p) => p.finished);
    const iWon = winner && winner.id === playerId;
    const klicks = (n) => `${n} ${n === 1 ? 'Klick' : 'Klicks'}`;

    const hero = $('#win-hero');
    if (winner) {
      hero.className = 'win-hero';
      hero.innerHTML = `
        <span class="win-badge">${iWon ? I('trophy') + ' Du hast gewonnen!' : 'Gewinner'}</span>
        <div class="win-avatar"><span class="win-crown">${I('crown')}</span>${avatar(winner)}</div>
        <h1 class="win-name">${esc(winner.name)}</h1>
        <p class="win-sub">${esc(T(st.start))} → <b>${esc(T(st.target))}</b></p>
        <div class="win-stats">
          <div class="ws"><b>${fmtTime(winner.time)}</b><span>Zeit</span></div>
          <div class="ws"><b>${winner.clicks}</b><span>${winner.clicks === 1 ? 'Klick' : 'Klicks'}</span></div>
          <div class="ws"><b>${modeIcon(st.mode)}</b><span>${st.mode === 'clicks' ? 'Wenigste Klicks' : 'Auf Zeit'}</span></div>
        </div>`;
    } else {
      hero.className = 'win-hero none';
      hero.innerHTML = `
        <div class="big-ico">${I('hourglass')}</div>
        <h1 class="win-name">Niemand hat's geschafft</h1>
        <p class="win-sub">${esc(T(st.start))} → <b>${esc(T(st.target))}</b></p>`;
    }

    {
      const all = Object.entries(S.wins || {}).filter(([, w]) => w.wins > 0).sort((a, b) => b[1].wins - a[1].wins);
      const max = all.length ? all[0][1].wins : 1;
      $('#r-wins').innerHTML = all.length ? `<h3>${I('trophy')} Siege in dieser Lobby</h3><ol class="score">${all.map(([id, w]) => `
        <li>${avatar({ id, fcode: w.fcode, name: w.name })}<span class="pname">${esc(w.name)}${id === playerId ? ' <span class="tag you">Du</span>' : ''}</span>
          <span class="bar"><i style="width:${Math.round((w.wins / max) * 100)}%"></i></span>
          ${id === S.lastWinner ? '<span class="plus">+1</span>' : ''}<span class="n">${w.wins}</span></li>`).join('')}</ol>` : '';
    }
    {
      const rd = routeDifficulty(), box = $('#r-best');
      box.hidden = true;
      if (rd) rd.promise.then((r) => {
        if (!r || !S || S.status !== 'results') return;
        const lv = levelOf(r), L = LEVELS[lv];
        const path = r.path ? r.path.map((t, i, a) => `<span class="${i === a.length - 1 ? 'hit' : ''}">${esc(t)}</span>`).join('<i>›</i>') : '';
        box.innerHTML = `<h3>${I('compass')} Kürzester möglicher Weg</h3>
          <div class="muted small">Schwierigkeit: <b style="color:${L.c}">${L.label}</b> (geschätzt ${estText(r)}) · ${esc(diffText(r))}</div>
          ${path ? `<div class="rpath">${path}</div>` : ''}`;
        box.hidden = false;
      });
    }
    const route = $('#win-route');
    if (winner && winner.path && winner.path.length) {
      const steps = winner.path;
      route.innerHTML = `<h3>Der Siegerweg</h3><ol class="chain">${steps.map((t, i) => {
        const cls = i === 0 ? 'start' : i === steps.length - 1 ? 'goal' : '';
        return `<li class="${cls}" style="animation-delay:${0.25 + i * 0.18}s">${i ? '<span class="link"></span>' : ''}<span class="node"><span class="num">${i === steps.length - 1 ? '✓' : i}</span><span class="t">${esc(t)}</span></span></li>`;
      }).join('')}</ol>`;
      route.hidden = false;
    } else route.hidden = true;

    let place = 0;
    $('#r-list').innerHTML = ranked.map((p) => {
      const rank = p.finished ? (place < 3 ? `<span class="medal m${place + 1}">${place + 1}</span>` : `${place + 1}.`) : '–';
      if (p.finished) place++;
      const r = p.finished
        ? `<b>${st.mode === 'clicks' ? `${klicks(p.clicks)} · ${fmtTime(p.time)}` : `${fmtTime(p.time)} · ${klicks(p.clicks)}`}</b>`
        : `<span class="muted">${p.gaveUp ? 'aufgegeben' : 'nicht angekommen'} · ${klicks(p.clicks)}</span>`;
      const path = (p.path || []).map((t, i, a) => `<span class="${p.finished && i === a.length - 1 ? 'hit' : ''}">${esc(t)}</span>`).join('<i>›</i>');
      return `<li class="${p === winner ? 'first' : ''} ${p.finished ? '' : 'lost'}">
        <div class="rhead"><span class="rank">${rank}</span>${avatar(p)}<span class="pname">${esc(p.name)}</span>${p.id === playerId ? '<span class="tag you">Du</span>' : ''}<span class="rres">${r}</span></div>
        <div class="rpath">${path}</div></li>`;
    }).join('');
    $('#r-wait').hidden = isHost();

    if (winner && confettiRound !== S.round) { confettiRound = S.round; confetti(); }
  }

  // ---------- Konfetti ----------
  let confettiRound = 0;
  function confetti() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = $('#confetti');
    const ctx = c.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    ctx.scale(dpr, dpr);
    const colors = ['#36c', '#14866d', '#e8b100', '#d73333', '#6b4ba1', '#447ff5', '#00af89'];
    const parts = Array.from({ length: 160 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 120, y: innerHeight * 0.32,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 14 - 4,
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
      c: colors[(Math.random() * colors.length) | 0],
    }));
    const t0 = performance.now();
    (function frameFn(t) {
      const age = t - t0;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - age / 4200);
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 1);
        ctx.restore();
      }
      if (age < 4200) requestAnimationFrame(frameFn); else ctx.clearRect(0, 0, innerWidth, innerHeight);
    })(t0);
  }

  function tick() {
    if (!S || S.status !== 'playing') return;
    const t = now();
    const cd = $('#countdown');
    if (t < S.startedAt) {
      cd.hidden = false;
      const n = String(Math.ceil((S.startedAt - t) / 1000));
      if ($('#countdown-num').textContent !== n) {
        const el = $('#countdown-num');
        el.textContent = n; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
      }
    } else cd.hidden = true;
    const el = $('#g-timer');
    if (S.endsAt) {
      const left = S.endsAt - Math.max(t, S.startedAt);
      el.textContent = fmtTime(left);
      el.classList.toggle('warn', left < 60000);
    } else {
      const m = me();
      el.textContent = fmtTime(m && m.finished ? m.time : t - S.startedAt);
      el.classList.remove('warn');
    }
  }
  setInterval(tick, 250);

  // ---------- Als App installieren ----------
  const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
  let installEvt = null;
  if (!standalone) {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) {
      $('#install-hint').innerHTML = 'Unten auf <b>Teilen</b> tippen, dann <b>„Zum Home-Bildschirm“</b>';
      $('#btn-install').hidden = true;
      $('#install-box').hidden = false;
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); installEvt = e;
      $('#btn-install').hidden = false;
      $('#install-box').hidden = false;
    });
  }
  $('#btn-install').onclick = async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice.catch(() => {});
    installEvt = null;
    $('#install-box').hidden = true;
  };
  window.addEventListener('appinstalled', () => ($('#install-box').hidden = true));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  // ---------- Freunde ----------
  const friendAvatar = (f) => avatar({ id: f.code, fcode: f.code, name: f.name || '?' });

  function stateLine(st) {
    if (!st) return { cls: '', text: 'wird geprüft …' };
    if (!st.online) return { cls: 'f-off', text: 'offline' };
    if (st.lobby) {
      const where = st.state === 'playing' ? 'spielt gerade' : st.state === 'results' ? 'sieht Ergebnisse' : 'in einer Lobby';
      return { cls: 'f-lobby', text: `${where} · ${st.players || 1} ${st.players === 1 ? 'Spieler' : 'Spieler'}` };
    }
    return { cls: 'f-on', text: 'online' };
  }

  function renderFriends() {
    $('#my-fcode').textContent = F.code();
    const reqs = F.requests();
    $('#friend-requests').innerHTML = reqs.map((r) => `
      <div class="req">${friendAvatar(r)}<div class="f-main"><b>${esc(r.name)}</b> hat dich als Freund hinzugefügt</div>
        <button class="btn btn-small btn-primary" data-req-yes="${esc(r.code)}" data-name="${esc(r.name)}">Annehmen</button>
        <button class="f-x" data-req-no="${esc(r.code)}" title="Ablehnen">✕</button></div>`).join('');
    const list = F.list();
    if (!list.length) {
      $('#friend-list').innerHTML = '<li class="f-empty">Noch keine Freunde. Teile deinen Code oder tippe in einer Lobby bei Mitspielern auf „+ Freund“.</li>';
      return;
    }
    const order = (f) => { const st = F.status(f.code); return !st ? 1 : st.lobby ? 0 : st.online ? 1 : 2; };
    $('#friend-list').innerHTML = [...list].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)).map((f) => {
      const st = F.status(f.code);
      const line = stateLine(st);
      const canJoin = st && st.online && st.lobby && !(S && S.code === st.lobby);
      return `<li class="${line.cls}">${friendAvatar(f)}
        <div class="f-main"><div class="f-name">${esc(f.name)}</div><div class="f-state"><span class="f-dot"></span>${line.text}</div></div>
        ${canJoin ? `<button class="btn btn-small btn-primary" data-join-friend="${esc(st.lobby)}">Beitreten</button>` : ''}
        <button class="f-x" data-remove-friend="${esc(f.code)}" data-name="${esc(f.name)}" title="Entfernen">✕</button></li>`;
    }).join('');
  }

  function renderInviteList() {
    const el = $('#invite-list');
    if (!el || !S) return;
    const list = F.list();
    if (!list.length && !F.requests().length) {
      el.innerHTML = '<li class="f-empty">Noch keine Freunde – tippe oben bei Mitspielern auf „+ Freund“ oder gib auf der Startseite einen Freundescode ein.</li>';
      return;
    }
    const inLobby = new Set(S.players.map((p) => p.fcode).filter(Boolean));
    const reqs = F.requests().map((r) => `<li class="f-req">${friendAvatar(r)}
        <div class="f-main"><div class="f-name">${esc(r.name)}</div><div class="f-state">möchte dein Freund sein</div></div>
        <button class="btn btn-small btn-primary" data-req-yes="${esc(r.code)}" data-name="${esc(r.name)}">Annehmen</button>
        <button class="f-x" data-req-no="${esc(r.code)}" title="Ablehnen">✕</button></li>`).join('');
    el.innerHTML = reqs + list.map((f) => {
      const st = F.status(f.code);
      const here = inLobby.has(f.code);
      const line = here ? { cls: 'f-lobby', text: 'ist in dieser Lobby' } : stateLine(st);
      const can = !here && st && st.online;
      return `<li class="${line.cls}">${friendAvatar(f)}
        <div class="f-main"><div class="f-name">${esc(f.name)}</div><div class="f-state"><span class="f-dot"></span>${line.text}</div></div>
        ${can ? `<button class="btn btn-small" data-invite="${esc(f.code)}" data-name="${esc(f.name)}">Einladen</button>` : ''}</li>`;
    }).join('');
  }

  function rerenderFriendViews() {
    renderFriends();
    if (S && S.status === 'lobby') renderInviteList();
  }

  function joinLobby(code) {
    if (!getName()) { show('home'); $('#name').focus(); return toast('Bitte zuerst einen Namen eingeben.'); }
    if (S && S.code === code) return;
    if (S) { socket.emit('leave'); leaveLocal(); }
    roomCode = code;
    toast('Verbinde …');
    socket.emit('join_room', { code, name: getName(), playerId, fcode: F.code(), wlang: myWL() });
  }

  $('#friend-list').addEventListener('click', (e) => {
    const j = e.target.closest('[data-join-friend]');
    if (j) return joinLobby(j.dataset.joinFriend);
    const r = e.target.closest('[data-remove-friend]');
    if (r && confirm(`${r.dataset.name} aus deiner Freundesliste entfernen?`)) { F.remove(r.dataset.removeFriend); renderFriends(); }
  });
  $('#friend-requests').addEventListener('click', (e) => {
    const y = e.target.closest('[data-req-yes]');
    if (y) { F.add(y.dataset.reqYes, y.dataset.name); toast(`${y.dataset.name} ist jetzt dein Freund`); return renderFriends(); }
    const n = e.target.closest('[data-req-no]');
    if (n) { F.dismissRequest(n.dataset.reqNo); renderFriends(); }
  });
  $('#invite-list').addEventListener('click', async (e) => {
    const y = e.target.closest('[data-req-yes]');
    if (y) { F.add(y.dataset.reqYes, y.dataset.name); toast(`${y.dataset.name} ist jetzt dein Freund`); return rerenderFriendViews(); }
    const n = e.target.closest('[data-req-no]');
    if (n) { F.dismissRequest(n.dataset.reqNo); return rerenderFriendViews(); }
    const b = e.target.closest('[data-invite]');
    if (!b || !S) return;
    b.disabled = true; b.textContent = 'Sende …';
    const ok = await F.invite(b.dataset.invite, S.code);
    b.textContent = ok ? 'Eingeladen ✓' : 'Nicht erreichbar';
    if (ok) toast(`Einladung an ${b.dataset.name} geschickt`);
  });

  const addFriend = () => {
    const v = $('#add-fcode').value;
    const err = F.add(v);
    if (err) return toast(err);
    $('#add-fcode').value = '';
    toast('Freund hinzugefügt – der Name erscheint, sobald er online ist');
    renderFriends();
  };
  $('#btn-add-friend').onclick = addFriend;
  $('#add-fcode').onkeydown = (e) => { if (e.key === 'Enter') addFriend(); };
  $('#btn-friends-refresh').onclick = () => { F.refreshAll(); toast('Aktualisiere …', 1200); };
  $('#btn-friends-refresh2').onclick = () => { F.refreshAll(); toast('Aktualisiere …', 1200); };

  $('#btn-share-fcode').onclick = async () => {
    const link = `${location.origin}${location.pathname}?friend=${F.code()}&n=${encodeURIComponent(getName() || '')}`;
    const text = `Spiel mit mir Wikirace! Mein Freundescode: ${F.code()}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Wikirace', text, url: link });
      else { await navigator.clipboard.writeText(`${text}\n${link}`); toast('Code und Link kopiert!'); }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      prompt('Dein Freundes-Link:', link);
    }
  };

  // Einladung bekommen
  let pendingInvite = null;
  F.on('invite', ({ code, name }) => {
    if (S && S.code === code) return;
    pendingInvite = code;
    $('#invite-title').textContent = `${name} lädt dich ein`;
    $('#invite-text').textContent = S ? 'Wenn du beitrittst, verlässt du deine aktuelle Lobby.' : 'Komm in die Lobby und spiel mit!';
    $('#invite-pop').hidden = false;
    if (navigator.vibrate) navigator.vibrate(120);
  });
  $('#invite-yes').onclick = () => { $('#invite-pop').hidden = true; if (pendingInvite) joinLobby(pendingInvite); pendingInvite = null; };
  $('#invite-no').onclick = () => { $('#invite-pop').hidden = true; pendingInvite = null; };
  F.on('request', ({ name }) => toast(`${name || 'Jemand'} hat dich als Freund hinzugefügt`, 3500));
  F.on('change', rerenderFriendViews);
  F.on('status', rerenderFriendViews);

  // Freundes-Link (?friend=CODE&n=Name)
  const qs = new URLSearchParams(location.search);
  if (qs.get('friend')) {
    const code = qs.get('friend'), n = qs.get('n') || '';
    const err = F.add(code, n);
    setTimeout(() => toast(err || `${n || 'Freund'} ist jetzt in deiner Freundesliste`, 3500), 400);
    qs.delete('friend'); qs.delete('n');
    history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : ''));
  }

  F.start(() => getName());
  renderFriends();
  setInterval(() => {
    if (document.hidden) return;
    if (!S || S.status === 'lobby') F.refreshAll();
  }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) F.refreshAll(); });

  // Nach Neuladen wieder in die Lobby; mit Link direkt beitreten, wenn ein Name gespeichert ist
  if (urlCode && urlCode.toUpperCase() !== roomCode) roomCode = store.get('wr_name') ? urlCode.toUpperCase() : null;
  show('home');
  if (roomCode) {
    toast('Verbinde …');
    if (socket.canResumeHost(roomCode)) socket.emit('resume_host', { name: getName(), playerId, fcode: F.code(), wlang: myWL() });
    else socket.emit('join_room', { code: roomCode, name: getName(), playerId, fcode: F.code(), wlang: myWL() });
  }
})();
