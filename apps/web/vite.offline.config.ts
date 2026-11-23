import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { csp, OFFLINE_CSP } from "./csp.ts";
import { alias } from "./vite.config.ts";

const outDir = fileURLToPath(new URL("./dist-offline/", import.meta.url));

/** Renames the written page to ccedit.html, after vite-plugin-singlefile has inlined everything into it. */
const renameTo = (fileName: string): Plugin => ({
  name: "ccedit-rename-html",
  apply: "build",
  closeBundle() {
    renameSync(`${outDir}index.html`, `${outDir}${fileName}`);
  },
});

const spawn = fileURLToPath(new URL("./src/workers/spawn.ts", import.meta.url));
const spawnOffline = fileURLToPath(new URL("./src/workers/spawn.offline.ts", import.meta.url));

/** Swaps src/workers/spawn.ts for spawn.offline.ts, whose Workers are inlined (`?worker&inline`) and start from
 * blob: URLs: vite-plugin-singlefile inlines scripts, not Worker files, and a file:// page can't load one. */
const inlineWorkers = (): Plugin => ({
  name: "ccedit-inline-workers",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!/workers\/spawn(\.ts)?$/.test(source)) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === spawn ? spawnOffline : null;
  },
});

/** One self-contained file (dist-offline/ccedit.html) that opens from file:// with no server. No manifest, icons or
 * service worker: service workers can't run from file:// (phase 4 §4), so public/ isn't copied. */
export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [inlineWorkers(), react(), csp(OFFLINE_CSP), viteSingleFile(), renameTo("ccedit.html")],
  define: { __CCEDIT_SW__: "false" },
  resolve: { alias },
  build: { outDir, target: "es2024", emptyOutDir: true },
});
