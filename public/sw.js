// network-first: ออนไลน์ได้ไฟล์ล่าสุดเสมอหลัง deploy, ออฟไลน์ใช้ไฟล์ที่เคยโหลดไว้
// ข้อมูล Firestore/Auth ไม่ผ่านตรงนี้ (Firestore เก็บ cache เองใน IndexedDB)
const CACHE = 'ledger-v2';
const HOSTS = [location.host, 'www.gstatic.com', 'cdn.tailwindcss.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET' || !HOSTS.includes(new URL(req.url).host)) return;
    const key = req.mode === 'navigate' ? '/index.html' : req; // ทุก route rewrite ไป index.html
    e.respondWith(fetch(req).then(res => {
        if (res.ok || res.type === 'opaque') {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(key, copy));
        }
        return res;
    }).catch(() => caches.match(key).then(r => r || Response.error())));
});
