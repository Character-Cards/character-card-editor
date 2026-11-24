import type { Browser, BrowserContext, Page } from "@playwright/test";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile } from "../../../packages/core/src/index.ts";
import { writeServiceWorker } from "../precache.ts";
import { makeTmp } from "../../../packages/core/test/helpers/tmp.ts";
import { expect, STATIC_ORIGIN, test as base } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, watchErrors } from "./helpers.ts";
import { guardNetwork } from "./net-guard.ts";

// Phase 4 §4: the static build installs as an offline-capable app. Service workers can't run from file://, so the
// offline file has none and these tests run on the static projects only.
//
// Each test opens its own context. Playwright's Firefox bypasses the service worker for every request while request
// interception (context.route) is on, which the fixtures' blocking guard uses: there the guard only records requests
// (any request beyond the app's own files still fails the test); Chromium keeps the blocking guard.
const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const CARD = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "PWA Card", description: "Works offline.", first_mes: "Hi." } };
const UPDATE_BANNER = "A new version of the editor is ready.";

async function appContext(browser: Browser, browserName: string, origin: string): Promise<{ context: BrowserContext; page: Page; violations: string[] }> {
  const context = await browser.newContext();
  const violations = await guardNetwork(context, { origin, block: browserName !== "firefox" });
  return { context, page: await context.newPage(), violations };
}

/** The page is controlled by an activated service worker (a reload after the first visit makes it so). */
async function controlled(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state ?? "none")).toBe("activated");
}

async function rename(page: Page, card: string, name: string): Promise<void> {
  await cardList(page).getByText(card, { exact: true }).click();
  await page.getByRole("tab", { name: "Character", exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
}

async function exportedName(page: Page, card: string): Promise<string> {
  await cardList(page).getByText(card, { exact: true }).click();
  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await dialog.getByLabel("JSON", { exact: true }).check();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const file = await bytesOf(await downloaded);
  await dialog.getByRole("button", { name: "Close" }).click();
  return (liftFile(file.bytes, file.name).doc.data as { name: string }).name;
}

/** A static server of its own, so a test can swap the folder it serves (a "rebuilt dist") without touching the
 * shared `vite preview`. */
const test = base.extend<{ served: { root: string; origin: string } }>({
  served: async ({}, use) => {
    const TYPES: Record<string, string> = {
      ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml",
      ".webmanifest": "application/manifest+json",
    };
    const state = { root: "", origin: "" };
    const server: Server = createServer((req, res) => {
      const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)).replace(/^[/\\]+/, "") || "index.html";
      const file = join(state.root, path);
      if (!file.startsWith(state.root + sep)) return void res.writeHead(403).end();
      try {
        const body = readFileSync(file);
        res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" }).end(body);
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    state.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await use(state);
    await new Promise((resolve) => server.close(resolve));
  },
});

test.describe("installable app (static build)", () => {
  test.beforeEach(({ build }) => {
    test.skip(build === "offline", "the offline file is opened from file://, where service workers can't run");
  });

  test("installs its worker; offline it reloads, imports, edits and exports", async ({ browser, browserName }) => {
    const { context, page, violations } = await appContext(browser, browserName, STATIC_ORIGIN);
    const errors = watchErrors(page);
    await page.goto(`${STATIC_ORIGIN}/`);
    await controlled(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Character Card Editor");
    await importFiles(page, [{ name: "pwa.json", mimeType: "application/json", buffer: json(CARD) }], ["PWA Card"]);
    await rename(page, "PWA Card", "Offline Card");
    await expect(cardList(page).getByText("Offline Card", { exact: true })).toBeVisible();
    expect(await exportedName(page, "Offline Card")).toBe("Offline Card");
    expect(errors).toEqual([]);
    expect(violations).toEqual([]);
    await context.close();
  });

  test("a rebuilt folder shows the update banner; Reload switches version and keeps an edit made just before", async ({ browser, browserName, served }) => {
    const root = makeTmp("ccedit-pwa-");
    try {
      const v1 = join(root, "v1");
      const v2 = join(root, "v2");
      cpSync(DIST, v1, { recursive: true });
      cpSync(DIST, v2, { recursive: true });
      // One changed file: the page itself, marked so the switch is visible; sw.js gets the new list and version.
      const index = join(v2, "index.html");
      writeFileSync(index, readFileSync(index, "utf8").replace("<head>", `<head>\n    <meta name="ccedit-build" content="v2" />`));
      await writeServiceWorker(v2);
      served.root = v1;

      const { context, page, violations } = await appContext(browser, browserName, served.origin);
      const errors = watchErrors(page);
      await page.goto(`${served.origin}/`);
      await controlled(page);
      await importFiles(page, [{ name: "pwa.json", mimeType: "application/json", buffer: json(CARD) }], ["PWA Card"]);
      await expect(page.getByText(UPDATE_BANNER)).toHaveCount(0);

      served.root = v2;
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
      await expect(page.getByText(UPDATE_BANNER)).toBeVisible();
      // Still the old version: nothing reloads on its own, and the old worker serves the old page.
      await page.reload();
      await expect(page.getByText(UPDATE_BANNER)).toBeVisible();
      await expect(page.locator('meta[name="ccedit-build"]')).toHaveCount(0);

      // Typed, and Reload pressed before the field's 500 ms burst ends.
      await rename(page, "PWA Card", "Kept Across Update");
      const reloaded = page.waitForEvent("load");
      await page.getByRole("button", { name: "Reload" }).click();
      await reloaded;
      await expect(page.locator('meta[name="ccedit-build"]')).toHaveCount(1);
      await expect(page.getByText(UPDATE_BANNER)).toHaveCount(0);
      await expect(cardList(page).getByText("Kept Across Update", { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
      expect(violations).toEqual([]);
      await context.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
