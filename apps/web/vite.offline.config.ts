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

/** One self-contained file (dist-offline/ccedit.html) that opens from file:// with no server. */
export default defineConfig({
  base: "./",
  plugins: [react(), csp(OFFLINE_CSP), viteSingleFile(), renameTo("ccedit.html")],
  resolve: { alias },
  build: { outDir, target: "es2024", emptyOutDir: true },
});
