// მინიმალური service worker: აპის დაყენებას აძლევს საშუალებას. არაფერს ქეშავს,
// ამიტომ განახლებები ყოველთვის დაუყოვნებლივ ჩანს. ცარიელი fetch handler აღარ არის —
// ის ზედმეტად ანელებდა ყოველ მოთხოვნას და Chrome-ში გაფრთხილებას იწვევდა.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
