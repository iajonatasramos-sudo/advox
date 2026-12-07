// Service worker do Advox: permite instalar como app e abrir a tela inicial
// mesmo com internet ruim. Dados (Supabase) nunca passam pelo cache.
const CACHE = "advox-v1";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/manifest.webmanifest", "/favicon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/whisper/")) return;

  // Páginas: rede primeiro (sempre a versão nova); sem rede, a cópia salva.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then((r) => { const copia = r.clone(); caches.open(CACHE).then((c) => c.put("/", copia)); return r; })
        .catch(() => caches.match("/"))
    );
    return;
  }
  // Arquivos com hash no nome (/assets/): cache primeiro.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/brand/")) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((r) => { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); return r; }))
    );
  }
});
