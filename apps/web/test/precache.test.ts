// @vitest-environment node
import { afterAll, describe, expect, test } from "vitest";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeTmp } from "../../../packages/core/test/helpers/tmp.ts";
import { listFiles, precacheOf, SW_FILE, writeServiceWorker, type Precache } from "../precache.ts";

const web = fileURLToPath(new URL("../", import.meta.url));
const MISSING = "run `pnpm build:web && pnpm build:offline` first (the root `release-check` script does)";
const bytes = (s: string) => new TextEncoder().encode(s);

/** Every fakeDist() folder; removed after this file's tests. */
const dists: string[] = [];
afterAll(() => {
  for (const d of dists.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A folder shaped like a static build. */
function fakeDist(files: Record<string, string> = { "index.html": "<!doctype html>", "assets/index-a1.js": "1", "assets/w.worker-b2.js": "2", "icons/icon-192.png": "png" }): string {
  const dir = makeTmp("ccedit-precache-");
  dists.push(dir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

/** The precache list compiled into a written sw.js. */
function listIn(swJs: string): Precache {
  const m = /const PRECACHE = (\{.*?\});/.exec(swJs);
  if (!m) throw new Error("no precache list in sw.js");
  return JSON.parse(m[1]!) as Precache;
}

describe("precacheOf", () => {
  const base = [{ path: "index.html", bytes: bytes("a") }, { path: "assets/x.js", bytes: bytes("b") }];
  test("lists every file, sorted, with a 16-hex version", () => {
    const p = precacheOf(base);
    expect(p.files).toEqual(["assets/x.js", "index.html"]);
    expect(p.version).toMatch(/^[0-9a-f]{16}$/);
  });
  test("the version is the same for the same files in any order", () => {
    expect(precacheOf([...base].reverse()).version).toBe(precacheOf(base).version);
  });
  test("the version changes when any file's content changes, or a file is added, removed or renamed", () => {
    const v = precacheOf(base).version;
    expect(precacheOf([base[0]!, { path: "assets/x.js", bytes: bytes("c") }]).version).not.toBe(v);
    expect(precacheOf([...base, { path: "icons/i.png", bytes: bytes("") }]).version).not.toBe(v);
    expect(precacheOf([base[0]!]).version).not.toBe(v);
    expect(precacheOf([base[0]!, { path: "assets/y.js", bytes: bytes("b") }]).version).not.toBe(v);
  });
});

describe("listFiles and writeServiceWorker", () => {
  test("every file under the folder, '/'-separated, sw.js left out", () => {
    const dir = fakeDist();
    writeFileSync(join(dir, SW_FILE), "old");
    expect(listFiles(dir)).toEqual(["assets/index-a1.js", "assets/w.worker-b2.js", "icons/icon-192.png", "index.html"]);
  });
  test("sw.js carries the folder's list and version, and a changed file changes the version", async () => {
    const dir = fakeDist();
    const first = await writeServiceWorker(dir);
    const sw = readFileSync(join(dir, SW_FILE), "utf8");
    expect(listIn(sw)).toEqual(first);
    expect(first.files).toEqual(listFiles(dir));
    expect(sw).not.toContain("__CCEDIT_PRECACHE__");
    writeFileSync(join(dir, "assets/index-a1.js"), "changed");
    const second = await writeServiceWorker(dir);
    expect(second.files).toEqual(first.files);
    expect(second.version).not.toBe(first.version);
    expect(listIn(readFileSync(join(dir, SW_FILE), "utf8")).version).toBe(second.version);
  });
});

/** Runs a written sw.js in a fake ServiceWorkerGlobalScope at https://ccedit.test/app/. */
async function loadWorker(
  dir: string,
  respond: (r: Request) => Response | Promise<Response> = (r) => new Response(`body of ${r.url}`),
  /** Cache puts of these urls fail (a full disk, say). */
  putFails: (url: string) => boolean = () => false,
) {
  const code = readFileSync(join(dir, SW_FILE), "utf8");
  const listeners = new Map<string, (e: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const fetched: string[] = [];
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        put: async (url: string, response: Response) => {
          if (putFails(url)) throw new DOMException("quota", "QuotaExceededError");
          store.set(url, response);
        },
        match: async (url: string) => store.get(url)?.clone(),
      };
    },
    has: async (name: string) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const self = {
    location: new URL("https://ccedit.test/app/sw.js"),
    registration: { scope: "https://ccedit.test/app/" },
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    skipWaiting: async () => { skipped += 1; },
  };
  let skipped = 0;
  new Function("self", "caches", "fetch", code)(self, caches, async (r: Request) => {
    fetched.push(`${r.url} ${r.cache}`);
    return respond(r);
  });
  const lifecycle = async (type: "install" | "activate") => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
  };
  const fetchEvent = async (url: string, method = "GET") => {
    let response: Promise<Response> | undefined;
    listeners.get("fetch")!({ request: new Request(url, { method }), respondWith: (r: Promise<Response>) => { response = r; } });
    return response === undefined ? undefined : (await response).text();
  };
  return { lifecycle, fetchEvent, stores, fetched, message: (data: unknown) => listeners.get("message")!({ data }), skipped: () => skipped };
}

describe("the service worker", () => {
  test("install caches exactly the listed files (bypassing the HTTP cache) under ccedit-<version>", async () => {
    const dir = fakeDist();
    const { version, files } = await writeServiceWorker(dir);
    const sw = await loadWorker(dir);
    await sw.lifecycle("install");
    expect([...sw.stores.keys()]).toEqual([`ccedit-${version}`]);
    expect(sw.fetched).toEqual(files.map((f) => `https://ccedit.test/app/${f} reload`));
  });
  test("a redirected index.html is stored unredirected and served for a navigation", async () => {
    const dir = fakeDist();
    await writeServiceWorker(dir);
    const redirected = (r: Request) => {
      const res = new Response(`body of ${r.url}`, { status: 200, headers: { "content-type": "text/html" } });
      if (r.url.endsWith("/index.html")) Object.defineProperty(res, "redirected", { value: true });
      return res;
    };
    const sw = await loadWorker(dir, redirected);
    await sw.lifecycle("install");
    const stored = [...sw.stores.values()][0]!.get("https://ccedit.test/app/index.html")!;
    expect(stored.redirected).toBe(false);
    expect(stored.status).toBe(200);
    expect(stored.headers.get("content-type")).toBe("text/html");
    expect(await sw.fetchEvent("https://ccedit.test/app/")).toBe("body of https://ccedit.test/app/index.html");
  });
  test("a response that is not ok fails the install and stores nothing", async () => {
    const dir = fakeDist();
    await writeServiceWorker(dir);
    const sw = await loadWorker(dir, (r) => (r.url.endsWith("w.worker-b2.js") ? new Response("gone", { status: 404 }) : new Response("ok")));
    await expect(sw.lifecycle("install")).rejects.toThrow(/404/);
    expect([...sw.stores.values()].every((s) => s.size === 0)).toBe(true);
  });
  test("an install that fails while storing deletes the partial cache it made", async () => {
    const dir = fakeDist();
    const { files } = await writeServiceWorker(dir);
    const sw = await loadWorker(dir, undefined, (url) => url.endsWith(files[1]!));
    sw.stores.set("someone-else", new Map([["k", new Response("kept")]]));
    await expect(sw.lifecycle("install")).rejects.toThrow(/quota/);
    expect([...sw.stores.keys()]).toEqual(["someone-else"]);
  });
  test("…but a ccedit-<version> cache that was already there is left alone", async () => {
    const dir = fakeDist();
    const { version, files } = await writeServiceWorker(dir);
    const sw = await loadWorker(dir, undefined, (url) => url.endsWith(files[1]!));
    sw.stores.set(`ccedit-${version}`, new Map([["https://ccedit.test/app/index.html", new Response("complete")]]));
    await expect(sw.lifecycle("install")).rejects.toThrow(/quota/);
    expect([...sw.stores.keys()]).toEqual([`ccedit-${version}`]);
  });
  test("activate deletes every other ccedit-* cache and nothing else", async () => {
    const dir = fakeDist();
    const { version } = await writeServiceWorker(dir);
    const sw = await loadWorker(dir);
    sw.stores.set("ccedit-old", new Map());
    sw.stores.set("someone-else", new Map());
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    expect([...sw.stores.keys()].sort()).toEqual([`ccedit-${version}`, "someone-else"]);
  });
  test("fetch answers same-origin GETs for listed files from the cache; everything else passes through", async () => {
    const dir = fakeDist();
    await writeServiceWorker(dir);
    const sw = await loadWorker(dir);
    await sw.lifecycle("install");
    expect(await sw.fetchEvent("https://ccedit.test/app/assets/index-a1.js")).toBe("body of https://ccedit.test/app/assets/index-a1.js");
    // The folder itself is the page.
    expect(await sw.fetchEvent("https://ccedit.test/app/")).toBe("body of https://ccedit.test/app/index.html");
    expect(await sw.fetchEvent("https://ccedit.test/app/assets/unlisted.js")).toBeUndefined();
    expect(await sw.fetchEvent("https://ccedit.test/app/index.html?x=1")).toBeUndefined();
    expect(await sw.fetchEvent("https://elsewhere.test/app/index.html")).toBeUndefined();
    expect(await sw.fetchEvent("https://ccedit.test/app/index.html", "POST")).toBeUndefined();
    expect(sw.stores.size).toBe(1);
  });
  test("a skip-waiting message activates the waiting worker; other messages do nothing", async () => {
    const dir = fakeDist();
    await writeServiceWorker(dir);
    const sw = await loadWorker(dir);
    sw.message({ type: "other" });
    sw.message(null);
    expect(sw.skipped()).toBe(0);
    sw.message({ type: "skip-waiting" });
    expect(sw.skipped()).toBe(1);
  });
});

describe("the built folders", () => {
  test("dist/sw.js lists every file the static build emitted, Worker chunks, manifest and icons included", (ctx) => {
    const dist = join(web, "dist");
    if (!existsSync(join(dist, SW_FILE))) {
      ctx.skip(`apps/web/dist/sw.js is missing: ${MISSING}`);
      return;
    }
    const list = listIn(readFileSync(join(dist, SW_FILE), "utf8"));
    const files = listFiles(dist);
    expect(list.files).toEqual(files);
    expect(list.version).toBe(precacheOf(files.map((path) => ({ path, bytes: readFileSync(join(dist, path)) }))).version);
    for (const want of ["index.html", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-512-maskable.png"]) {
      expect(files).toContain(want);
    }
    expect(files.filter((f) => /^assets\/(validate|pattern)\.worker-.*\.js$/.test(f))).toHaveLength(2);
    expect(readFileSync(join(dist, "index.html"), "utf8")).toMatch(/<link rel="manifest" href="\.\/manifest\.webmanifest"/);
  });
  test("the offline file has no manifest and no service worker", (ctx) => {
    const html = join(web, "dist-offline", "ccedit.html");
    if (!existsSync(html)) {
      ctx.skip(`dist-offline/ccedit.html is missing: ${MISSING}`);
      return;
    }
    const text = readFileSync(html, "utf8");
    expect(text.includes("manifest.webmanifest"), "links no manifest").toBe(false);
    expect(text.includes("sw.js"), "registers no service worker").toBe(false);
  });
});
