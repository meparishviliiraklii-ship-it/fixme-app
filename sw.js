// მინიმალური service worker: აპის დაყენებას აძლევს საშუალებას. არაფერს ქეშავს,
// ამიტომ განახლებები ყოველთვის დაუყოვნებლივ ჩანს.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
