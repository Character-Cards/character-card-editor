// The service worker of the static build (phase 4 §4.2), compiled to dist/sw.js by precache.ts. A classic script:
// no imports. It touches only the app's own listed files and its own ccedit-* caches; card data never travels
// over the network, so it never sees any.

interface Precache {
  version: string;
  files: string[];
}
declare const __CCEDIT_PRECACHE__: Precache;

const PRECACHE = __CCEDIT_PRECACHE__;
const worker = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `ccedit-${PRECACHE.version}`;
const SCOPE = worker.registration.scope;
const urlOf = (file: string): string => new URL(file, SCOPE).href;
const LISTED = new Set(PRECACHE.files.map(urlOf));
const INDEX = urlOf("index.html");

worker.addEventListener("install", (event) => {
  // cache: "reload" skips the HTTP cache, so a new version never stores an old copy of a file.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.files.map((f) => new Request(urlOf(f), { cache: "reload" })))));
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ccedit-") && k !== CACHE).map((k) => caches.delete(k)))),
  );
});

// The page's update banner asks the waiting worker to take over (Reload).
worker.addEventListener("message", (event) => {
  const data: unknown = event.data;
  if (typeof data === "object" && data !== null && (data as { type?: unknown }).type === "skip-waiting") void worker.skipWaiting();
});

worker.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== worker.location.origin) return;
  url.hash = "";
  const key = url.href === SCOPE ? INDEX : url.href;
  if (!LISTED.has(key)) return;
  event.respondWith(caches.open(CACHE).then((cache) => cache.match(key)).then((hit) => hit ?? fetch(request)));
});
