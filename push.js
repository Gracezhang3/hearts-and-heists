/* Installable app + push notification helpers (window.HH_PUSH). */
(function () {
  const cfg = window.APP_CONFIG || {};
  const live = cfg.SUPABASE_URL && !/YOUR_/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY);
  const hasPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let reg = null, subscribed = false, installEvt = null;

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(async (r) => {
      reg = r;
      subscribed = !!(r.pushManager && (await r.pushManager.getSubscription()));
    }).catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });

  const b64ToBytes = (s) => {
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };

  window.HH_PUSH = {
    status() {
      if (!live || !cfg.VAPID_PUBLIC_KEY) return 'unsupported';
      if (isIOS && !standalone()) return 'install';
      if (!hasPush) return 'unsupported';
      if (Notification.permission === 'denied') return 'denied';
      return Notification.permission === 'granted' && subscribed ? 'on' : 'off';
    },
    canInstall: () => !!installEvt,
    async install() { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; },
    async enable(store) {
      if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') {
        throw new Error('Notifications were not allowed');
      }
      reg = reg || (await navigator.serviceWorker.ready);
      const sub = (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.VAPID_PUBLIC_KEY) }));
      await store.savePush(sub.toJSON());
      subscribed = true;
    },
    // Re-save the subscription after sign-in (it can change, or belong to the other player on a shared device).
    async sync(store) {
      try {
        if (!live || !hasPush || Notification.permission !== 'granted' || !store.savePush) return;
        reg = reg || (await navigator.serviceWorker.ready);
        const sub = await reg.pushManager.getSubscription();
        if (sub) { await store.savePush(sub.toJSON()); subscribed = true; }
      } catch {}
    },
  };
})();
