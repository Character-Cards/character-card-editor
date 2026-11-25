import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// For `pnpm --filter @ccedit/core exec vitest run …` (the root vitest.config.ts runs the whole suite). The vendored
// v3-export build imports the reference core by its package name (test/helpers/reference.ts), as the root config's
// node project points it.
const referenceCore = fileURLToPath(new URL("../../vendor/character-card-specs/core/dist/index.js", import.meta.url));

export default defineConfig({
  resolve: { alias: { "character-card-specs": referenceCore } },
  test: { environment: "node", globalSetup: ["../../tools/vitest-tmp-guard.ts"] },
});
