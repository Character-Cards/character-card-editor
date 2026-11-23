import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { csp, STATIC_CSP } from "./csp.ts";
import { precache } from "./precache.ts";

export const alias = {
  "@ccedit/core": fileURLToPath(new URL("../../packages/core/src/index.ts", import.meta.url)),
  "@ccedit/workspace": fileURLToPath(new URL("../../packages/workspace/src/index.ts", import.meta.url)),
};

/** The static folder (dist/): relative paths, so it works from any static host or `vite preview`. It is the
 * installable app: manifest and icons (public/), and a service worker with the build's precache list (phase 4 §4). */
export default defineConfig({
  base: "./",
  plugins: [react(), csp(STATIC_CSP), precache()],
  define: { __CCEDIT_SW__: "true" },
  resolve: { alias },
  build: { outDir: "dist", target: "es2024", emptyOutDir: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
});
