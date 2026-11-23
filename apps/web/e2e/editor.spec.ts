import type { Download, Locator, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { liftFile, readChunks, textChunk, validate, writeChunks, type JsonObject, type LiftedFile } from "../../../packages/core/src/index.ts";
import { expect, OFFLINE_FILE, STATIC_ORIGIN, test, type Build } from "./fixtures.ts";
import { guardNetwork } from "./net-guard.ts";

/** The same guard the `netViolations` fixture puts on the test's own context, for a context the test opens itself. */
const guardOptions = (build: Build) => (build === "static" ? { origin: STATIC_ORIGIN } : { fileRoot: `${dirname(OFFLINE_FILE)}/` });

// ---- fixtures, built here with the core so nothing binary is committed ----
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
/** A V3 JSON card whose nsfw tag gives exactly one judgement (tags-rating:/data/rating, packages/core/src/lift/card.ts). */
const TAGS = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "E2E Tags", description: "A test card.", first_mes: "Hello.", tags: ["nsfw"] } };
const BOOK = { spec: "lorebook_v3", data: { name: "E2E Book", entries: [{ keys: ["castle"], content: "A castle on a hill.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} }], extensions: {} } };
const V2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "E2E PNG", description: "From a PNG.", personality: "", scenario: "", first_mes: "Hi.", mes_example: "", creator_notes: "", system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: [], creator: "e2e", character_version: "1", extensions: {} } };
/** A valid 1×1 PNG. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** A V2 card in a PNG `chara` chunk, written with the core's PNG chunk writer. */
function pngCard(): Buffer {
  const chunks = readChunks(new Uint8Array(Buffer.from(PIXEL, "base64")));
  const end = chunks.findIndex((c) => c.type === "IEND");
  chunks.splice(end, 0, textChunk("chara", Buffer.from(JSON.stringify(V2)).toString("base64")));
  return Buffer.from(writeChunks(chunks));
}

const FILES = [
  { name: "e2e-tags.json", mimeType: "application/json", buffer: json(TAGS) },
  { name: "e2e-book.json", mimeType: "application/json", buffer: json(BOOK) },
  { name: "e2e-png.png", mimeType: "image/png", buffer: pngCard() },
];

// ---- helpers ----
/** Uncaught page errors and CSP violations; both must stay empty. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && /Content[- ]Security[- ]Policy/i.test(m.text())) errors.push(`csp: ${m.text()}`);
  });
  return errors;
}

const cardList = (page: Page): Locator => page.getByRole("region", { name: "Cards" });
const actions = (page: Page): Locator => page.getByRole("group", { name: "Workspace actions" });
const memoryBanner = (page: Page): Locator => page.getByText("won't let the editor keep data here", { exact: false });

async function bytesOf(download: Download): Promise<{ name: string; bytes: Uint8Array }> {
  const path = await download.path();
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(path)) };
}

/** Lift an exported file again with the core and require a clean V4 document of the expected kind. */
function checkV4(file: { name: string; bytes: Uint8Array }, kind: "card" | "lorebook"): LiftedFile {
  const lifted = liftFile(file.bytes, file.name);
  expect(lifted.kind).toBe(kind);
  expect(lifted.report.form).toBe(kind === "card" ? "v4" : "lorebook-v4");
  expect(validate(lifted.doc, kind).filter((d) => d.severity === "error")).toEqual([]);
  return lifted;
}

async function exportOne(page: Page, cardName: string, format: "JSON" | "PNG" | "CHARX"): Promise<{ name: string; bytes: Uint8Array }> {
  await cardList(page).getByText(cardName, { exact: true }).click();
  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await expect(dialog.getByText(`1 card: ${cardName}.`)).toBeVisible();
  await dialog.getByLabel(format, { exact: true }).check();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const file = await bytesOf(await downloaded);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  return file;
}

/** Every `cards` record in the app's IndexedDB, as text ("" when it can't be read). */
function storedCards(page: Page): Promise<string> {
  return page.evaluate(() => new Promise<string>((resolve) => {
    try {
      const open = indexedDB.open("ccedit");
      open.onerror = () => resolve("");
      open.onsuccess = () => {
        const db = open.result;
        try {
          const all = db.transaction("cards", "readonly").objectStore("cards").getAll();
          all.onsuccess = () => { db.close(); resolve(JSON.stringify(all.result)); };
          all.onerror = () => { db.close(); resolve(""); };
        } catch {
          db.close();
          resolve("");
        }
      };
    } catch {
      resolve("");
    }
  }));
}

// Runs once per project: {chromium,firefox}-{static,offline} (playwright.config.ts). The `netViolations` fixture
// guards this test's own context automatically.
test("import, review, edit and undo, export, back up, reload, restore", async ({ page, browser, appUrl, build }, info) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await page.goto(appUrl);
  const cards = cardList(page);

  await test.step("import a PNG card, a V3 JSON card and a lorebook", async () => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await (await chooser).setFiles(FILES);
    for (const name of ["E2E Tags", "E2E Book", "E2E PNG"]) await expect(cards.getByText(name, { exact: true })).toBeVisible();
  });

  await test.step("the Problems panel shows a real Worker result, with no CSP violation", async () => {
    await cards.getByText("E2E Tags", { exact: true }).click();
    await page.getByRole("tablist", { name: "Side panel" }).getByRole("tab", { name: "Problems" }).click();
    // The pending nsfw judgement gives tags-rating exactly one warning, computed in the Worker (worker-src 'self' / blob:).
    await expect(page.getByText("0 errors, 1 warning, 0 notes")).toBeVisible();
    await expect(page.getByText("Could not check this card")).toHaveCount(0);
    expect(errors).toEqual([]);
    await page.getByRole("tablist", { name: "Side panel" }).getByRole("tab", { name: "Review" }).click();
  });

  await test.step("resolve the nsfw judgement with Reject", async () => {
    await cards.getByText("E2E Tags", { exact: true }).click();
    await page.getByRole("tab", { name: "Review" }).click();
    const review = page.getByRole("tabpanel", { name: "Review" });
    await expect(review.getByText("The nsfw tag was read as rating: adult.", { exact: false })).toBeVisible();
    await expect(review.getByRole("button", { name: "Finish review" })).toBeDisabled();
    await review.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(review.getByRole("button", { name: "Finish review" })).toBeEnabled();
  });

  await test.step("edit the name, undo and redo with the keyboard", async () => {
    await page.getByRole("tab", { name: "Character" }).click();
    await page.getByLabel("Name", { exact: true }).fill("E2E Edited");
    await expect(cards.getByText("E2E Edited", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Character" }).focus();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(cards.getByText("E2E Tags", { exact: true })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(cards.getByText("E2E Edited", { exact: true })).toBeVisible();
  });

  await test.step("the Scripts tab runs a pattern test in the real Worker, with no CSP violation", async () => {
    await page.getByRole("tab", { name: "Scripts" }).click();
    await page.getByRole("button", { name: "Add script" }).click();
    const pane = page.getByRole("group", { name: "New script" });
    await pane.getByText("Test", { exact: true }).click();
    const panel = pane.getByRole("region", { name: "Test New script" });
    await panel.getByLabel("Sample text").fill("an example here");
    await panel.getByRole("button", { name: "Run test" }).click();
    const result = panel.getByRole("status", { name: "Test result" });
    await expect(result).toBeVisible();
    await expect(result.getByText("1 match")).toBeVisible();
    // The default script replaces "example" with nothing.
    await expect(result.locator("pre.pattern-output")).toHaveText("an  here");
    expect(errors).toEqual([]);
    await page.getByRole("tab", { name: "Character" }).click();
  });

  await test.step("export JSON, PNG and CHARX and validate each with the core", async () => {
    const asJson = await exportOne(page, "E2E Edited", "JSON");
    expect(asJson.name).toBe("e2e-tags.v4.json");
    const lifted = checkV4(asJson, "card");
    const data = lifted.doc.data as JsonObject;
    expect(data.name).toBe("E2E Edited");
    expect(data.rating).toBeUndefined();
    expect(JSON.parse(Buffer.from(asJson.bytes).toString("utf8")).data.extensions.ccedit.source.fileName).toBe("e2e-tags.json");

    const asPng = await exportOne(page, "E2E PNG", "PNG");
    expect(asPng.name).toBe("e2e-png.v4+v31.png");
    expect(checkV4(asPng, "card").source.container).toBe("png");

    const asCharx = await exportOne(page, "E2E PNG", "CHARX");
    expect(asCharx.name).toBe("e2e-png.v4+v31.charx");
    expect(checkV4(asCharx, "card").source.container).toBe("charx");

    const book = await exportOne(page, "E2E Book", "JSON");
    expect(book.name).toBe("e2e-book.v4.json");
    checkV4(book, "lorebook");
  });

  const backupPath = info.outputPath("backup.zip");
  await test.step("back up the workspace", async () => {
    const downloaded = page.waitForEvent("download");
    await actions(page).getByRole("button", { name: "Back up workspace" }).click();
    const backup = await downloaded;
    expect(backup.suggestedFilename()).toMatch(/^ccedit-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    await backup.saveAs(backupPath);
  });

  await test.step("reload: the edit persisted, or the memory banner says why not", async () => {
    if (await memoryBanner(page).isVisible()) {
      await page.reload();
      await expect(memoryBanner(page)).toBeVisible();
      await expect(cards.getByText("E2E Edited", { exact: true })).toHaveCount(0);
    } else {
      await expect.poll(() => storedCards(page), { timeout: 10_000 }).toContain("E2E Edited");
      await page.reload();
      await expect(cards.getByText("E2E Edited", { exact: true })).toBeVisible();
      await expect(cards.getByText("E2E Book", { exact: true })).toBeVisible();
    }
  });

  await test.step("restore the backup into a fresh browser context", async () => {
    const fresh = await browser.newContext();
    try {
      const freshViolations = await guardNetwork(fresh, guardOptions(build));
      const restored = await fresh.newPage();
      const freshErrors = watchErrors(restored);
      await restored.goto(appUrl);
      await expect(cardList(restored).getByText("E2E Edited", { exact: true })).toHaveCount(0);
      const chooser = restored.waitForEvent("filechooser");
      await actions(restored).getByRole("button", { name: "Restore…" }).click();
      await (await chooser).setFiles(backupPath);
      await expect(restored.getByText("Restored 3 cards.")).toBeVisible();
      for (const name of ["E2E Edited", "E2E Book", "E2E PNG"]) {
        await expect(cardList(restored).getByText(name, { exact: true })).toBeVisible();
      }
      expect(freshViolations).toEqual([]);
      expect(freshErrors).toEqual([]);
    } finally {
      await fresh.close();
    }
  });

  expect(errors).toEqual([]);
});
