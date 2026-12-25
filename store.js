/* Data layer. Two stores with the same async API:
 *   LiveStore - Supabase (accounts, sync between devices, realtime updates)
 *   DemoStore - this browser only, two built-in players, for trying it out
 * Photo paths look like "bucket/userId/file.jpg" (live) or a data: URL (demo).
 */
(function () {
  const now = () => new Date().toISOString();
  const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const blobToDataURL = (blob) => new Promise((res, rej) => {
    const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob);
  });
  const norm = (t) => String(t || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  const answerOk = (guess, answer) => String(answer || '').split('/').map(norm).filter(Boolean).some((a) => norm(guess).includes(a));
  const distM = (a, b) => {
    const R = 6371000, r = Math.PI / 180;
    const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };

  /* ------------------------------------------------------------------ */
  class LiveStore {
    constructor(url, key) {
      this.mode = 'live';
      this.sb = window.supabase.createClient(url, key);
      this.user = null;
      this.urlCache = new Map();
    }
    async session() {
      const { data } = await this.sb.auth.getSession();
      this.user = data.session?.user || null;
      return this.user;
    }
    onAuth(cb) {
      // Deferred: Supabase warns against awaiting its own calls inside this callback.
      this.sb.auth.onAuthStateChange((_e, s) => { this.user = s?.user || null; setTimeout(() => cb(this.user), 0); });
    }
    async signUp(email, password, name) {
      const { data, error } = await this.sb.auth.signUp({
        email, password, options: { data: { name }, emailRedirectTo: location.origin + location.pathname },
      });
      if (error) throw error;
      return data;
    }
    async signIn(email, password) {
      const { error } = await this.sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
    async signOut() { await this.sb.auth.signOut(); }

    async me() {
      const { data, error } = await this.sb.from('profiles').select('*').eq('id', this.user.id).single();
      if (error) throw error;
      return data;
    }
    async partner(me) {
      if (!me.partner_id) return null;
      const { data } = await this.sb.from('profiles').select('*').eq('id', me.partner_id).maybeSingle();
      return data;
    }
    async pair(code) { const { error } = await this.sb.rpc('pair_with', { code }); if (error) throw error; }
    async updateProfile(patch) {
      const { error } = await this.sb.from('profiles').update(patch).eq('id', this.user.id);
      if (error) throw error;
    }

    async _list(table) {
      const { data, error } = await this.sb.from(table).select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    }
    async _create(table, row, secretTable, fk, secret) {
      const { data, error } = await this.sb.from(table).insert({ ...row, from_id: this.user.id }).select().single();
      if (error) throw error;
      if (secret) {
        const { error: e2 } = await this.sb.from(secretTable).insert({ [fk]: data.id, ...secret });
        if (e2) { await this.sb.from(table).delete().eq('id', data.id); throw e2; }
      }
      return data;
    }
    async _secret(table, fk, id) {
      const { data } = await this.sb.from(table).select('*').eq(fk, id).maybeSingle();
      return data || null;
    }
    async _rpc(fn, args) { const { data, error } = await this.sb.rpc(fn, args); if (error) throw error; return data; }
    async _delete(table, id) { const { error } = await this.sb.from(table).delete().eq('id', id); if (error) throw error; }

    async uploadPhoto(blob, bucket) {
      const path = `${this.user.id}/${rid()}.jpg`;
      const { error } = await this.sb.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg' });
      if (error) throw error;
      return `${bucket}/${path}`;
    }
    async photoUrl(p) {
      if (!p) return null;
      if (p.startsWith('data:')) return p;
      const c = this.urlCache.get(p);
      if (c && c.exp > Date.now()) return c.url;
      const i = p.indexOf('/');
      const { data } = await this.sb.storage.from(p.slice(0, i)).createSignedUrl(p.slice(i + 1), 3600);
      if (data?.signedUrl) this.urlCache.set(p, { url: data.signedUrl, exp: Date.now() + 50 * 60e3 });
      return data?.signedUrl || null;
    }

    // missions
    missions() { return this._list('missions'); }
    async createMission(m, secret) { return this._create('missions', m, 'mission_secrets', 'mission_id', secret ? { secret } : null); }
    async secret(id) { return (await this._secret('mission_secrets', 'mission_id', id))?.secret || null; }
    async submitEvidence(id, ev) {
      const path = ev.blob ? await this.uploadPhoto(ev.blob, 'evidence') : null;
      const { error } = await this.sb.from('missions').update({
        status: 'submitted', evidence_note: ev.note || null, evidence_path: path,
        evidence_lat: ev.lat, evidence_lng: ev.lng, gps_verified: !!ev.gps, submitted_at: now(), feedback: null,
      }).eq('id', id);
      if (error) throw error;
    }
    async review(id, ok, feedback) {
      const patch = ok ? { status: 'completed', completed_at: now(), feedback: feedback || null } : { status: 'active', feedback };
      const { error } = await this.sb.from('missions').update(patch).eq('id', id);
      if (error) throw error;
    }
    cancel(id) { return this._delete('missions', id); }

    // memories
    memories() { return this._list('memories'); }
    createMemory(pub, sec) { return this._create('memories', pub, 'memory_secrets', 'memory_id', sec); }
    memorySecret(id) { return this._secret('memory_secrets', 'memory_id', id); }
    unlockMemory(id, a) { return this._rpc('unlock_memory', { mid: id, guess: a.guess ?? null, lat: a.lat ?? null, lng: a.lng ?? null }); }
    deleteMemory(id) { return this._delete('memories', id); }

    // gift shop
    rewards() { return this._list('rewards'); }
    createReward(pub, sec) { return this._create('rewards', pub, 'reward_secrets', 'reward_id', sec); }
    rewardSecret(id) { return this._secret('reward_secrets', 'reward_id', id); }
    buyReward(id) { return this._rpc('buy_reward', { rid: id }); }
    useReward(id) { return this._rpc('use_reward', { rid: id }); }
    deleteReward(id) { return this._delete('rewards', id); }

    async savePush(sub) {
      const { error } = await this.sb.from('push_subscriptions')
        .upsert({ endpoint: sub.endpoint, user_id: this.user.id, subscription: sub }, { onConflict: 'endpoint' });
      if (error) throw error;
    }

    subscribe(cb) {
      if (this.channel) this.sb.removeChannel(this.channel);
      let ch = this.sb.channel('heists');
      for (const t of ['missions', 'memories', 'rewards', 'profiles']) ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => cb());
      this.channel = ch.subscribe();
    }
  }

  /* ------------------------------------------------------------------ */
  const DEMO_KEY = 'hh-demo-v2', DEMO_ME = 'hh-demo-me';
  const placeholder = (emoji, c1, c2) => 'data:image/svg+xml;utf8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><text x="400" y="330" font-size="170" text-anchor="middle">${emoji}</text><text x="400" y="450" font-size="34" fill="#fff" text-anchor="middle" font-family="sans-serif">your photo here</text></svg>`);

  class DemoStore {
    constructor() {
      this.mode = 'demo'; this.cbs = []; this.authCb = null;
      this._load();
      window.addEventListener('storage', (e) => {
        if (e.key === DEMO_KEY) { this._load(); this.cbs.forEach((f) => f()); }
      });
    }
    _load() {
      try { this.s = JSON.parse(localStorage.getItem(DEMO_KEY)); } catch { this.s = null; }
      if (!this.s) this._seed();
    }
    _seed() {
      const t = now();
      this.s = {
        profiles: {
          p1: { id: 'p1', name: 'You', partner_id: 'p2', pair_code: 'HEART1', tokens: 0, avatar: '😎', color: '#ff4f9a', tagline: 'Mastermind', avatar_path: null, intro_note: null, wishlist: ['Iced matcha latte', 'Sunflowers', 'Sephora gift card'] },
          p2: { id: 'p2', name: 'Player 2', partner_id: 'p1', pair_code: 'HEART2', tokens: 0, avatar: '🏎️', color: '#2de2e6', tagline: 'Getaway Driver', avatar_path: null,
            intro_note: 'Happy anniversary, baby ♥\nI hid some of our favourite places on this map. Find them all, finish your missions, and spend your tokens on whatever you want in the shop. I love you.',
            wishlist: ['Spicy wings', 'New controller', 'Sneakers'] },
        },
        missions: [], mSecrets: {}, memories: [], memSecrets: {}, rewards: [], rewSecrets: {},
      };
      const add = (arr, row) => { const id = rid(); arr.push({ id, created_at: t, ...row }); return id; };
      let id = add(this.s.missions, {
        from_id: 'p2', to_id: 'p1', status: 'active', title: 'Operation: Morning Glory',
        briefing: 'Wake up before me. Make breakfast. Leave no evidence (except a photo for me).',
        stars: 2, tokens: 250, place_name: null, lat: null, lng: null, radius_m: 150, due_at: null,
        reward_title: 'Breakfast in bed, every Sunday this month',
      });
      this.s.mSecrets[id] = 'Redeemable any Sunday, no questions asked ☀️';

      const mems = [
        { hint: 'Where it all started…', date_label: 'June 2023', lat: 40.73082, lng: -73.99733, tokens: 100,
          title: 'Our first date', note: 'You were so nervous you ordered for both of us. Best night ever.', photos: [placeholder('🍕', '#ff4f9a', '#ffa24c'), placeholder('🥹', '#a970ff', '#ff4f9a')] },
        { hint: 'The night we stayed out too late', date_label: 'August 2023', lat: 40.70226, lng: -73.99637, tokens: 100,
          question: 'What did we watch from here?', answer: 'fireworks / the fireworks',
          title: 'Fireworks by the water', note: 'We missed the last train and walked home laughing.', photos: [placeholder('🎆', '#1d3b8f', '#a970ff')] },
        { hint: 'Our spot', date_label: 'Spring 2024', lat: 40.77586, lng: -73.97181, tokens: 250,
          title: 'The bridge where you said it first', note: 'I still think about this every time we walk past.', photos: [placeholder('💗', '#ff5d6c', '#ffd166')] },
      ];
      for (const m of mems) {
        id = add(this.s.memories, { from_id: 'p2', to_id: 'p1', hint: m.hint, date_label: m.date_label, lat: m.lat, lng: m.lng, radius_m: 200, question: m.question || null, tokens: m.tokens, found_at: null, found_via: null });
        this.s.memSecrets[id] = { title: m.title, note: m.note, answer: m.answer || null, photo_paths: m.photos };
      }
      const gifts = [
        { kind: 'iou', title: 'One back massage, no time limit', description: 'Redeem anytime. Yes, even right now.', cost: 100, secret: null },
        { kind: 'food', title: 'Your favourite takeout, my treat', description: 'Any night you choose.', cost: 150, secret: 'Includes dessert 🍰' },
        { kind: 'date', title: 'Surprise date night', description: 'You just show up. I handle everything.', cost: 250, secret: 'Dress nice. Pickup at 7.' },
        { kind: 'locked', title: 'For your eyes only 😏', description: 'Locked until you unlock it…', cost: 500, secret: 'This is where your secret message goes.', photos: [placeholder('🔒', '#2a0a3a', '#ff4f9a')] },
      ];
      for (const g of gifts) {
        id = add(this.s.rewards, { from_id: 'p2', to_id: 'p1', kind: g.kind, title: g.title, description: g.description, cost: g.cost, status: 'available', bought_at: null, used_at: null });
        this.s.rewSecrets[id] = { secret: g.secret, photo_paths: g.photos || [] };
      }
      this._save(false);
    }
    _save(notify = true) {
      try { localStorage.setItem(DEMO_KEY, JSON.stringify(this.s)); }
      catch { throw new Error('This device ran out of demo storage. Use fewer photos, or reset the demo.'); }
      if (notify) this.cbs.forEach((f) => f());
    }
    get uid() { try { return sessionStorage.getItem(DEMO_ME); } catch { return this._uid; } }
    set uid(v) { this._uid = v; try { v ? sessionStorage.setItem(DEMO_ME, v) : sessionStorage.removeItem(DEMO_ME); } catch {} }
    _find(arr, id) { const x = this.s[arr].find((r) => r.id === id); if (!x) throw new Error('Not found'); return x; }
    _mine(arr) { const u = this.uid; return this.s[arr].filter((r) => r.from_id === u || r.to_id === u).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((r) => ({ ...r })); }
    _add(arr, row) { const r = { id: rid(), created_at: now(), ...row, from_id: this.uid }; this.s[arr].push(r); return r; }
    _tx(fn) { const backup = JSON.stringify(this.s); try { fn(); this._save(); } catch (e) { this.s = JSON.parse(backup); throw e; } }

    async session() { const id = this.uid; return id && this.s.profiles[id] ? { id } : null; }
    onAuth(cb) { this.authCb = cb; }
    async signInAs(id) { this.uid = id; this.authCb && this.authCb({ id }); }
    async signOut() { this.uid = null; this.authCb && this.authCb(null); }
    async reset() {
      localStorage.removeItem(DEMO_KEY);
      Object.keys(localStorage).filter((k) => k.startsWith('hh-')).forEach((k) => localStorage.removeItem(k));
      this._seed(); this.cbs.forEach((f) => f());
    }
    async me() { return { ...this.s.profiles[this.uid] }; }
    async partner(me) { const p = this.s.profiles[me.partner_id]; return p ? { ...p } : null; }
    async pair() { throw new Error('Demo players are already paired.'); }
    async updateProfile(patch) { this._tx(() => Object.assign(this.s.profiles[this.uid], patch)); }
    async uploadPhoto(blob) { return blobToDataURL(blob); }
    async photoUrl(p) { return p || null; }

    async missions() { return this._mine('missions'); }
    async createMission(m, secret) { let r; this._tx(() => { r = this._add('missions', { status: 'active', ...m }); if (secret) this.s.mSecrets[r.id] = secret; }); return r; }
    async secret(id) {
      const m = this.s.missions.find((x) => x.id === id);
      return m && (m.from_id === this.uid || m.status === 'completed') ? this.s.mSecrets[id] || null : null;
    }
    async submitEvidence(id, ev) {
      const m = this._find('missions', id);
      if (m.to_id !== this.uid) throw new Error('Only the player on the mission can submit evidence.');
      const path = ev.blob ? await blobToDataURL(ev.blob) : null;
      this._tx(() => Object.assign(m, {
        status: 'submitted', evidence_note: ev.note || null, evidence_path: path,
        evidence_lat: ev.lat, evidence_lng: ev.lng, gps_verified: !!ev.gps, submitted_at: now(), feedback: null,
      }));
    }
    async review(id, ok, feedback) {
      const m = this._find('missions', id);
      if (m.from_id !== this.uid) throw new Error('Only the sender can review this mission.');
      this._tx(() => {
        if (ok) { m.status = 'completed'; m.completed_at = now(); m.feedback = feedback || null; this.s.profiles[m.to_id].tokens += m.tokens || 0; }
        else { m.status = 'active'; m.feedback = feedback; }
      });
    }
    async cancel(id) { this._tx(() => { this.s.missions = this.s.missions.filter((m) => m.id !== id); delete this.s.mSecrets[id]; }); }

    async memories() { return this._mine('memories'); }
    async createMemory(pub, sec) { let r; this._tx(() => { r = this._add('memories', { found_at: null, found_via: null, ...pub }); this.s.memSecrets[r.id] = sec; }); return r; }
    async memorySecret(id) {
      const m = this.s.memories.find((x) => x.id === id);
      return m && (m.from_id === this.uid || m.found_at) ? { ...this.s.memSecrets[id] } : null;
    }
    async unlockMemory(id, a) {
      const m = this._find('memories', id);
      if (m.to_id !== this.uid) throw new Error('Memory not found');
      if (m.found_at) return 'already';
      const s = this.s.memSecrets[id] || {};
      let via = null;
      if (a.lat != null && m.lat != null && distM(a, m) <= (m.radius_m || 200) + 30) via = 'gps';
      if (!via && s.answer && a.guess && answerOk(a.guess, s.answer)) via = 'answer';
      if (!via && !s.answer && a.lat == null) via = 'open';
      if (!via) throw new Error(s.answer ? 'Not quite! Try again 💭' : 'Get closer to unlock this one');
      this._tx(() => { m.found_at = now(); m.found_via = via; this.s.profiles[this.uid].tokens += m.tokens || 0; });
      return via;
    }
    async deleteMemory(id) { this._tx(() => { this.s.memories = this.s.memories.filter((m) => m.id !== id); delete this.s.memSecrets[id]; }); }

    async rewards() { return this._mine('rewards'); }
    async createReward(pub, sec) { let r; this._tx(() => { r = this._add('rewards', { status: 'available', bought_at: null, used_at: null, ...pub }); this.s.rewSecrets[r.id] = sec; }); return r; }
    async rewardSecret(id) {
      const r = this.s.rewards.find((x) => x.id === id);
      return r && (r.from_id === this.uid || r.status !== 'available') ? { ...this.s.rewSecrets[id] } : null;
    }
    async buyReward(id) {
      const r = this._find('rewards', id), me = this.s.profiles[this.uid];
      if (r.to_id !== this.uid) throw new Error('Gift not found');
      if (r.status !== 'available') throw new Error('You already have this one');
      if (me.tokens < r.cost) throw new Error('Not enough tokens yet. Finish more missions!');
      this._tx(() => { me.tokens -= r.cost; r.status = 'bought'; r.bought_at = now(); });
    }
    async useReward(id) {
      const r = this._find('rewards', id);
      if (r.to_id !== this.uid || r.status !== 'bought') throw new Error('This gift cannot be redeemed');
      this._tx(() => { r.status = 'used'; r.used_at = now(); });
    }
    async deleteReward(id) { this._tx(() => { this.s.rewards = this.s.rewards.filter((r) => r.id !== id); delete this.s.rewSecrets[id]; }); }
    subscribe(cb) { this.cbs = [cb]; }
  }

  window.LiveStore = LiveStore;
  window.DemoStore = DemoStore;
})();
