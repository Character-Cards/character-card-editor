import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readChunks, textChunk, writeChunks } from "../../../packages/core/src/index.ts";
import { makeTmp } from "../../../packages/core/test/helpers/tmp.ts";
import { expect, test } from "./fixtures.ts";
import { cardList, importFiles, json, watchErrors } from "./helpers.ts";

// Phase 6 end to end (spec §10), in both browsers and both builds; the `netViolations` fixture guards each context.

/** A V1 card (no data wrapper). */
const v1 = (name: string, creator = "e2e") => ({ name, description: "", personality: "", scenario: "", first_mes: "Hi.", mes_example: "", creator });
/** A V2 card (V1 has no creator field, so sorting by creator needs V2). */
const v2 = (name: string, creator: string) => ({ spec: "chara_card_v2", spec_version: "2.0", data: { ...v1(name, creator), creator_notes: "", system_prompt: "",
  post_history_instructions: "", alternate_greetings: [], tags: [], character_version: "1", extensions: {} } });
const file = (name: string, value: unknown) => ({ name, mimeType: "application/json", buffer: json(value) });

/** A valid 1×1 PNG with a V1 card named `name` in its `chara` chunk, written with the core's PNG chunk writer. */
function pngCard(name: string): Buffer {
  const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const chunks = readChunks(new Uint8Array(Buffer.from(pixel, "base64")));
  chunks.splice(chunks.findIndex((c) => c.type === "IEND"), 0, textChunk("chara", Buffer.from(JSON.stringify(v1(name))).toString("base64")));
  return Buffer.from(writeChunks(chunks));
}

test("a SillyTavern World Info file is listed as a lorebook read from st-world-info", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  const buffer = readFileSync(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url));
  await importFiles(page, [{ name: "saltmarsh.json", mimeType: "application/json", buffer }], []);
  const row = cardList(page).getByRole("button").filter({ hasText: "st-world-info → V4 · lorebook" });
  await expect(row).toHaveCount(1);
  // Four Appendix F judgements; one entry's settings are §13.4 step 6's (mechanical).
  await expect(row.getByText("4 to review")).toBeVisible();
  await expect(row.getByText(/error/)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Source form" }).locator("option", { hasText: "st-world-info" })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("the card list sorts by name by default; another order is remembered", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("c.json", v2("E2E Sort Cy", "zed")), file("a.json", v2("E2E Sort Al", "")), file("b.json", v2("E2E Sort Bo", "amy"))],
    ["E2E Sort Cy", "E2E Sort Al", "E2E Sort Bo"]);
  const sort = page.getByRole("combobox", { name: "Sort" });
  const names = cardList(page).locator(".card-name");
  await expect(sort).toHaveValue("name");
  await expect(names).toHaveText(["E2E Sort Al", "E2E Sort Bo", "E2E Sort Cy"]);
  // Creator: A–Z, the card with no creator last.
  await sort.selectOption("creator");
  await expect(names).toHaveText(["E2E Sort Bo", "E2E Sort Cy", "E2E Sort Al"]);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Sort" })).toHaveValue("creator");
  await expect(names).toHaveText(["E2E Sort Bo", "E2E Sort Cy", "E2E Sort Al"]);
  await page.getByRole("combobox", { name: "Sort" }).selectOption("name");
  await expect(names).toHaveText(["E2E Sort Al", "E2E Sort Bo", "E2E Sort Cy"]);
  expect(errors).toEqual([]);
});

test("import a folder: cards at any depth; a .DS_Store and a card folder skipped and counted", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  const root = makeTmp("ccedit-e2e-folder-");
  try {
    const lib = join(root, "lib");
    mkdirSync(join(lib, "sub", "deeper"), { recursive: true });
    mkdirSync(join(lib, "Aria.v4", "text"), { recursive: true });
    writeFileSync(join(lib, "one.json"), json(v1("E2E Folder One")));
    writeFileSync(join(lib, "sub", "two.png"), pngCard("E2E Folder Two"));
    writeFileSync(join(lib, "sub", "deeper", "three.JSON"), json(v1("E2E Folder Three")));
    writeFileSync(join(lib, ".DS_Store"), Buffer.from([0, 0, 0, 1, 66, 117, 100, 49]));
    writeFileSync(join(lib, "notes.txt"), "not a card");
    writeFileSync(join(lib, "Aria.v4", "ccedit-folder.json"), json({ format: 1, kind: "card", container: "json" }));
    writeFileSync(join(lib, "Aria.v4", "card.json"), json(v1("E2E Never Imported")));
    writeFileSync(join(lib, "Aria.v4", "text", "description.md"), "\n");

    await page.goto(appUrl);
    await expect(page.getByRole("button", { name: "Import folder…" })).toBeEnabled();
    await page.getByTestId("import-folder-input").setInputFiles(lib);
    await expect(page.getByText("Imported 3 cards; 0 already in the workspace; 0 failed; 5 other files skipped", { exact: true })).toBeVisible();
    for (const name of ["E2E Folder One", "E2E Folder Two", "E2E Folder Three"]) await expect(cardList(page).getByText(name, { exact: true })).toBeVisible();
    await expect(cardList(page).getByText("E2E Never Imported", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Import problems" }).getByRole("listitem")).toHaveText([/lib\/Aria\.v4: a card folder — pack it with ccedit pack/]);
    expect(errors).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("open a card's picture full size and close it", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [{ name: "pic.png", mimeType: "image/png", buffer: pngCard("E2E Picture") }], ["E2E Picture"]);
  const thumb = page.getByRole("button", { name: "View the picture of E2E Picture full size" });
  await thumb.click();
  const dialog = page.getByRole("dialog", { name: "Picture of E2E Picture" });
  await expect(dialog.getByText(/^1 × 1 pixels · \d+ B$/)).toBeVisible();
  const img = dialog.getByRole("img", { name: "Picture of E2E Picture" });
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  await dialog.getByRole("button", { name: "100%" }).click();
  await expect(dialog.getByRole("button", { name: "100%" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(thumb).toBeFocused();
  expect(errors).toEqual([]);
});
