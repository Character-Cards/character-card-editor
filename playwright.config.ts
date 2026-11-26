import { defineConfig, devices } from "@playwright/test";
import { STATIC_ORIGIN, STATIC_PORT, type BuildOptions } from "./apps/web/e2e/fixtures.ts";

/** Every test runs four times: Chromium and Firefox, against the static folder (served by `vite preview`) and against
 * the offline ccedit.html (opened from file://). Build both first: `pnpm e2e` does. */
export default defineConfig<BuildOptions>({
  testDir: "./apps/web/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { trace: "retain-on-failure" },
  webServer: {
    // The same preview as `pnpm --filter @ccedit/web run preview`, on STATIC_PORT (CCEDIT_E2E_PORT, default 4173).
    command: `pnpm --filter @ccedit/web exec vite preview --host 127.0.0.1 --port ${STATIC_PORT} --strictPort`,
    url: `${STATIC_ORIGIN}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: "chromium-static", use: { ...devices["Desktop Chrome"], build: "static" } },
    { name: "chromium-offline", use: { ...devices["Desktop Chrome"], build: "offline" } },
    { name: "firefox-static", use: { ...devices["Desktop Firefox"], build: "static" } },
    { name: "firefox-offline", use: { ...devices["Desktop Firefox"], build: "offline" } },
  ],
});
