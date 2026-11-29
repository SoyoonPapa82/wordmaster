// 앱 파일을 휴대폰에 저장해 두어 빠르게 열리고, 인터넷이 없어도 화면이 뜨게 함
// 앱 파일을 고치면 VERSION 숫자를 올려 주세요.
const VERSION = 'wm-v3';
const SHELL = [
  './',
  'index.html',
  'style.css',
  'config.js',
  'api.js',
  'app.js',
  'admin.html',
  'admin.css',
  'admin.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 앱 파일: 인터넷에서 먼저 받고, 안 되면 저장본 사용
// 다른 주소(Apps Script 등): 건드리지 않음
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
