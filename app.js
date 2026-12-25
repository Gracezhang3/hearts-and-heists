(() => {
  /* ================= helpers ================= */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cfg = window.APP_CONFIG || {};
  const LIVE = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !/YOUR_/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY));
  const store = LIVE ? new LiveStore(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : new DemoStore();
  const APP = cfg.APP_NAME || 'Hearts & Heists';

  const S = {
    user: null, me: null, partner: null, missions: [], memories: [], rewards: [],
    tab: 'map', filter: 'incoming', createMode: 'mission', pos: null, arrived: new Set(),
    modal: false, entered: null, prefill: null, waypoint: null, route: null, unlocking: false,
  };
  const photoCache = {};

  const TEMPLATES = [
    { t: 'Operation: Caffeine Run', b: 'Acquire my favourite drink and deliver it without getting caught. Bonus points for a cute note on the cup.', s: 1 },
    { t: 'The First Date Heist', b: 'Return to the scene of our first date. Recreate a photo from that day as evidence.', s: 3 },
    { t: 'Sunset Stakeout', b: 'Get to the location before golden hour. Send proof of the view, and a selfie.', s: 2 },
    { t: 'The Flower Drop', b: 'Secure one bouquet. Hand-deliver it. Do not let the target see you coming.', s: 2 },
    { t: 'Undercover Dinner', b: 'Book us a table somewhere neither of us has been. Dress code: dangerously cute.', s: 4 },
    { t: 'The Love Letter Job', b: 'Hand-write a letter (5 sentences minimum). Hide it somewhere I will find it. Photo as evidence.', s: 3 },
    { t: 'Getaway Driver', b: 'Pick me up, aux cord is yours, destination is a surprise. Snacks are mandatory.', s: 3 },
    { t: 'Couch Co-op', b: 'Tonight we play your game together. I pick the snacks, you carry me. Screenshot as proof.', s: 1 },
  ];
  const KINDS = {
    iou: { e: '💌', label: 'I.O.U.', hint: 'Fine print (optional)', ideas: ['One back massage, no time limit', 'Win one argument, no questions asked', 'Breakfast in bed', 'You pick the movie, no complaints', 'Skip-a-chore pass'] },
    food: { e: '🍔', label: 'Food & treats', hint: 'Details (optional)', ideas: ['Your favourite takeout, my treat', 'Late-night snack run', 'Homemade dinner of your choice', 'Boba run on me'] },
    date: { e: '🌃', label: 'Date night', hint: 'The plan (hidden until unlocked)', ideas: ['Surprise date night', 'Sunset drive + your playlist', 'Arcade date, I pay', 'Picnic in the park'] },
    giftcard: { e: '🎁', label: 'Gift card', hint: 'Gift card code or link', ideas: ['$25 gift card', 'Game store credit', 'Coffee card'] },
    locked: { e: '🔒', label: 'Locked', hint: 'Hidden message', ideas: ['For your eyes only 😏', 'Open when you miss me', 'Secret surprise'] },
    custom: { e: '✨', label: 'Anything', hint: 'Hidden details (optional)', ideas: [] },
  };
  const AVATARS = ['😎', '🕶️', '😏', '🥰', '😈', '👑', '💋', '🔥', '🌴', '🌺', '🏎️', '🏍️', '🎮', '💎', '💸', '🎧', '🦊', '🐯', '🐻', '🐸', '🐱', '🐶', '🦈', '👽'];
  const COLORS = ['#ff4f9a', '#ffa24c', '#ffd166', '#5dff9d', '#2de2e6', '#4da3ff', '#a970ff', '#ff5d6c'];
  const TAGLINES = ['Getaway Driver', 'Mastermind', 'The Muscle', 'Smooth Talker', 'Heartbreaker', 'Snack Smuggler', 'Professional Cuddler', 'Main Character'];

  const fmtNum = (n) => (n || 0).toLocaleString();
  const stars = (n) => '★'.repeat(n || 1) + '☆'.repeat(5 - (n || 1));
  const dist = (a, b) => {
    const R = 6371000, r = Math.PI / 180;
    const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const fmtDist = (m) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km');
  const nameOf = (id) => (id === S.me?.id ? S.me.name : S.partner?.id === id ? S.partner.name : 'Your partner');
  const fmtWhen = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const pName = () => S.partner?.name || 'your partner';
  const hearts = (n = 22) => Array.from({ length: n }, () =>
    `<span class="heart" style="left:${(Math.random() * 100).toFixed(1)}%;animation-delay:${(Math.random() * 2).toFixed(2)}s;font-size:${(14 + Math.random() * 20) | 0}px">♥</span>`).join('');

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3800);
  }
  function fail(e) { console.error(e); toast('⚠ ' + (e?.message || e)); }
  const isTyping = () => { const a = document.activeElement; return a && $('#view')?.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };

  function getPos() {
    return new Promise((res) => {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(
        (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
        () => res(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
    });
  }
  function resizeImage(file, max, q = 0.82) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const sc = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read that photo'))), 'image/jpeg', q);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that photo (try a JPG or PNG)')); };
      img.src = url;
    });
  }
  const PHOTO_MAX = LIVE ? 1600 : 700, PHOTO_Q = LIVE ? 0.82 : 0.7;

  function secretHtml(s) {
    const isUrl = /^https?:\/\/\S+$/i.test(s.trim());
    return `<div class="secret">${isUrl ? `<a href="${esc(s.trim())}" target="_blank" rel="noopener">Open link ↗</a>` : `<code>${esc(s)}</code>`}
      <button class="btn sm" data-copy="${esc(s)}">Copy</button></div>`;
  }
  const carousel = (urls) => {
    const u = (urls || []).filter(Boolean);
    return u.length ? `<div class="carousel ${u.length === 1 ? 'one' : ''}">${u.map((x) => `<img src="${esc(x)}" alt="" loading="lazy">`).join('')}</div>` : '';
  };
  const photoUrls = (paths) => Promise.all((paths || []).map((p) => store.photoUrl(p).catch(() => null)));

  function avatarHtml(p, size = 40) {
    if (!p) return '';
    const st = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.56)}px;--ac:${esc(p.color || '#ff4f9a')}`;
    const u = p.avatar_path && photoCache[p.avatar_path];
    return `<div class="av" style="${st}">${u ? `<img src="${esc(u)}" alt="">` : esc(p.avatar || '😎')}</div>`;
  }

  /* ================= auth ================= */
  function renderAuth() {
    S.entered = null; stopGeo(); destroyMaps();
    const [script, ...rest] = APP.split(' ');
    $('#app').innerHTML = `
      <div class="auth">
        <div class="sun"></div>
        <div class="logo">
          <div class="logo-script">${esc(script)}</div>
          <div class="logo-block">${esc(rest.join(' ').toUpperCase() || 'MISSIONS')}</div>
          <div class="muted" style="margin-top:6px;color:#f3d9ff">Missions for two ♥</div>
        </div>
        <div class="card auth-card">
          ${LIVE ? `
            <div class="seg" id="authSeg"><button data-m="in" class="on">Sign in</button><button data-m="up">New player</button></div>
            <form id="authForm" class="form">
              <input name="name" placeholder="Player name (what they'll see)" maxlength="30" hidden>
              <input name="email" type="email" required placeholder="Email" autocomplete="email">
              <input name="password" type="password" required minlength="6" placeholder="Password (6+ characters)" autocomplete="current-password">
              <button class="btn primary big" id="authBtn">START GAME</button>
            </form>
            <div class="hint">Both of you make an account, then pair up with your codes.</div>
          ` : `
            <div class="m-k">DEMO MODE</div>
            <p class="muted" style="margin:6px 0 12px">Everything stays on this device. "Player 2" has already hidden memories, stocked your gift shop and left you a message. Open a second tab to play the other side.</p>
            <div class="actions">
              <button class="btn primary big" data-demo="p1">PLAY AS YOU</button>
              <button class="btn big" data-demo="p2">PLAY AS PLAYER 2</button>
            </div>
          `}
        </div>
      </div>`;

    if (!LIVE) { $$('[data-demo]').forEach((b) => (b.onclick = () => store.signInAs(b.dataset.demo))); return; }
    let mode = 'in';
    const form = $('#authForm');
    $('#authSeg').onclick = (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      mode = b.dataset.m;
      $$('#authSeg button').forEach((x) => x.classList.toggle('on', x === b));
      form.name.hidden = mode !== 'up'; form.name.required = mode === 'up';
      form.password.autocomplete = mode === 'up' ? 'new-password' : 'current-password';
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#authBtn'); btn.disabled = true;
      try {
        if (mode === 'up') {
          const d = await store.signUp(form.email.value.trim(), form.password.value, form.name.value.trim() || 'Player');
          if (!d.session) toast('📧 Check your email to confirm your account, then sign in.');
        } else await store.signIn(form.email.value.trim(), form.password.value);
      } catch (err) { fail(err); } finally { btn.disabled = false; }
    };
  }

  /* ================= shell ================= */
  async function enter() {
    renderShell();
    store.subscribe(() => refresh());
    await refresh();
    go(S.tab);
    startGeo();
    window.HH_PUSH?.sync(store);
  }

  function renderShell() {
    const tabs = [['map', '◉', 'Map'], ['missions', '✦', 'Missions'], ['create', '＋', 'Create'], ['shop', '♥', 'Shop'], ['me', '☺', 'Me']];
    $('#app').innerHTML = `
      <header class="hud">
        <div class="hud-l"><div id="hudAv"></div>
          <div style="min-width:0"><div class="hud-name" id="hudName"></div><div class="hud-sub" id="hudSub"></div></div></div>
        <div class="hud-r"><div class="respect" id="hudTokens">♥0</div><div class="wanted" id="hudWanted" title="Wanted level = missions waiting for you"></div></div>
      </header>
      <div id="mapWrap"><div id="map"></div><button class="fab" id="locBtn" title="Find me" aria-label="Find me">◎</button><div id="mapSheet" class="map-sheet"></div></div>
      <main id="view" style="display:none"></main>
      <nav class="tabs">${tabs.map(([k, i, l]) => `<button data-go="${k}" class="${k === 'create' ? 'send' : ''}"><span class="i">${i}</span>${l}</button>`).join('')}</nav>`;
    $('#locBtn').onclick = async () => {
      const p = S.pos || (await getPos());
      if (!p) return toast('📡 Turn on location access to see yourself on the map');
      onPos(p); map && map.flyTo({ center: ll(p), zoom: 16 });
    };
  }

  function renderHud() {
    if (!S.me || !$('#hudAv')) return;
    $('#hudAv').innerHTML = avatarHtml(S.me, 42);
    $('#hudName').textContent = S.me.name;
    $('#hudSub').textContent = S.me.tagline ? `${S.me.tagline}${S.partner ? ' · ♥ ' + S.partner.name : ''}` : S.partner ? `♥ with ${S.partner.name}` : 'Not paired yet';
    $('#hudTokens').textContent = '♥' + fmtNum(S.me.tokens);
    const w = Math.min(5, S.missions.filter((m) => m.to_id === S.me.id && m.status === 'active').length);
    $('#hudWanted').innerHTML = '★'.repeat(w) + `<span class="off">${'★'.repeat(5 - w)}</span>`;
  }

  function go(tab) {
    S.tab = tab;
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.go === tab));
    const mw = $('#mapWrap'), v = $('#view');
    if (!mw) return;
    if (tab !== 'create' && pickMap) { pickMap.remove(); pickMap = null; }
    if (tab === 'map') {
      mw.style.display = ''; v.style.display = 'none';
      initMap(); setTimeout(() => map && map.resize(), 60); drawMarkers();
    } else {
      mw.style.display = 'none'; v.style.display = '';
      v.scrollTop = 0; renderTab();
    }
  }
  function renderTab() {
    ({ missions: renderMissions, create: renderCreate, shop: renderShop, me: renderMe }[S.tab] || (() => {}))();
  }

  let refreshing = false, again = false;
  async function refresh() {
    if (!S.user) return;
    if (refreshing) { again = true; return; }
    refreshing = true;
    try {
      S.me = await store.me();
      [S.partner, S.missions, S.memories, S.rewards] = await Promise.all([store.partner(S.me), store.missions(), store.memories(), store.rewards()]);
      for (const p of [S.me, S.partner]) {
        if (p?.avatar_path && !photoCache[p.avatar_path]) photoCache[p.avatar_path] = await store.photoUrl(p.avatar_path).catch(() => null);
      }
      detectChanges();
      renderHud();
      if (S.tab === 'map') { drawMarkers(); placeMe(); }
      else if (!(S.tab === 'create' && $('#createForm')) && !isTyping()) renderTab();
      if (S.pos) checkArrivals();
      maybeIntro();
    } catch (e) { fail(e); } finally {
      refreshing = false;
      if (again) { again = false; refresh(); }
    }
  }

  // Compares statuses with what this player saw last time -> toasts + celebrations.
  function detectChanges() {
    const key = 'hh-seen-' + S.me.id;
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem(key)); } catch {}
    const first = !seen; seen = seen || {};
    const me = S.me.id, pn = pName();
    let celebrate = null;
    for (const m of S.missions) {
      const k = 'm:' + m.id, prev = seen[k];
      if (!first) {
        if (m.to_id === me) {
          if (!prev && m.status === 'active') toast(`📨 New mission from ${pn}: ${m.title}`);
          if (prev !== 'completed' && m.status === 'completed') celebrate = celebrate || m;
          if (prev === 'submitted' && m.status === 'active') toast(`↩ ${pn} sent “${m.title}” back. Try again!`);
        } else if (prev && prev !== 'submitted' && m.status === 'submitted') toast(`📸 ${pn} sent evidence for “${m.title}”`);
      }
      seen[k] = m.status;
    }
    for (const r of S.rewards) {
      const k = 'g:' + r.id, prev = seen[k];
      if (!first) {
        if (r.to_id === me && !prev) toast(`🎁 ${pn} added a gift to your shop: ${r.title}`);
        if (r.from_id === me && prev === 'available' && r.status === 'bought') toast(`🛍 ${pn} unlocked your gift “${r.title}”`);
        if (r.from_id === me && prev === 'bought' && r.status === 'used') toast(`💌 ${pn} wants to redeem “${r.title}” now!`);
      }
      seen[k] = r.status;
    }
    for (const m of S.memories) {
      const k = 'v:' + m.id, st = m.found_at ? 'found' : 'hidden', prev = seen[k];
      if (!first) {
        if (m.to_id === me && !prev) toast('📸 A new memory appeared on your map…');
        if (m.from_id === me && prev === 'hidden' && st === 'found') toast(`🥹 ${pn} found “${m.hint}”`);
      }
      seen[k] = st;
    }
    try { localStorage.setItem(key, JSON.stringify(seen)); } catch {}
    if (celebrate) showComplete(celebrate);
  }

  function maybeIntro() {
    const n = S.partner?.intro_note;
    if (!n || $('#cine.show')) return;
    const key = 'hh-intro-' + S.me.id;
    let seen = null; try { seen = localStorage.getItem(key); } catch {}
    if (seen === n) return;
    try { localStorage.setItem(key, n); } catch {}
    cine(`${hearts(14)}<div class="cine-k">♥ A MESSAGE FROM ${esc(S.partner.name).toUpperCase()}</div>
      <div class="intro-av">${avatarHtml(S.partner, 96)}</div>
      <p class="cine-note big">${esc(n).replace(/\n/g, '<br>')}</p>
      <div class="cine-a"><button class="btn primary big" id="cineOk" style="width:auto;padding:16px 32px">LET'S PLAY</button></div>`);
    $('#cineOk').onclick = closeCine;
  }

  /* ================= map + GPS ================= */
  let map = null, mapReady = false, markers = [], meMarker = null, fitted = false;
  let pickMap = null, watchId = null;
  const fc = (features) => ({ type: 'FeatureCollection', features });
  const ll = (p) => [p.lng, p.lat];
  const centerOf = () => S.pos || { lat: (cfg.DEFAULT_CENTER || [40.7128, -74.006])[0], lng: (cfg.DEFAULT_CENTER || [40.7128, -74.006])[1] };

  function circlePoly(lat, lng, r, props = {}) {
    const pts = [], n = 56, dLat = r / 111320, dLng = r / (111320 * Math.cos((lat * Math.PI) / 180));
    for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI; pts.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]); }
    return { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [pts] } };
  }
  function makeMap(container, center, zoom) {
    const m = new maplibregl.Map({
      container, style: window.GAME_MAP_STYLE, center: ll(center), zoom,
      attributionControl: false, dragRotate: false, pitchWithRotate: false, maxZoom: 18.5,
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.AttributionControl({ compact: true }));
    m.once('idle', () => m.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
    return m;
  }
  function el(cls, html) { const d = document.createElement('div'); d.className = cls; d.innerHTML = html || ''; return d; }

  function destroyMaps() {
    if (map) { map.remove(); map = null; }
    mapReady = false; markers = []; meMarker = null; fitted = false;
    if (pickMap) { pickMap.remove(); pickMap = null; }
  }
  function initMap() {
    if (map || !window.maplibregl) return;
    map = makeMap('map', centerOf(), S.pos ? 14 : 12);
    map.on('load', () => {
      map.addSource('zones', { type: 'geojson', data: fc([]) });
      map.addSource('route', { type: 'geojson', data: fc([]) });
      map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 } });
      map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': ['get', 'color'], 'line-width': 2 } });
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#3b0b52', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 17, 14] } });
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#d66bff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 17, 9] } });
      mapReady = true;
      drawMarkers(); drawRoute();
    });
    if (S.pos) placeMe();
  }
  function placeMe() {
    if (!map || !S.pos || !S.me) return;
    const key = [S.me.avatar, S.me.avatar_path, S.me.color, photoCache[S.me.avatar_path] ? 1 : 0].join('|');
    if (meMarker && meMarker._key !== key) { meMarker.remove(); meMarker = null; }
    if (!meMarker) {
      meMarker = new maplibregl.Marker({ element: el('me-blip', avatarHtml(S.me, 32)) }).setLngLat(ll(S.pos)).addTo(map);
      meMarker._key = key;
    } else meMarker.setLngLat(ll(S.pos));
  }
  function addPin(lng, lat, cls, html, onClick) {
    const pin = el('pin-wrap', `<div class="pin ${cls}">${html}</div>`);
    pin.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    markers.push(new maplibregl.Marker({ element: pin }).setLngLat([lng, lat]).addTo(map));
  }
  function drawMarkers() {
    updateMapSheet();
    if (!map || !mapReady || !S.me) return;
    markers.forEach((mk) => mk.remove()); markers = [];
    const zones = [], bounds = new maplibregl.LngLatBounds();
    for (const m of S.missions) {
      if (m.lat == null || m.status === 'completed') continue;
      const mine = m.to_id === S.me.id;
      const cls = (m.status === 'submitted' ? 'pin-sub' : mine ? 'pin-in' : 'pin-out') + (S.waypoint === m.id ? ' wp' : '');
      zones.push(circlePoly(m.lat, m.lng, m.radius_m || 150, { color: m.status === 'submitted' ? '#ffd166' : mine ? '#ff4f9a' : '#2de2e6' }));
      addPin(m.lng, m.lat, cls, mine ? '♥' : '✦', () => openMission(m.id));
      bounds.extend([m.lng, m.lat]);
    }
    for (const m of S.memories) {
      const mine = m.to_id === S.me.id, found = !!m.found_at;
      if (mine && !found) zones.push(circlePoly(m.lat, m.lng, m.radius_m || 200, { color: '#c86bff' }));
      addPin(m.lng, m.lat, mine ? (found ? 'pin-memf' : 'pin-mem') : 'pin-memo', mine && !found ? '?' : '📸', () => openMemory(m.id));
      bounds.extend([m.lng, m.lat]);
    }
    map.getSource('zones').setData(fc(zones));
    if (!fitted && !bounds.isEmpty()) {
      if (S.pos) bounds.extend(ll(S.pos));
      map.fitBounds(bounds, { padding: 80, maxZoom: 15, duration: 0 });
      fitted = true;
    }
  }

  // ---- waypoint route (purple GPS line) ----
  let routeKey = '', routeBusy = false;
  async function drawRoute(force) {
    const m = S.missions.find((x) => x.id === S.waypoint) || S.memories.find((x) => x.id === S.waypoint);
    const valid = m && m.lat != null && (m.status ? m.status === 'active' : !m.found_at);
    if (!valid) { S.waypoint = null; S.route = null; if (mapReady) map.getSource('route').setData(fc([])); updateMapSheet(); return; }
    if (!S.pos || !mapReady) { updateMapSheet(); return; }
    const key = m.id + ':' + (S.route?.from ? Math.round(dist(S.route.from, S.pos) / 60) : 'x');
    if (!force && key === routeKey && S.route) return;
    if (routeBusy) return;
    routeBusy = true; routeKey = m.id + ':0';
    const from = { ...S.pos };
    let coords = [ll(from), [m.lng, m.lat]], meters = dist(from, m), secs = null;
    try {
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${m.lng},${m.lat}?overview=full&geometries=geojson`);
      const j = await r.json();
      if (j.routes?.[0]) { coords = j.routes[0].geometry.coordinates; meters = j.routes[0].distance; secs = j.routes[0].duration; }
    } catch { /* straight line fallback */ }
    routeBusy = false;
    if (S.waypoint !== m.id || !mapReady) return;
    S.route = { from, meters, secs };
    map.getSource('route').setData(fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }]));
    updateMapSheet();
  }
  function setWaypoint(id) {
    S.waypoint = id; S.route = null; routeKey = '';
    closeModal(); go('map');
    const m = S.missions.find((x) => x.id === id) || S.memories.find((x) => x.id === id);
    const fly = () => {
      if (!map || !m) return;
      drawMarkers(); drawRoute(true);
      const b = new maplibregl.LngLatBounds([m.lng, m.lat], [m.lng, m.lat]);
      if (S.pos) b.extend(ll(S.pos));
      map.fitBounds(b, { padding: 90, maxZoom: 16 });
    };
    mapReady ? setTimeout(fly, 80) : map && map.once('load', fly);
    if (!S.pos) toast('📡 Turn on location so the GPS can route you there');
  }

  function updateMapSheet() {
    const box = $('#mapSheet'); if (!box || !S.me) return;
    const me = S.me.id;
    const act = S.missions.filter((m) => m.to_id === me && m.status === 'active');
    const hidden = S.memories.filter((m) => m.to_id === me && !m.found_at);
    const wpMem = hidden.find((m) => m.id === S.waypoint);
    if (wpMem) {
      const r = S.route;
      box.innerHTML = `<div class="obj is-wp"><div data-mem="${wpMem.id}"><div class="obj-k">WAYPOINT · MEMORY LANE</div><div class="obj-t">${esc(wpMem.hint)}</div>
        <div class="obj-s">${r ? `🟣 ${fmtDist(r.meters)}${r.secs ? ' · ' + Math.max(1, Math.round(r.secs / 60)) + ' min drive' : ''}` : '📸 hidden memory'}</div></div>
        <button class="btn sm ghost obj-b" data-clearwp>✕</button></div>`;
      return;
    }
    if (!act.length) {
      box.innerHTML = hidden.length
        ? `<div class="obj is-mem"><div data-memlane><div class="obj-k">MEMORY LANE</div><div class="obj-t">${hidden.length} ${hidden.length === 1 ? 'memory' : 'memories'} hidden on your map</div><div class="obj-s">Tap a <b>?</b> to open it, or go there in person</div></div></div>`
        : `<div class="sheet-empty"><div class="obj-k" style="color:var(--teal)">ALL CLEAR</div>No missions waiting for you. <button class="link" data-go="create">Make one for ${esc(pName())} ♥</button></div>`;
      return;
    }
    const wp = act.find((m) => m.id === S.waypoint);
    const withD = act.map((m) => ({ m, d: S.pos && m.lat != null ? dist(S.pos, m) : null })).sort((a, b) => (a.d ?? 1e12) - (b.d ?? 1e12));
    const { m, d } = wp ? { m: wp, d: S.pos ? dist(S.pos, wp) : null } : withD[0];
    const r = wp && S.route;
    const info = r ? `🟣 ${fmtDist(r.meters)}${r.secs ? ' · ' + Math.max(1, Math.round(r.secs / 60)) + ' min drive' : ''}`
      : d != null ? '📍 ' + fmtDist(d) + ' away' : m.lat == null ? '🌐 anywhere' : '';
    box.innerHTML = `<div class="obj ${wp ? 'is-wp' : ''}">
      <div data-open="${m.id}">
        <div class="obj-k">${wp ? 'WAYPOINT SET' : 'CURRENT OBJECTIVE'}</div>
        <div class="obj-t">${esc(m.title)}</div>
        <div class="obj-s"><span class="stars">${stars(m.stars)}</span> · ${info}${act.length > 1 ? ` · +${act.length - 1} more` : ''}${hidden.length ? ` · 📸 ${hidden.length}` : ''}</div>
      </div>
      ${m.lat != null ? (wp ? `<button class="btn sm ghost obj-b" data-clearwp>✕</button>` : `<button class="btn sm obj-b" data-waypoint="${m.id}">GPS</button>`) : ''}
    </div>`;
  }

  function startGeo() {
    if (!navigator.geolocation || watchId != null) return;
    watchId = navigator.geolocation.watchPosition(
      (p) => onPos({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      () => {}, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
  }
  function stopGeo() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; }
  function onPos(p) {
    const first = !S.pos;
    S.pos = p;
    placeMe();
    if (first && map && !fitted) map.jumpTo({ center: ll(p), zoom: 14 });
    updateMapSheet();
    if (S.waypoint) drawRoute();
    checkArrivals();
  }
  function checkArrivals() {
    if (!S.me || !S.pos || $('#cine.show') || S.unlocking) return;
    for (const m of S.memories) {
      if (m.to_id !== S.me.id || m.found_at || S.arrived.has('v:' + m.id)) continue;
      if (dist(S.pos, m) <= (m.radius_m || 200)) { S.arrived.add('v:' + m.id); unlockFlow(m, { lat: S.pos.lat, lng: S.pos.lng }, true); return; }
    }
    for (const m of S.missions) {
      if (m.to_id !== S.me.id || m.status !== 'active' || m.lat == null || S.arrived.has(m.id)) continue;
      if (dist(S.pos, m) <= (m.radius_m || 150)) { S.arrived.add(m.id); showArrival(m); break; }
    }
  }

  /* ================= cinematic overlays ================= */
  function cine(html) {
    const c = $('#cine');
    c.innerHTML = `<div class="bar top"></div><div class="cine-body"><div class="cine-inner">${html}</div></div><div class="bar bot"></div>`;
    c.classList.add('show');
  }
  function closeCine() { const c = $('#cine'); c.classList.remove('show'); c.innerHTML = ''; setTimeout(maybeIntro, 50); }

  function showArrival(m) {
    navigator.vibrate && navigator.vibrate([90, 50, 90]);
    cine(`<div class="cine-k">♥ LOCATION REACHED</div>
      <div class="cine-t">${esc(m.title)}</div>
      ${m.briefing ? `<p class="cine-b">${esc(m.briefing)}</p>` : ''}
      <div class="cine-r">🎁 ${esc(m.reward_title || 'Bragging rights')}</div>
      <div class="cine-a"><button class="btn primary" id="cineGo">Submit evidence</button><button class="btn ghost" id="cineLater">Later</button></div>`);
    $('#cineGo').onclick = () => { closeCine(); openEvidenceForm(m, true); };
    $('#cineLater').onclick = closeCine;
  }

  async function showComplete(m) {
    const s = await store.secret(m.id).catch(() => null);
    navigator.vibrate && navigator.vibrate([60, 40, 60, 40, 200]);
    cine(`${hearts()}
      <div class="cine-done">MISSION COMPLETE</div>
      <div class="cine-t" style="font-size:26px">${esc(m.title)}</div>
      <div class="cine-resp">+${fmtNum(m.tokens)} TOKENS</div>
      <div class="reward-card"><div class="brief-k">REWARD UNLOCKED</div>
        <div class="rc-t">🎁 ${esc(m.reward_title || 'Bragging rights')}</div>
        ${s ? secretHtml(s) : ''}
        ${m.feedback ? `<div class="feedback">💬 ${esc(nameOf(m.from_id))}: “${esc(m.feedback)}”</div>` : ''}
      </div>
      <div class="cine-a"><button class="btn primary big" id="cineOk" style="width:auto">COLLECT</button></div>`);
    $('#cineOk').onclick = closeCine;
  }

  async function showMemory(m, justFound) {
    const s = await store.memorySecret(m.id).catch(() => null);
    if (!s) return toast('This memory is still locked');
    const urls = await photoUrls(s.photo_paths);
    if (justFound) navigator.vibrate && navigator.vibrate([60, 40, 120]);
    cine(`${justFound ? hearts(16) : ''}
      <div class="cine-k" style="color:#d9a6ff">📸 ${justFound ? 'MEMORY UNLOCKED' : 'MEMORY LANE'}${m.date_label ? ' · ' + esc(m.date_label).toUpperCase() : ''}</div>
      <div class="cine-t">${esc(s.title)}</div>
      ${carousel(urls)}
      ${s.note ? `<p class="cine-note">${esc(s.note).replace(/\n/g, '<br>')}</p>` : ''}
      <div class="muted">— ${esc(nameOf(m.from_id))} ♥</div>
      ${justFound && m.tokens ? `<div class="cine-resp">+${fmtNum(m.tokens)} TOKENS</div>` : ''}
      <div class="cine-a"><button class="btn primary" id="cineOk">${justFound ? 'Keep exploring' : 'Close'}</button></div>`);
    $('#cineOk').onclick = closeCine;
  }

  async function unlockFlow(m, args, auto) {
    if (S.unlocking) return;
    S.unlocking = true;
    try {
      await store.unlockMemory(m.id, args);
      closeModal();
      await refresh();
      await showMemory(S.memories.find((x) => x.id === m.id) || m, true);
    } catch (e) { if (!auto) fail(e); } finally { S.unlocking = false; }
  }

  function ticketHtml(r, s, urls) {
    const k = KINDS[r.kind] || KINDS.custom;
    return `<div class="ticket t-${r.kind} ${r.status === 'used' ? 'used' : ''}">
      <div class="ticket-top"><span>${k.e} ${k.label.toUpperCase()}</span><span>No. ${esc(r.id.slice(0, 4).toUpperCase())}</span></div>
      <div class="ticket-k">THIS CARD ENTITLES ${esc(nameOf(r.to_id)).toUpperCase()} TO</div>
      <div class="ticket-t">${esc(r.title)}</div>
      ${r.description ? `<div class="ticket-d">${esc(r.description)}</div>` : ''}
      ${s?.secret ? secretHtml(s.secret) : ''}
      ${carousel(urls)}
      <div class="ticket-sig">${esc(nameOf(r.from_id))} ♥</div>
      ${r.status === 'used' ? `<div class="stamp">REDEEMED</div>` : ''}
    </div>`;
  }
  async function showGift(r) {
    const s = await store.rewardSecret(r.id).catch(() => null);
    const urls = await photoUrls(s?.photo_paths);
    cine(`${hearts(16)}<div class="cine-k" style="color:var(--gold)">🎁 GIFT UNLOCKED</div>
      ${ticketHtml(r, s, urls)}
      <div class="cine-a"><button class="btn primary" id="cineOk">Add to my stash</button></div>`);
    $('#cineOk').onclick = closeCine;
  }

  /* ================= modal ================= */
  function modal(html) {
    const o = $('#overlay');
    o.innerHTML = `<div class="sheet"><button class="x" data-close aria-label="Close">✕</button>${html}</div>`;
    o.classList.add('show'); S.modal = true;
  }
  function closeModal() { const o = $('#overlay'); o.classList.remove('show'); o.innerHTML = ''; S.modal = false; }

  /* ================= missions tab (incl. memory lane) ================= */
  function statusOf(m) {
    const mine = m.to_id === S.me.id;
    if (m.status === 'completed') return ['COMPLETE', 'c-done'];
    if (m.status === 'submitted') return mine ? ['UNDER REVIEW', 'c-review'] : ['REVIEW EVIDENCE', 'c-review'];
    if (mine) return m.feedback ? ['TRY AGAIN', 'c-retry'] : ['ACTIVE', 'c-active'];
    return ['IN PROGRESS', 'c-prog'];
  }
  function card(m) {
    const [st, cls] = statusOf(m);
    const out = m.from_id === S.me.id;
    return `<div class="mcard s-${m.status} ${out ? 'out' : ''}" data-open="${m.id}">
      <div class="mcard-top"><span class="chip ${cls}">${st}</span><span class="stars">${stars(m.stars)}</span></div>
      <div class="mcard-t">${esc(m.title)}</div>
      <div class="mcard-m">${m.lat != null ? '📍 ' + esc(m.place_name || 'Pinned location') : '🌐 Anywhere'}${m.reward_title ? ' · 🎁 ' + esc(m.reward_title) : ''}</div>
      <div class="mcard-f">${out ? 'To ' + esc(nameOf(m.to_id)) : 'From ' + esc(nameOf(m.from_id))} · +${fmtNum(m.tokens)} tokens${m.due_at && m.status !== 'completed' ? ' · ⏱ ' + fmtWhen(m.due_at) : ''}</div>
    </div>`;
  }
  function memCard(m) {
    const mine = m.to_id === S.me.id, found = !!m.found_at;
    const d = S.pos ? dist(S.pos, m) : null;
    return `<div class="memcard ${found ? 'found' : ''} ${mine ? '' : 'out'}" data-mem="${m.id}">
      <div class="mem-thumb" data-thumb="${found || !mine ? m.id : ''}">${mine && !found ? '?' : '📸'}</div>
      <div class="mem-body">
        <div class="mem-d">${esc(m.date_label || '')}</div>
        <div class="mem-t" data-mtitle="${found || !mine ? m.id : ''}">${esc(m.hint)}</div>
        <div class="muted">${mine ? (found ? `Found ${fmtWhen(m.found_at)}` : `${d != null ? fmtDist(d) + ' away · ' : ''}+${fmtNum(m.tokens)} tokens`)
          : (found ? `✔ ${esc(pName())} found it` : `Hidden · not found yet`)}</div>
      </div></div>`;
  }
  function renderMissions() {
    const me = S.me.id;
    const groups = {
      incoming: S.missions.filter((m) => m.to_id === me && m.status !== 'completed'),
      sent: S.missions.filter((m) => m.from_id === me && m.status !== 'completed'),
      done: S.missions.filter((m) => m.status === 'completed'),
    };
    const memIn = S.memories.filter((m) => m.to_id === me), memOut = S.memories.filter((m) => m.from_id === me);
    const foundN = memIn.filter((m) => m.found_at).length;
    const badge = {
      incoming: groups.incoming.filter((m) => m.status === 'active').length,
      sent: groups.sent.filter((m) => m.status === 'submitted').length,
      memories: memIn.length - foundN,
    };
    const empty = {
      incoming: 'No missions for you right now. Suspiciously quiet…',
      sent: `You haven't sent anything. <button class="link" data-go="create">Make a mission ♥</button>`,
      done: 'Completed missions show up here.',
    };
    const segs = [['incoming', 'For me'], ['sent', 'Sent'], ['done', 'Done'], ['memories', '📸 Memories']];
    let body;
    if (S.filter === 'memories') {
      body = `<div class="mem-progress"><div class="mem-bar"><span style="width:${memIn.length ? (foundN / memIn.length) * 100 : 0}%"></span></div>
          <div class="muted">${foundN} of ${memIn.length} memories found</div></div>
        <div class="list">${memIn.length ? memIn.map(memCard).join('') : `<div class="empty">No memories hidden for you yet.</div>`}</div>
        ${S.partner ? `<h3 class="h">Memories you hid for ${esc(pName())}</h3>
          <div class="list">${memOut.length ? memOut.map(memCard).join('') : `<div class="empty">Hide your old date spots for ${esc(pName())} to find. <button class="link" data-newmem>Add a memory ♥</button></div>`}</div>` : ''}`;
    } else {
      const list = groups[S.filter];
      body = `<div class="list">${list.length ? list.map(card).join('') : `<div class="empty">${empty[S.filter]}</div>`}</div>`;
    }
    $('#view').innerHTML = `<h1 class="title">Missions</h1>
      <div class="seg" id="mseg">${segs.map(([k, l]) => `<button data-f="${k}" class="${S.filter === k ? 'on' : ''}">${l}${badge[k] ? `<span class="badge">${badge[k]}</span>` : ''}</button>`).join('')}</div>
      ${body}`;
    $('#mseg').onclick = (e) => { const f = e.target.closest('[data-f]')?.dataset.f; if (f) { S.filter = f; renderMissions(); } };
    // Fill in revealed titles + thumbnails for memories we're allowed to see
    $$('[data-thumb]').forEach(async (th) => {
      const id = th.dataset.thumb; if (!id) return;
      const s = await store.memorySecret(id).catch(() => null); if (!s || !th.isConnected) return;
      const t = $(`[data-mtitle="${id}"]`); if (t) t.textContent = s.title;
      const u = s.photo_paths?.[0] && (await store.photoUrl(s.photo_paths[0]).catch(() => null));
      if (u && th.isConnected) th.innerHTML = `<img src="${esc(u)}" alt="">`;
    });
  }

  /* ================= mission detail ================= */
  async function openMission(id) {
    const m = S.missions.find((x) => x.id === id);
    if (!m) return;
    const isTo = m.to_id === S.me.id, isFrom = m.from_id === S.me.id;
    const d = S.pos && m.lat != null ? dist(S.pos, m) : null;
    const [st, stc] = statusOf(m);
    modal(`
      <div class="m-k">${isTo ? 'MISSION FROM ' + esc(nameOf(m.from_id)).toUpperCase() : 'MISSION FOR ' + esc(nameOf(m.to_id)).toUpperCase()}</div>
      <h2 class="m-t">${esc(m.title)}</h2>
      <div class="m-row"><span class="stars big">${stars(m.stars)}</span><span class="chip c-done">+${fmtNum(m.tokens)} TOKENS</span><span class="chip ${stc}">${st}</span></div>
      ${m.briefing ? `<div class="brief"><div class="brief-k">BRIEFING</div><p>${esc(m.briefing).replace(/\n/g, '<br>')}</p></div>` : ''}
      ${m.lat != null ? `<div class="loc">📍 <b>${esc(m.place_name || 'Pinned location')}</b>
          <div class="muted">Within ${m.radius_m || 150} m${d != null ? ` · you're ${fmtDist(d)} away` : ''}</div>
          <div class="loc-a">${isTo && m.status === 'active' ? `<button class="btn sm wp-btn" data-waypoint="${m.id}">🟣 Set waypoint</button>` : ''}
          <a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}">Google Maps ↗</a></div></div>`
        : `<div class="loc">🌐 Can be completed anywhere</div>`}
      ${m.due_at ? `<div class="muted">⏱ Due ${fmtWhen(m.due_at)}</div>` : ''}
      <div class="reward">🎁 <b>Reward:</b> ${esc(m.reward_title || 'Bragging rights')}<div id="secretBox"></div></div>
      ${m.feedback ? `<div class="feedback">💬 ${esc(nameOf(m.from_id))}: “${esc(m.feedback)}”</div>` : ''}
      <div id="evidenceBox"></div>
      <div class="actions" id="mActions"></div>`);

    const acts = $('#mActions');
    if (isTo && m.status === 'active') {
      acts.innerHTML = `${m.lat != null ? `<button class="btn" id="checkIn">📡 I'm here — check my GPS</button>` : ''}
        <button class="btn primary big" id="proofBtn">SUBMIT EVIDENCE</button>`;
      $('#proofBtn').onclick = () => openEvidenceForm(m);
      const ci = $('#checkIn');
      if (ci) ci.onclick = async () => {
        ci.disabled = true; ci.textContent = '📡 Locating…';
        const p = await getPos();
        ci.disabled = false; ci.textContent = "📡 I'm here — check my GPS";
        if (!p) return toast('📡 Could not get your location. Allow location access, or submit remotely.');
        onPos(p);
        const dd = dist(p, m);
        if (dd <= (m.radius_m || 150)) { closeModal(); S.arrived.add(m.id); showArrival(m); }
        else toast(`Not there yet: ${fmtDist(dd)} away`);
      };
    } else if (isTo && m.status === 'submitted') {
      acts.innerHTML = `<div class="muted" style="text-align:center">⏳ Waiting for ${esc(nameOf(m.from_id))} to review your evidence…</div>`;
    } else if (isFrom && m.status === 'submitted') {
      acts.innerHTML = `<div class="form"><label>Message to ${esc(nameOf(m.to_id))} (optional)<input id="fb" maxlength="200" placeholder="Nailed it 😍 / Almost…"></label></div>
        <div class="row"><button class="btn bad" id="rejBtn">✖ Send back</button><button class="btn good" id="okBtn">✔ Approve</button></div>`;
      const act = async (ok) => {
        $('#okBtn').disabled = $('#rejBtn').disabled = true;
        try {
          await store.review(m.id, ok, $('#fb').value.trim() || (ok ? null : 'Not quite — try again!'));
          closeModal(); toast(ok ? '🎁 Approved! Their reward and tokens are unlocked.' : '↩ Sent back for another try'); refresh();
        } catch (e) { fail(e); $('#okBtn').disabled = $('#rejBtn').disabled = false; }
      };
      $('#okBtn').onclick = () => act(true);
      $('#rejBtn').onclick = () => act(false);
    } else if (isFrom && m.status === 'active') {
      acts.innerHTML = `<button class="btn bad" id="cancelBtn">Cancel mission</button>`;
      $('#cancelBtn').onclick = async () => {
        if (!confirm('Cancel this mission? It will be deleted for both of you.')) return;
        try { await store.cancel(m.id); closeModal(); toast('Mission cancelled'); refresh(); } catch (e) { fail(e); }
      };
    }

    if (isFrom || m.status === 'completed') {
      const s = await store.secret(m.id).catch(() => null);
      const box = $('#secretBox');
      if (s && box) box.innerHTML = isFrom && m.status !== 'completed'
        ? `<div class="secret locked">🔒 Hidden from them until complete: <code>${esc(s)}</code></div>` : secretHtml(s);
    } else if ($('#secretBox') && m.reward_title) $('#secretBox').innerHTML = `<div class="secret locked">🔒 Secret unlocks when the mission is complete</div>`;

    if (m.status !== 'active' && (m.evidence_note || m.evidence_path)) {
      const url = await store.photoUrl(m.evidence_path).catch(() => null);
      const box = $('#evidenceBox');
      if (box) box.innerHTML = `<div class="evidence"><div class="brief-k">EVIDENCE</div>
        ${url ? `<img src="${esc(url)}" alt="Evidence photo">` : ''}
        ${m.evidence_note ? `<p>${esc(m.evidence_note)}</p>` : ''}
        ${m.lat != null ? `<div class="${m.gps_verified ? 'ok' : 'warn'}" style="margin-top:8px">${m.gps_verified ? '✔ GPS verified on location' : '⚠ Logged remotely — GPS not verified'}</div>` : ''}
        ${m.submitted_at ? `<div class="muted">Submitted ${fmtWhen(m.submitted_at)}</div>` : ''}</div>`;
    }
  }

  function openEvidenceForm(m, fromArrival) {
    modal(`<div class="m-k">SUBMIT EVIDENCE</div><h2 class="m-t">${esc(m.title)}</h2>
      <form id="evForm" class="form">
        <label class="photo-drop"><input type="file" accept="image/*" id="photoIn" hidden>
          <span id="photoLbl">📸 Tap to add a photo</span><img id="photoPrev" alt="" hidden></label>
        <label>Note<textarea id="evNote" rows="3" maxlength="500" placeholder="How did it go? 😏"></textarea></label>
        <div id="gpsStatus" class="muted">${m.lat != null ? '📡 Checking your location…' : '🌐 No location needed for this one'}</div>
        <div class="actions"><button class="btn primary big" id="evSubmit">SEND EVIDENCE</button></div>
      </form>`);
    let blob = null;
    const gps = { lat: null, lng: null, ok: false };
    $('#photoIn').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        blob = await resizeImage(f, PHOTO_MAX, PHOTO_Q);
        const prev = $('#photoPrev');
        prev.src = URL.createObjectURL(blob); prev.hidden = false; $('#photoLbl').hidden = true;
      } catch (err) { fail(err); }
    };
    if (m.lat != null) {
      (fromArrival && S.pos ? Promise.resolve(S.pos) : getPos()).then((p) => {
        const box = $('#gpsStatus'); if (!box) return;
        if (!p) { box.className = 'warn'; box.textContent = "⚠ Couldn't get GPS. You can still log it remotely."; return; }
        gps.lat = p.lat; gps.lng = p.lng;
        const d = dist(p, m); gps.ok = d <= (m.radius_m || 150);
        box.className = gps.ok ? 'ok' : 'warn';
        box.textContent = gps.ok ? "✔ You're on location: GPS verified" : `⚠ You're ${fmtDist(d)} away. This will be logged as remote (unverified).`;
      });
    }
    $('#evForm').onsubmit = async (e) => {
      e.preventDefault();
      const note = $('#evNote').value.trim();
      if (!blob && !note) return toast('Add a photo or a note as evidence 📸');
      const btn = $('#evSubmit'); btn.disabled = true; btn.textContent = 'SENDING…';
      try {
        await store.submitEvidence(m.id, { blob, note, lat: gps.lat, lng: gps.lng, gps: gps.ok });
        closeModal(); toast(`📨 Evidence sent to ${nameOf(m.from_id)}!`); refresh();
      } catch (err) { fail(err); btn.disabled = false; btn.textContent = 'SEND EVIDENCE'; }
    };
  }

  /* ================= memory detail ================= */
  async function openMemory(id) {
    const m = S.memories.find((x) => x.id === id);
    if (!m) return;
    const mine = m.to_id === S.me.id;
    if (mine && m.found_at) return showMemory(m, false);
    const d = S.pos ? dist(S.pos, m) : null;
    if (mine) {
      modal(`<div class="m-k" style="color:#d9a6ff">📸 MEMORY LANE${m.date_label ? ' · ' + esc(m.date_label).toUpperCase() : ''}</div>
        <h2 class="m-t">${esc(m.hint)}</h2>
        <div class="m-row"><span class="chip c-done">+${fmtNum(m.tokens)} TOKENS</span>${d != null ? `<span class="muted">📍 ${fmtDist(d)} away</span>` : ''}</div>
        ${m.question
          ? `<div class="brief"><div class="brief-k">UNLOCK IT FROM HOME</div><p>${esc(m.question)}</p>
             <form id="ansForm" class="search"><input id="ans" placeholder="Your answer…" autocomplete="off"><button class="btn sm primary">Unlock</button></form></div>`
          : `<div class="actions"><button class="btn primary big" id="openMem">OPEN THIS MEMORY 💗</button></div>`}
        <div class="loc"><div class="muted">Or go there in person. It opens on its own when you're within ${m.radius_m || 200} m.</div>
          <div class="loc-a"><button class="btn sm wp-btn" data-waypoint="${m.id}">🟣 Set waypoint</button></div></div>`);
      const om = $('#openMem');
      if (om) om.onclick = () => { om.disabled = true; unlockFlow(m, {}).finally(() => { if (om.isConnected) om.disabled = false; }); };
      const af = $('#ansForm');
      if (af) af.onsubmit = (e) => { e.preventDefault(); const g = $('#ans').value.trim(); if (g) unlockFlow(m, { guess: g }); };
      return;
    }
    // Sender's view
    modal(`<div class="m-k" style="color:#d9a6ff">MEMORY YOU HID FOR ${esc(pName()).toUpperCase()}</div>
      <h2 class="m-t" id="mmTitle">${esc(m.hint)}</h2>
      <div class="m-row"><span class="chip ${m.found_at ? 'c-done' : 'c-prog'}">${m.found_at ? 'FOUND ' + fmtWhen(m.found_at).toUpperCase() : 'NOT FOUND YET'}</span><span class="chip">+${fmtNum(m.tokens)} TOKENS</span></div>
      <div class="brief"><div class="brief-k">WHAT THEY SEE ON THE MAP</div><p>“${esc(m.hint)}”${m.date_label ? ' · ' + esc(m.date_label) : ''}</p>
        ${m.question ? `<p class="muted">Question: ${esc(m.question)}</p>` : '<p class="muted">Can be opened from anywhere.</p>'}</div>
      <div id="mmBody" class="muted">Loading…</div>
      ${!m.found_at ? `<div class="actions"><button class="btn bad" id="delMem">Delete memory</button></div>` : ''}`);
    const s = await store.memorySecret(m.id).catch(() => null);
    const urls = await photoUrls(s?.photo_paths);
    const body = $('#mmBody');
    if (body && s) body.outerHTML = `<div class="brief"><div class="brief-k">WHAT UNLOCKS</div><p><b>${esc(s.title)}</b></p>${carousel(urls)}${s.note ? `<p>${esc(s.note)}</p>` : ''}${s.answer ? `<p class="muted">Answer: ${esc(s.answer)}</p>` : ''}</div>`;
    const dm = $('#delMem');
    if (dm) dm.onclick = async () => {
      if (!confirm('Delete this memory?')) return;
      try { await store.deleteMemory(m.id); closeModal(); refresh(); } catch (e) { fail(e); }
    };
  }

  /* ================= gift detail ================= */
  function giftCard(r) {
    const k = KINDS[r.kind] || KINDS.custom;
    const forMe = r.to_id === S.me.id;
    const can = (S.me.tokens || 0) >= r.cost;
    const price = r.status === 'available' ? (r.cost ? '♥ ' + fmtNum(r.cost) : 'FREE') : r.status === 'bought' ? (forMe ? 'READY TO USE' : 'UNLOCKED') : 'REDEEMED';
    return `<div class="gift g-${r.kind} s-${r.status} ${forMe && r.status === 'available' && !can ? 'cant' : ''}" data-gift="${r.id}">
      <div class="gift-e">${k.e}</div>
      <div class="gift-k">${k.label}</div>
      <div class="gift-t">${esc(r.title)}</div>
      <div class="gift-c">${price}</div>
    </div>`;
  }
  async function openGift(id) {
    const r = S.rewards.find((x) => x.id === id);
    if (!r) return;
    const k = KINDS[r.kind] || KINDS.custom;
    const forMe = r.to_id === S.me.id;
    if (forMe && r.status === 'available') {
      const need = r.cost - (S.me.tokens || 0);
      modal(`<div class="m-k">${k.e} ${k.label.toUpperCase()} · FROM ${esc(pName()).toUpperCase()}</div>
        <h2 class="m-t">${esc(r.title)}</h2>
        ${r.description ? `<div class="brief"><p>${esc(r.description)}</p></div>` : ''}
        <div class="locked-box">🔒 What's inside stays hidden until you unlock it</div>
        <div class="actions">${need > 0
          ? `<button class="btn big" disabled>♥ ${fmtNum(r.cost)} · NEED ${fmtNum(need)} MORE</button><div class="muted" style="text-align:center">Earn tokens by finishing missions and finding memories.</div>`
          : `<button class="btn primary big" id="buyBtn">UNLOCK FOR ${r.cost ? '♥ ' + fmtNum(r.cost) : 'FREE'}</button>`}</div>`);
      const b = $('#buyBtn');
      if (b) b.onclick = async () => {
        b.disabled = true;
        try {
          await store.buyReward(r.id); closeModal(); await refresh();
          showGift(S.rewards.find((x) => x.id === r.id) || r);
        } catch (e) { fail(e); b.disabled = false; }
      };
      return;
    }
    modal(`<div class="m-k">${forMe ? 'YOUR STASH' : 'GIFT FOR ' + esc(pName()).toUpperCase()}</div><div id="tk" class="muted">Loading…</div><div class="actions" id="gActs"></div>`);
    const s = await store.rewardSecret(r.id).catch(() => null);
    const urls = await photoUrls(s?.photo_paths);
    const tk = $('#tk'); if (!tk) return;
    tk.outerHTML = ticketHtml(r, s, urls);
    const acts = $('#gActs');
    if (forMe && r.status === 'bought') {
      acts.innerHTML = `<button class="btn primary big" id="useBtn">USE IT NOW 💌</button><div class="muted" style="text-align:center">${esc(pName())} gets notified to make it happen.</div>`;
      $('#useBtn').onclick = async () => {
        if (!confirm(`Redeem “${r.title}” now?`)) return;
        try { await store.useReward(r.id); closeModal(); toast(`💌 Sent! ${pName()} knows it's time.`); refresh(); } catch (e) { fail(e); }
      };
    } else if (!forMe) {
      acts.innerHTML = `<div class="muted" style="text-align:center">${r.status === 'available' ? `Waiting in ${esc(pName())}'s shop for ♥ ${fmtNum(r.cost)}` : r.status === 'bought' ? `${esc(pName())} unlocked it ${r.bought_at ? fmtWhen(r.bought_at) : ''}` : `Redeemed ${r.used_at ? fmtWhen(r.used_at) : ''}`}</div>
        ${r.status === 'available' ? '<button class="btn bad" id="delGift">Remove from shop</button>' : ''}`;
      const dg = $('#delGift');
      if (dg) dg.onclick = async () => { if (!confirm('Remove this gift?')) return; try { await store.deleteReward(r.id); closeModal(); refresh(); } catch (e) { fail(e); } };
    }
  }

  /* ================= create tab ================= */
  function locHtml({ toggle, radius, placeName, legend, note }) {
    return `<fieldset class="card"><legend>${legend}</legend>
      ${note ? `<div class="muted" style="margin-bottom:6px">${note}</div>` : ''}
      ${toggle ? `<label class="switch"><input type="checkbox" name="useLoc" checked> They have to go somewhere (GPS check-in)</label>` : ''}
      <div id="locBox">
        <div class="search"><input id="placeQ" placeholder="Search a place or address…"><button type="button" class="btn sm" id="placeGo">Search</button><button type="button" class="btn sm" id="placeMe" title="Use my location">◎</button></div>
        <div id="placeRes" class="results"></div>
        <div id="pickMap" class="pickmap"></div>
        <div class="muted" id="pickInfo">Tap the map to drop the pin.</div>
        ${placeName ? `<label>Place name<input name="place_name" maxlength="80" placeholder="e.g. Our coffee spot"></label>` : ''}
        <label>Pop-up radius: <b id="radV">${radius}</b> m<input type="range" name="radius_m" min="30" max="1000" step="10" value="${radius}"></label>
      </div></fieldset>`;
  }
  function mountPicker(f) {
    let pick = null, pin = null, ready = false;
    const drawRing = () => {
      if (!pickMap || !ready || !pick) return;
      pickMap.getSource('ring').setData(fc([circlePoly(pick.lat, pick.lng, +f.radius_m.value)]));
    };
    const setPick = (lat, lng, label) => {
      if (!pickMap) return;
      pick = { lat, lng };
      if (pin) pin.setLngLat([lng, lat]);
      else pin = new maplibregl.Marker({ element: el('pin-wrap', '<div class="pin pin-in">♥</div>') }).setLngLat([lng, lat]).addTo(pickMap);
      drawRing();
      pickMap.easeTo({ center: [lng, lat], zoom: Math.max(pickMap.getZoom(), 15) });
      $('#pickInfo').textContent = `📍 Pin set (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
      if (label && f.place_name && !f.place_name.value) f.place_name.value = label;
    };
    if (pickMap) { pickMap.remove(); pickMap = null; }
    if (window.maplibregl) {
      pickMap = makeMap('pickMap', centerOf(), S.pos ? 14 : 11);
      pickMap.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
      pickMap.on('load', () => {
        pickMap.addSource('ring', { type: 'geojson', data: fc([]) });
        pickMap.addLayer({ id: 'ring-fill', type: 'fill', source: 'ring', paint: { 'fill-color': '#ff4f9a', 'fill-opacity': 0.2 } });
        pickMap.addLayer({ id: 'ring-line', type: 'line', source: 'ring', paint: { 'line-color': '#ff4f9a', 'line-width': 2 } });
        ready = true; drawRing();
      });
      pickMap.on('click', (e) => setPick(e.lngLat.lat, e.lngLat.lng));
    }
    f.radius_m.oninput = () => { $('#radV').textContent = f.radius_m.value; drawRing(); };
    if (f.useLoc) f.useLoc.onchange = () => { $('#locBox').hidden = !f.useLoc.checked; if (f.useLoc.checked) setTimeout(() => pickMap && pickMap.resize(), 50); };
    $('#placeMe').onclick = async () => {
      const p = S.pos || (await getPos());
      if (!p) return toast('📡 Allow location access to use your spot');
      setPick(p.lat, p.lng);
    };
    const search = async () => {
      const q = $('#placeQ').value.trim(); if (!q) return;
      const res = $('#placeRes'); res.innerHTML = '<div class="muted">Searching…</div>';
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
        const list = await r.json();
        if (!list.length) { res.innerHTML = '<div class="muted">No places found. Try tapping the map instead.</div>'; return; }
        res.innerHTML = list.map((p, i) => `<button type="button" data-i="${i}">${esc(p.display_name)}</button>`).join('');
        res.onclick = (e) => {
          const b = e.target.closest('[data-i]'); if (!b) return;
          const p = list[+b.dataset.i];
          setPick(+p.lat, +p.lon, p.display_name.split(',')[0]);
          res.innerHTML = '';
        };
      } catch { res.innerHTML = '<div class="muted">Search failed. Tap the map to drop a pin instead.</div>'; }
    };
    $('#placeGo').onclick = search;
    $('#placeQ').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } };
    return () => pick;
  }
  const photosHtml = (id, label) => `<div class="muted">${label}</div><div class="photos" id="${id}"><label class="ph-add"><input type="file" accept="image/*" multiple hidden><b>＋</b><span>Add photos</span></label></div>`;
  function mountPhotos(id, max) {
    const blobs = [], box = $('#' + id), add = box.querySelector('.ph-add'), input = box.querySelector('input');
    input.onchange = async (e) => {
      for (const f of [...e.target.files]) {
        if (blobs.length >= max) { toast(`Up to ${max} photos`); break; }
        try {
          const b = await resizeImage(f, PHOTO_MAX, PHOTO_Q);
          blobs.push(b);
          const th = el('ph', `<img src="${URL.createObjectURL(b)}" alt=""><button type="button" class="ph-x" aria-label="Remove">✕</button>`);
          th.querySelector('.ph-x').onclick = () => { blobs.splice(blobs.indexOf(b), 1); th.remove(); };
          box.insertBefore(th, add);
        } catch (err) { fail(err); }
      }
      input.value = '';
    };
    return blobs;
  }
  async function uploadAll(blobs, bucket) {
    const out = [];
    for (const b of blobs) out.push(await store.uploadPhoto(b, bucket));
    return out;
  }
  const tokenOpts = (vals, def) => vals.map((v) => `<option value="${v}" ${v === def ? 'selected' : ''}>${v ? '♥ ' + v.toLocaleString() : 'Free'}</option>`).join('');

  function renderCreate() {
    if (pickMap) { pickMap.remove(); pickMap = null; }
    if (!S.partner) {
      $('#view').innerHTML = `<h1 class="title">Create</h1>
        <div class="card"><p>Pair up with your partner first so everything knows where to go.</p><button class="btn primary" data-go="me">Pair up ♥</button></div>`;
      return;
    }
    const pre = S.prefill; S.prefill = null;
    if (pre?.mode) S.createMode = pre.mode;
    $('#view').innerHTML = `<h1 class="title">Create</h1><div class="sub">for ${esc(S.partner.name)} ♥</div>
      <div class="seg" id="cseg">${[['mission', '🎯 Mission'], ['memory', '📸 Memory'], ['gift', '🎁 Gift']].map(([k, l]) => `<button data-c="${k}" class="${S.createMode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div id="cbody"></div>`;
    $('#cseg').onclick = (e) => { const c = e.target.closest('[data-c]')?.dataset.c; if (c && c !== S.createMode) { S.createMode = c; renderCreate(); } };
    ({ mission: formMission, memory: formMemory, gift: formGift })[S.createMode]($('#cbody'), pre || {});
  }
  function doneCreating(msg, tab, filter) {
    toast(msg);
    if (pickMap) { pickMap.remove(); pickMap = null; }
    if (filter) S.filter = filter;
    go(tab); refresh();
  }

  function formMission(box, pre) {
    const wish = S.partner.wishlist || [];
    box.innerHTML = `<div class="muted">Need an idea?</div>
      <div class="chips scroll" id="tpls">${TEMPLATES.map((t, i) => `<button class="chip-btn" data-t="${i}">${esc(t.t)}</button>`).join('')}</div>
      <form id="createForm" class="form">
        <label>Mission name<input name="title" required maxlength="80" placeholder="Operation: …"></label>
        <label>Briefing<textarea name="briefing" rows="4" maxlength="800" placeholder="What do they have to do? What counts as proof?"></textarea></label>
        <label>Difficulty<div class="starpick" id="starPick">${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-s="${i}" aria-label="${i} stars">★</button>`).join('')}</div></label>
        <label>Tokens earned<select name="tokens">${tokenOpts([50, 100, 250, 500, 1000], 250)}</select></label>
        <fieldset class="card"><legend>🎁 Bonus reward (optional)</legend>
          <label>What they win<input name="reward_title" maxlength="100" placeholder="e.g. $25 Starbucks gift card"></label>
          ${wish.length ? `<div class="muted">${esc(S.partner.name)}'s wishlist:</div><div class="chips" id="wishPick">${wish.map((w) => `<button type="button" class="chip-btn" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : ''}
          <label>Secret code or link <span class="muted">(hidden until they complete it)</span><input name="reward_secret" maxlength="500" placeholder="Gift card code, link, or a sweet message"></label>
        </fieldset>
        ${locHtml({ toggle: true, radius: 150, placeName: true, legend: '📍 Location' })}
        <label>Deadline <span class="muted">(optional)</span><input type="datetime-local" name="due_at"></label>
        <button class="btn primary big" id="sendBtn">SEND MISSION 💌</button>
      </form>`;
    const f = $('#createForm');
    let starsVal = 2;
    const paint = () => $$('#starPick button').forEach((b) => b.classList.toggle('on', +b.dataset.s <= starsVal));
    paint();
    $('#starPick').onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) { starsVal = +b.dataset.s; paint(); } };
    $('#tpls').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; const t = TEMPLATES[+b.dataset.t]; f.title.value = t.t; f.briefing.value = t.b; starsVal = t.s; paint(); };
    $('#wishPick') && ($('#wishPick').onclick = (e) => { const b = e.target.closest('[data-w]'); if (b) f.reward_title.value = b.dataset.w; });
    if (pre.reward) f.reward_title.value = pre.reward;
    const getPick = mountPicker(f);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const useLoc = f.useLoc.checked, pick = getPick();
      if (useLoc && !pick) return toast('📍 Drop a pin on the map, or switch off the location requirement');
      const m = {
        to_id: S.partner.id, title: f.title.value.trim(), briefing: f.briefing.value.trim() || null,
        stars: starsVal, tokens: +f.tokens.value, reward_title: f.reward_title.value.trim() || null,
        place_name: useLoc ? f.place_name.value.trim() || null : null,
        lat: useLoc ? pick.lat : null, lng: useLoc ? pick.lng : null, radius_m: +f.radius_m.value,
        due_at: f.due_at.value ? new Date(f.due_at.value).toISOString() : null,
      };
      const btn = $('#sendBtn'); btn.disabled = true; btn.textContent = 'SENDING…';
      try {
        await store.createMission(m, f.reward_secret.value.trim() || null);
        doneCreating(`💌 Mission sent to ${S.partner.name}!`, 'missions', 'sent');
      } catch (err) { fail(err); btn.disabled = false; btn.textContent = 'SEND MISSION 💌'; }
    };
  }

  function formMemory(box) {
    box.innerHTML = `<div class="card tip-card">📸 Hide one of your old date spots on ${esc(S.partner.name)}'s map. They see a <b>?</b> with your hint. Opening it reveals your photos and note, and earns tokens.</div>
      <form id="createForm" class="form">
        <label>Map hint <span class="muted">(what they see before opening it)</span><input name="hint" required maxlength="80" placeholder="Where it all started…"></label>
        <label>When <span class="muted">(optional)</span><input name="date_label" maxlength="40" placeholder="June 2023"></label>
        <label>Revealed title<input name="title" required maxlength="100" placeholder="Our first date"></label>
        ${photosHtml('memPhotos', 'Photos of you two from back then (up to 8)')}
        <label>Your note<textarea name="note" rows="4" maxlength="1500" placeholder="What you remember about this day…"></textarea></label>
        ${locHtml({ toggle: false, radius: 200, placeName: false, legend: '📍 Where was it?', note: 'Drop the pin on the spot. It opens on its own if they go near it.' })}
        <fieldset class="card"><legend>🔐 Unlock rule</legend>
          <label class="switch"><input type="checkbox" name="useQ"> Make them answer a question to open it from home</label>
          <div id="qBox" hidden>
            <label>Question<input name="question" maxlength="140" placeholder="What did we order here?"></label>
            <label>Answer <span class="muted">(not case-sensitive; separate options with /)</span><input name="answer" maxlength="140" placeholder="sushi / california rolls"></label>
          </div>
          <div class="muted" id="qHelp">Without a question, they can open it from anywhere just by finding the ? on the map.</div>
        </fieldset>
        <label>Tokens for finding it<select name="tokens">${tokenOpts([50, 100, 250, 500], 100)}</select></label>
        <button class="btn primary big" id="sendBtn">HIDE THIS MEMORY 📸</button>
      </form>`;
    const f = $('#createForm');
    const blobs = mountPhotos('memPhotos', 8);
    const getPick = mountPicker(f);
    f.useQ.onchange = () => { $('#qBox').hidden = !f.useQ.checked; $('#qHelp').hidden = f.useQ.checked; f.question.required = f.answer.required = f.useQ.checked; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const pick = getPick();
      if (!pick) return toast('📍 Drop a pin where this memory happened');
      const btn = $('#sendBtn'); btn.disabled = true; btn.textContent = blobs.length ? 'UPLOADING PHOTOS…' : 'SAVING…';
      try {
        const photo_paths = await uploadAll(blobs, 'vault');
        await store.createMemory(
          { to_id: S.partner.id, hint: f.hint.value.trim(), date_label: f.date_label.value.trim() || null, lat: pick.lat, lng: pick.lng,
            radius_m: +f.radius_m.value, question: f.useQ.checked ? f.question.value.trim() : null, tokens: +f.tokens.value },
          { title: f.title.value.trim(), note: f.note.value.trim() || null, answer: f.useQ.checked ? f.answer.value.trim() : null, photo_paths });
        doneCreating(`📸 Memory hidden on ${S.partner.name}'s map!`, 'missions', 'memories');
      } catch (err) { fail(err); btn.disabled = false; btn.textContent = 'HIDE THIS MEMORY 📸'; }
    };
  }

  function formGift(box, pre) {
    let kind = pre.kind || 'iou';
    box.innerHTML = `<div class="card tip-card">🎁 Stock ${esc(S.partner.name)}'s gift shop. They spend the tokens they earn to unlock it. Anything in the secret fields and photos stays hidden until then.</div>
      <div class="kind-pick" id="kindPick">${Object.entries(KINDS).map(([k, v]) => `<button type="button" data-k="${k}"><span>${v.e}</span>${v.label}</button>`).join('')}</div>
      <div class="chips" id="ideas"></div>
      <form id="createForm" class="form">
        <label>Gift<input name="title" required maxlength="100" placeholder="One back massage, no time limit"></label>
        <label>Description <span class="muted">(shown in the shop)</span><input name="description" maxlength="200" placeholder="Redeem anytime. Yes, even right now."></label>
        <label>Price<select name="cost">${tokenOpts([0, 50, 100, 250, 500, 1000, 2500], 100)}</select></label>
        <fieldset class="card"><legend>🔒 Hidden until unlocked</legend>
          <label><span id="secretLbl"></span><textarea name="secret" rows="2" maxlength="1000"></textarea></label>
          ${photosHtml('giftPhotos', 'Secret photos (optional, up to 8)')}
        </fieldset>
        <button class="btn primary big" id="sendBtn">ADD TO THEIR SHOP 🎁</button>
      </form>`;
    const f = $('#createForm');
    const blobs = mountPhotos('giftPhotos', 8);
    const paint = () => {
      $$('#kindPick button').forEach((b) => b.classList.toggle('on', b.dataset.k === kind));
      $('#ideas').innerHTML = KINDS[kind].ideas.map((i) => `<button type="button" class="chip-btn" data-idea="${esc(i)}">${esc(i)}</button>`).join('');
      $('#secretLbl').textContent = KINDS[kind].hint;
    };
    paint();
    $('#kindPick').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { kind = b.dataset.k; paint(); } };
    $('#ideas').onclick = (e) => { const b = e.target.closest('[data-idea]'); if (b) f.title.value = b.dataset.idea; };
    if (pre.title) f.title.value = pre.title;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#sendBtn'); btn.disabled = true; btn.textContent = blobs.length ? 'UPLOADING PHOTOS…' : 'SAVING…';
      try {
        const photo_paths = await uploadAll(blobs, 'vault');
        await store.createReward(
          { to_id: S.partner.id, kind, title: f.title.value.trim(), description: f.description.value.trim() || null, cost: +f.cost.value },
          { secret: f.secret.value.trim() || null, photo_paths });
        doneCreating(`🎁 Added to ${S.partner.name}'s shop!`, 'shop');
      } catch (err) { fail(err); btn.disabled = false; btn.textContent = 'ADD TO THEIR SHOP 🎁'; }
    };
  }

  /* ================= shop ================= */
  function renderShop() {
    const me = S.me.id, pn = esc(pName());
    const forMe = S.rewards.filter((r) => r.to_id === me);
    const avail = forMe.filter((r) => r.status === 'available').sort((a, b) => a.cost - b.cost);
    const owned = forMe.filter((r) => r.status !== 'available').sort((a, b) => (a.status === 'used') - (b.status === 'used'));
    const made = S.rewards.filter((r) => r.from_id === me);
    const loot = S.missions.filter((m) => m.to_id === me && m.status === 'completed' && m.reward_title);
    const wish = S.me.wishlist || [];
    $('#view').innerHTML = `<h1 class="title">Gift Shop</h1>
      <div class="balance"><div class="bal-v">♥ ${fmtNum(S.me.tokens)}</div><div class="bal-h">love tokens<br><span class="muted">Earn them with missions + memories</span></div></div>
      <h3 class="h">🛍 From ${pn}</h3>
      <div class="gift-grid">${avail.map(giftCard).join('') || `<div class="empty" style="grid-column:1/-1">${pn} hasn't stocked your shop yet. Drop a hint in your wishlist 👇</div>`}</div>
      ${owned.length ? `<h3 class="h">💳 Your stash</h3><div class="gift-grid">${owned.map(giftCard).join('')}</div>` : ''}
      ${loot.length ? `<h3 class="h">🏆 Mission loot</h3><div class="list">${loot.map((m) => `<div class="rcard"><div class="rcard-t">${esc(m.reward_title)}</div><div class="muted">from “${esc(m.title)}”</div><div class="rsecret" data-sid="${m.id}"></div></div>`).join('')}</div>` : ''}
      <h3 class="h">♥ My wishlist</h3>
      <div class="muted">So ${pn} knows what to put in your shop.</div>
      <div class="chips" id="myWish">${wish.map((w, i) => `<button class="chip-btn" data-del="${i}" title="Remove">${esc(w)}<span class="x">✕</span></button>`).join('') || '<span class="muted">Nothing yet. Add a few!</span>'}</div>
      <form id="wishForm" class="search"><input name="w" placeholder="Add something you'd love…" maxlength="60"><button class="btn sm primary">Add</button></form>
      ${S.partner ? `<h3 class="h">♥ ${pn}'s wishlist</h3>
        <div class="chips">${(S.partner.wishlist || []).map((w) => `<button class="chip-btn" data-wishgift="${esc(w)}">${esc(w)} ＋</button>`).join('') || '<span class="muted">Nothing yet</span>'}</div>
        ${(S.partner.wishlist || []).length ? '<div class="muted">Tap one to turn it into a gift for their shop.</div>' : ''}
        <h3 class="h">🎁 Gifts you made for ${pn}</h3>
        <div class="gift-grid">${made.map(giftCard).join('')}<button class="gift add" data-newgift><div class="gift-e">＋</div><div class="gift-t">New gift</div></button></div>` : ''}`;
    $$('.rsecret').forEach((x) => store.secret(x.dataset.sid).then((s) => { if (s && x.isConnected) x.innerHTML = secretHtml(s); }).catch(() => {}));
    $('#myWish').onclick = async (e) => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      try { await store.updateProfile({ wishlist: wish.filter((_, i) => i !== +b.dataset.del) }); refresh(); } catch (err) { fail(err); }
    };
    $('#wishForm').onsubmit = async (e) => {
      e.preventDefault();
      const v = e.target.w.value.trim(); if (!v) return;
      try { await store.updateProfile({ wishlist: [...wish, v].slice(0, 40) }); e.target.w.value = ''; refresh(); } catch (err) { fail(err); }
    };
  }

  /* ================= me ================= */
  function renderMe() {
    const me = S.me;
    $('#view').innerHTML = `<h1 class="title">Player</h1>
      <div class="profile-card" style="--ac:${esc(me.color || '#ff4f9a')}">
        ${avatarHtml(me, 88)}
        <div><div class="big-name">${esc(me.name)}</div><div class="pc-tag">${esc(me.tagline || 'No title yet')}</div>
        <div class="muted">♥ ${fmtNum(me.tokens)} tokens</div></div>
      </div>
      <div class="card"><div class="m-k">ICON</div>
        <div class="emoji-grid" id="emojiGrid">${AVATARS.map((a) => `<button type="button" data-a="${a}" class="${!me.avatar_path && me.avatar === a ? 'on' : ''}">${a}</button>`).join('')}</div>
        <div class="row-btns"><label class="btn sm">📷 Use a photo<input type="file" accept="image/*" id="avPhoto" hidden></label>
          ${me.avatar_path ? '<button class="btn sm ghost" id="avClear">Use emoji instead</button>' : ''}</div>
        <div class="m-k" style="margin-top:16px">COLOR</div>
        <div class="swatches" id="swatches">${COLORS.map((c) => `<button type="button" data-c="${c}" style="--c:${c}" class="${c === me.color ? 'on' : ''}" aria-label="Color ${c}"></button>`).join('')}</div>
      </div>
      <form class="card form" id="profForm"><div class="m-k">PLAYER</div>
        <label>Name<input name="name" value="${esc(me.name)}" maxlength="30" required></label>
        <label>Title<input name="tagline" value="${esc(me.tagline || '')}" list="tags" maxlength="40" placeholder="Getaway Driver"></label>
        <datalist id="tags">${TAGLINES.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
        <button class="btn primary">Save</button>
      </form>
      ${S.partner ? `<form class="card form" id="introForm"><div class="m-k">💌 WELCOME MESSAGE FOR ${esc(pName()).toUpperCase()}</div>
        <label>${esc(pName())} sees this full-screen the next time they open the app. Perfect for “Happy anniversary ♥”.
        <textarea name="intro" rows="4" maxlength="1000" placeholder="Happy anniversary…">${esc(me.intro_note || '')}</textarea></label>
        <button class="btn">Save message</button></form>` : ''}
      <div class="card">${S.partner
        ? `<div class="m-k">PLAYER 2</div><div class="p2">${avatarHtml(S.partner, 48)}<div><div class="big-name" style="font-size:22px">${esc(S.partner.name)}</div><div class="muted">${esc(S.partner.tagline || '')} · ♥ ${fmtNum(S.partner.tokens)} tokens</div></div></div>`
        : `<div class="m-k">PAIR UP</div><p style="margin:6px 0">Send your partner this code, or type in theirs:</p>
           <div class="code">${esc(me.pair_code)}</div>
           <button class="btn sm" data-copy="${esc(me.pair_code)}">Copy my code</button>
           <form class="search" id="pairForm" style="margin-top:12px"><input id="pairIn" placeholder="Partner's code" maxlength="12" autocapitalize="characters"><button class="btn sm primary">Pair</button></form>`}</div>
      <div class="card" id="notifCard"></div>
      <div class="card"><div class="m-k" style="color:${LIVE ? 'var(--green)' : 'var(--gold)'}">${LIVE ? '● ONLINE · SYNCED' : '● DEMO MODE'}</div>
        <p class="muted">${LIVE ? 'Signed in. Everything syncs live between your phones and computers.'
          : 'Saved on this device only. Add Supabase keys in config.js to sync for real.'}</p>
        <div class="actions">${LIVE ? '' : '<button class="btn" id="demoReset">Reset demo data</button>'}
          <button class="btn" id="signOut">${LIVE ? 'Sign out' : 'Switch player'}</button></div></div>`;

    const save = async (patch, msg) => { try { await store.updateProfile(patch); if (msg) toast(msg); refresh(); } catch (err) { fail(err); } };
    $('#emojiGrid').onclick = (e) => { const b = e.target.closest('[data-a]'); if (b) save({ avatar: b.dataset.a, avatar_path: null }); };
    $('#swatches').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) save({ color: b.dataset.c }); };
    $('#avPhoto').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const blob = await resizeImage(f, 400, 0.85);
        const path = await store.uploadPhoto(blob, 'evidence');
        photoCache[path] = await store.photoUrl(path);
        save({ avatar_path: path }, 'Looking good 😍');
      } catch (err) { fail(err); }
    };
    $('#avClear') && ($('#avClear').onclick = () => save({ avatar_path: null }));
    $('#profForm').onsubmit = (e) => {
      e.preventDefault();
      const f = e.target; if (!f.name.value.trim()) return;
      document.activeElement?.blur();
      save({ name: f.name.value.trim(), tagline: f.tagline.value.trim() || null }, 'Saved ✔');
    };
    const intro = $('#introForm');
    if (intro) intro.onsubmit = (e) => { e.preventDefault(); document.activeElement?.blur(); save({ intro_note: e.target.intro.value.trim() || null }, `💌 ${pName()} will see it next time they open the app`); };
    const pf = $('#pairForm');
    if (pf) pf.onsubmit = async (e) => {
      e.preventDefault();
      const v = $('#pairIn').value.trim(); if (!v) return;
      try { await store.pair(v); toast('♥ Paired! Time to create something.'); refresh(); } catch (err) { fail(err); }
    };
    $('#signOut').onclick = () => store.signOut();
    const dr = $('#demoReset');
    if (dr) dr.onclick = async () => { if (confirm('Reset all demo data?')) { await store.reset(); S.arrived.clear(); refresh(); } };
    renderNotifCard();
  }

  function renderNotifCard() {
    const box = $('#notifCard'); if (!box) return;
    const P = window.HH_PUSH;
    const st = P ? P.status() : 'unsupported';
    const text = {
      on: ['🔔 NOTIFICATIONS ON', 'You\'ll get a buzz for new missions, gifts and memories.', null],
      off: ['🔕 NOTIFICATIONS', 'Get a buzz on your phone when something new arrives.', 'Turn on notifications'],
      denied: ['🔕 NOTIFICATIONS BLOCKED', 'Notifications are blocked for this site. Allow them in your phone or browser settings.', null],
      install: ['🔔 NOTIFICATIONS', 'On iPhone: tap Share → Add to Home Screen, open the app from your home screen, then turn notifications on here.', null],
      unsupported: ['🔔 NOTIFICATIONS', LIVE ? 'This browser can\'t do push notifications. Try the home-screen app on your phone.' : 'Available once the app is live with Supabase.', null],
    }[st] || ['🔔 NOTIFICATIONS', '', null];
    box.innerHTML = `<div class="m-k">${text[0]}</div><p class="muted" style="margin:6px 0">${text[1]}</p>
      <div class="row-btns">${text[2] ? `<button class="btn primary" id="pushBtn">${text[2]}</button>` : ''}
      ${P?.canInstall() ? '<button class="btn" id="installBtn">📲 Install app</button>' : ''}</div>`;
    const ib = $('#installBtn');
    if (ib) ib.onclick = async () => { await P.install(); renderNotifCard(); };
    const b = $('#pushBtn');
    if (b) b.onclick = async () => { b.disabled = true; try { await P.enable(store); toast('🔔 Notifications on!'); } catch (e) { fail(e); } renderNotifCard(); };
  }

  /* ================= global wiring ================= */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-close],[data-go],[data-open],[data-mem],[data-gift],[data-copy],[data-waypoint],[data-clearwp],[data-wishgift],[data-newgift],[data-newmem],[data-memlane]');
    if (!t) return;
    const d = t.dataset;
    if ('close' in d) closeModal();
    else if (d.waypoint) setWaypoint(d.waypoint);
    else if ('clearwp' in d) { S.waypoint = null; drawRoute(); drawMarkers(); }
    else if (d.go) { closeModal(); go(d.go); }
    else if (d.open) openMission(d.open);
    else if (d.mem) openMemory(d.mem);
    else if (d.gift) openGift(d.gift);
    else if ('copy' in d) navigator.clipboard?.writeText(d.copy).then(() => toast('Copied ✔'), () => toast('Copy failed'));
    else if (d.wishgift) { S.prefill = { mode: 'gift', title: d.wishgift }; go('create'); }
    else if ('newgift' in d) { S.prefill = { mode: 'gift' }; go('create'); }
    else if ('newmem' in d) { S.prefill = { mode: 'memory' }; go('create'); }
    else if ('memlane' in d) { S.filter = 'memories'; go('missions'); }
  });
  $('#overlay').addEventListener('click', (e) => { if (e.target.id === 'overlay') closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closeCine(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.entered) refresh(); });

  async function onUser(u) {
    S.user = u;
    if (!u) { S.me = null; return renderAuth(); }
    if (S.entered === u.id) return;
    S.entered = u.id; S.arrived = new Set(); S.tab = 'map'; S.waypoint = null; S.route = null;
    destroyMaps();
    await enter();
  }

  // Opened from a notification tap: jump to the right tab.
  const qTab = new URLSearchParams(location.search).get('tab');
  if (qTab && ['map', 'missions', 'shop', 'me'].includes(qTab)) S.tab = qTab;

  (async () => {
    store.onAuth(onUser);
    try { await onUser(await store.session()); } catch (e) { fail(e); renderAuth(); }
  })();
})();
