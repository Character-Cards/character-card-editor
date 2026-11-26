import { test as base, expect } from "@playwright/test";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { guardNetwork } from "./net-guard.ts";

export type Build = "static" | "offline";
export interface BuildOptions { build: Build }

/** The port `vite preview` serves apps/web/dist on for the e2e run: 4173 (apps/web/vite.config.ts), or
 * `CCEDIT_E2E_PORT` so a release check can run while another preview holds 4173. */
export const STATIC_PORT = Number(process.env["CCEDIT_E2E_PORT"] ?? 4173);
/** Where `vite preview` serves apps/web/dist during the e2e run. */
export const STATIC_ORIGIN = `http://127.0.0.1:${STATIC_PORT}`;
export const OFFLINE_FILE = fileURLToPath(new URL("../dist-offline/ccedit.html", import.meta.url));
export const OFFLINE_URL = pathToFileURL(OFFLINE_FILE).href;

/** `build` comes from the project (playwright.config.ts); `appUrl` is that build's page. The network guard is
 * automatic: a test fails when the page asked for anything beyond the app's own files. */
export const test = base.extend<BuildOptions & { appUrl: string; netViolations: string[] }>({
  build: ["static", { option: true }],
  appUrl: async ({ build }, use) => {
    await use(build === "static" ? `${STATIC_ORIGIN}/` : OFFLINE_URL);
  },
  netViolations: [
    async ({ context, build }, use) => {
      const violations = await guardNetwork(context, build === "static" ? { origin: STATIC_ORIGIN } : { fileRoot: `${dirname(OFFLINE_FILE)}/` });
      await use(violations);
      expect(violations, "requests beyond the app's own files").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
