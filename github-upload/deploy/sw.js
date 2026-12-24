// PetrolMeets service worker: makes the app installable, opens offline with the last copy, and shows meet reminders.
// Nov 2026: the app lives at /app/; / is the public website. Push links that still say /?meet=… open in /app/.
const CACHE = 'pm-v28';   // v28 (Dec 24): hashed files load from the phone first; pages wait 4 s for signal, then open the saved copy
// (was pm-v27)   // v8 (Dec 10): pages now load shared files from /_b/, drop the old self-unpacking copies
const SHELL = ['/app/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
const put = (r, res) => { if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)).catch(() => {}); } return res; };
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;   // never touch Supabase, tiles or fonts
  if (u.pathname.startsWith('/api/') || u.pathname === '/health.json') return;   // live data always goes to the network
  // /_b/ files are named by their content, so a saved copy is always right: use it and skip the network (fast on weak signal).
  if (u.pathname.startsWith('/_b/')) { e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => put(r, res)))); return; }
  // Art, fonts and badges: show the saved copy now, refresh it in the background.
  if (/^\/(assets|fonts|icons|app\/badges)\//.test(u.pathname)) {
    e.respondWith(caches.match(r).then(m => { const net = fetch(r).then(res => put(r, res)).catch(() => m); return m || net; })); return;
  }
  // Pages and everything else: network first. Pages give the network 4 s, then open the last saved copy (at a meet with one bar).
  const net = fetch(r).then(res => put(r, res));
  const fallback = () => caches.match(r).then(m => m || (r.mode === 'navigate' && u.pathname.startsWith('/app') ? caches.match('/app/') : m));
  if (r.mode !== 'navigate') { e.respondWith(net.catch(fallback)); return; }
  e.respondWith(new Promise(resolve => {
    let done = false; const finish = v => { if (!done && v) { done = true; resolve(v); } };
    const t = setTimeout(() => fallback().then(finish), 4000);
    net.then(res => { clearTimeout(t); finish(res); }).catch(() => { clearTimeout(t); fallback().then(m => { if (m) finish(m); else { done = true; resolve(Response.error()); } }); });
    net.then(() => {}, () => {}); // keep the update going in the background even if the saved copy was shown
  }));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'PetrolMeets', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'PetrolMeets', {
    body: d.body || '', tag: d.tag, data: { url: d.url || '/app/' },
    icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', renotify: true
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const u = new URL((e.notification.data && e.notification.data.url) || '/app/', self.location.origin);
  if (u.origin === self.location.origin && u.pathname === '/') u.pathname = '/app/';
  const url = u.href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    for (const w of ws) if ('focus' in w) { w.navigate(url); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
