import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const core = fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url));
const workspace = fileURLToPath(new URL("./packages/workspace/src/index.ts", import.meta.url));

// Each project sets its own alias (`extends: false`), so nothing leaks between the node and jsdom runs.
export default defineConfig({
  test: {
    // Fails the run if a test leaves a temp folder behind (packages/core/test/helpers/tmp.ts).
    globalSetup: ["./tools/vitest-tmp-guard.ts"],
    projects: [
      {
        extends: false,
        resolve: { alias: { "@ccedit/core": core } },
        test: { name: "node", environment: "node", include: ["packages/core/test/**/*.test.ts", "packages/cli/test/**/*.test.ts"] },
      },
      {
        extends: false,
        resolve: { alias: { "@ccedit/core": core } },
        test: {
          name: "workspace",
          environment: "node",
          include: ["packages/workspace/test/**/*.test.ts"],
          setupFiles: ["./packages/workspace/test/setup.ts"],
        },
      },
      {
        extends: false,
        plugins: [],
        resolve: { alias: { "@ccedit/core": core, "@ccedit/workspace": workspace } },
        test: {
          name: "web",
          environment: "jsdom",
          include: ["apps/web/test/**/*.test.{ts,tsx}"],
          setupFiles: ["./apps/web/test/setup.ts"],
        },
      },
    ],
  },
});
