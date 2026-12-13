// 星詠みの館：オフラインでも開けるようにする（HTMLとJSは新しい版を優先、画像は手元を優先）
const CACHE = 'hoshiyomi-v4';
const IMGS = ["img/card-back.jpg", "img/court-cups-10.jpg", "img/court-cups-11.jpg", "img/court-cups-12.jpg", "img/court-cups-13.jpg", "img/court-pentacles-10.jpg", "img/court-pentacles-11.jpg", "img/court-pentacles-12.jpg", "img/court-pentacles-13.jpg", "img/court-swords-10.jpg", "img/court-swords-11.jpg", "img/court-swords-12.jpg", "img/court-swords-13.jpg", "img/court-wands-10.jpg", "img/court-wands-11.jpg", "img/court-wands-12.jpg", "img/court-wands-13.jpg", "img/hero.jpg", "img/icon-192.png", "img/icon-512.png", "img/major-00.jpg", "img/major-01.jpg", "img/major-02.jpg", "img/major-03.jpg", "img/major-04.jpg", "img/major-05.jpg", "img/major-06.jpg", "img/major-07.jpg", "img/major-08.jpg", "img/major-09.jpg", "img/major-10.jpg", "img/major-11.jpg", "img/major-12.jpg", "img/major-13.jpg", "img/major-14.jpg", "img/major-15.jpg", "img/major-16.jpg", "img/major-17.jpg", "img/major-18.jpg", "img/major-19.jpg", "img/major-20.jpg", "img/major-21.jpg", "img/sample-palm.jpg", "img/suit-cups.jpg", "img/suit-pentacles.jpg", "img/suit-swords.jpg", "img/suit-wands.jpg", "img/teller.jpg"];
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'js/strokes.js', 'js/kyuji.js', 'js/data.js', 'js/fortune.js', 'js/palm.js', 'js/dowse.js', 'js/app.js', 'img/hero.jpg', 'img/teller.jpg', 'img/card-back.jpg', 'img/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()).then(() => fillImages())); });
// カードの絵を裏で1枚ずつ入れる（終わったら画面に知らせる）
async function fillImages() {
  const c = await caches.open(CACHE);
  for (const u of IMGS) { if (!(await c.match(u))) { try { await c.add(u); } catch (e) { return; } } }
  (await self.clients.matchAll()).forEach(cl => cl.postMessage({ type: 'offline-ready' }));
}
self.addEventListener('message', e => { if (e.data === 'fill') e.waitUntil(fillImages()); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url), same = url.origin === location.origin, font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!same && !font) return;
  if (same && /\.(jpg|png)$/.test(url.pathname) || font) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok || res.type === 'opaque') { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; })));
    return;
  }
  e.respondWith(fetch(req).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; }).catch(() => caches.match(req).then(hit => hit || caches.match('index.html'))));
});
