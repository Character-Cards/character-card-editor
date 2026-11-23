/** The app's Workers as the static build loads them: each is its own file next to the page (CSP `worker-src 'self'`).
 * The offline build swaps this module for spawn.offline.ts (vite.offline.config.ts). */
export const spawnValidationWorker = (): Worker =>
  new Worker(new URL("../validate/validate.worker.ts", import.meta.url), { type: "module", name: "ccedit-validate" });
export const spawnPatternWorker = (): Worker =>
  new Worker(new URL("../scripts/pattern.worker.ts", import.meta.url), { type: "module", name: "ccedit-pattern" });
