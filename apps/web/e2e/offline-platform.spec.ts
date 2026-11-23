import { CORE_VERSION } from "../../../packages/core/src/version.ts";
import { expect, test } from "./fixtures.ts";

// The platform the editor relies on, in both browsers and both builds. The offline ccedit.html is the file://
// artefact: the multi-file static folder is not expected to load from file:// in Chromium (its module script is
// blocked by CORS for origin "null"), so it is only tested over http.

test("the page renders the core version", async ({ page, appUrl }) => {
  await page.goto(appUrl);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Character Card Editor");
  await expect(page.getByTestId("core-version")).toHaveText(`core ${CORE_VERSION}`);
});

test("IndexedDB keeps a Uint8Array across a reload", async ({ page, appUrl }) => {
  await page.goto(appUrl);
  const put = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("ccedit-spike", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("bytes");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("bytes", "readwrite");
      tx.objectStore("bytes").put(new Uint8Array([0, 1, 2, 250, 255]), "k");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return "ok";
  });
  expect(put).toBe("ok");
  await page.reload();
  const got = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("ccedit-spike", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const value = await new Promise<unknown>((resolve, reject) => {
      const req = db.transaction("bytes").objectStore("bytes").get("k");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return { isBytes: value instanceof Uint8Array, bytes: value instanceof Uint8Array ? Array.from(value) : null };
  });
  expect(got).toEqual({ isBytes: true, bytes: [0, 1, 2, 250, 255] });
});

test("BroadcastChannel reaches a second page of the app", async ({ context, page, appUrl }) => {
  await page.goto(appUrl);
  const other = await context.newPage();
  await other.goto(appUrl);
  const received = page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const channel = new BroadcastChannel("ccedit-spike");
        channel.onmessage = (e) => {
          channel.close();
          resolve(e.data);
        };
        // Tell the test this page is listening, then wait for the other page's message.
        document.title = "listening";
      }),
  );
  await expect(page).toHaveTitle("listening");
  await other.evaluate(() => {
    const channel = new BroadcastChannel("ccedit-spike");
    channel.postMessage({ hello: "from the other tab" });
    channel.close();
  });
  expect(await received).toEqual({ hello: "from the other tab" });
});

test("the Content Security Policy stops a request to another origin", async ({ page, appUrl }) => {
  await page.goto(appUrl);
  const outcome = await page.evaluate(async () => {
    const violated = new Promise<string>((resolve) => {
      document.addEventListener("securitypolicyviolation", (e) => resolve(e.effectiveDirective), { once: true });
    });
    const fetched = await fetch("https://example.invalid/leak").then(() => "sent", () => "failed");
    return { fetched, directive: await violated };
  });
  expect(outcome).toEqual({ fetched: "failed", directive: "connect-src" });
});
