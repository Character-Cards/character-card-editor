import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { transformWithOxc, type Plugin } from "vite";

/** The service worker's file name in the static folder (phase 4 §4.2). Registered as ./sw.js; never precached. */
export const SW_FILE = "sw.js";
const SOURCE = fileURLToPath(new URL("./src/sw/sw.ts", import.meta.url));
/** The identifier sw.ts reads its list from; the build replaces it with the list itself. */
const PLACEHOLDER = "__CCEDIT_PRECACHE__";

export interface Precache {
  /** 16 hex digits of a sha256 over every listed file's path and content hash. */
  version: string;
  /** Paths relative to the folder, "/"-separated, sorted. */
  files: string[];
}

/** Every file under `dir`, relative and "/"-separated, sorted; sw.js itself is left out. */
export function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(dir, join(d.parentPath, d.name)).split(sep).join("/"))
    .filter((p) => p !== SW_FILE)
    .sort();
}

const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

/** The precache list for these files and a version that changes whenever any file is added, removed, renamed or changed. */
export function precacheOf(files: readonly { path: string; bytes: Uint8Array }[]): Precache {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const version = sha256(sorted.map((f) => `${f.path}\n${sha256(f.bytes)}\n`).join("")).slice(0, 16);
  return { version, files: sorted.map((f) => f.path) };
}

/** Compiles src/sw/sw.ts with `dir`'s precache list and writes it as dir/sw.js. Returns the list. */
export async function writeServiceWorker(dir: string): Promise<Precache> {
  const files = listFiles(dir);
  const list = precacheOf(files.map((path) => ({ path, bytes: readFileSync(join(dir, path)) })));
  const { code } = await transformWithOxc(readFileSync(SOURCE, "utf8"), SOURCE, { lang: "ts", target: "es2024" });
  const parts = code.split(PLACEHOLDER);
  if (parts.length !== 2) throw new Error(`src/sw/sw.ts must read ${PLACEHOLDER} exactly once`);
  writeFileSync(join(dir, SW_FILE), parts.join(JSON.stringify(list)));
  return list;
}

/** Static build only: links the manifest and icon from index.html, and once the folder is written (public files
 * included) writes sw.js with the precache list of everything in it. */
export function precache(): Plugin {
  let outDir = "";
  return {
    name: "ccedit-precache",
    apply: "build",
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    transformIndexHtml: () => [
      { tag: "link", attrs: { rel: "manifest", href: "./manifest.webmanifest" }, injectTo: "head" },
      { tag: "link", attrs: { rel: "icon", href: "./icons/icon.svg", type: "image/svg+xml" }, injectTo: "head" },
      { tag: "meta", attrs: { name: "theme-color", content: "#2b4c7e" }, injectTo: "head" },
    ],
    async closeBundle() {
      await writeServiceWorker(outDir);
    },
  };
}
