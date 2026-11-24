import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures.ts";
import { cardList, importFiles, watchErrors } from "./helpers.ts";

// Phase 7 end to end (spec §7): one file of each app imports, and its items are listed with their source forms, in
// both browsers and both builds; the `netViolations` fixture guards each context (an Agnai avatar URL is never fetched).

const fixture = (path: string, mimeType = "application/octet-stream") => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  mimeType,
  buffer: readFileSync(new URL(`../../../fixtures/apps/${path}`, import.meta.url)),
});

test("an Agnai character and memory book, a RisuAI lorebook and module, and a Voxta package are listed item by item", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [
    fixture("agnai/character-wpp.json", "application/json"),
    fixture("agnai/memory-book.json", "application/json"),
    fixture("risu/saltmarsh-lore.json", "application/json"),
    fixture("risu/tidewatch.risum"),
    fixture("voxta/harbour.voxpkg"),
  ], ["Ash", "Lantern Shrine", "saltmarsh-lore", "Tidewatch harbour", "Mira", "Tomas", "Saltmarsh", "Mira's memories"]);
  const form = (name: string) => cardList(page).getByRole("button").filter({ has: page.getByText(name, { exact: true }) }).locator(".card-form");
  await expect(form("Ash")).toHaveText("agnai-character → V4");
  await expect(form("Lantern Shrine")).toHaveText("agnai-memory → V4 · lorebook");
  await expect(form("saltmarsh-lore")).toHaveText("risu-lorebook → V4 · lorebook");
  await expect(form("Tidewatch harbour")).toHaveText("risu-module → V4 · lorebook");
  for (const name of ["Mira", "Tomas"]) await expect(form(name)).toHaveText("voxta-character → V4 · from harbour.voxpkg");
  for (const name of ["Saltmarsh", "Mira's memories"]) await expect(form(name)).toHaveText("voxta-book → V4 · lorebook · from harbour.voxpkg");
  const forms = page.getByRole("combobox", { name: "Source form" }).locator("option");
  for (const f of ["agnai-character", "agnai-memory", "risu-lorebook", "risu-module", "voxta-book", "voxta-character"]) {
    await expect(forms.filter({ hasText: new RegExp(`^${f}$`) })).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

test("a Voxta .voxpak is refused with the way out; the package imported twice names each item already there", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  const pkg = fixture("voxta/harbour.voxpkg");
  await importFiles(page, [pkg, { ...pkg, name: "harbour.voxpak" }], ["Mira"]);
  const problems = page.getByRole("list", { name: "Import problems" });
  await expect(problems.getByRole("listitem")).toHaveText([/harbour\.voxpak couldn't be imported: Voxta's \.voxpak format isn't documented; export as \.zip from Voxta instead/]);
  await importFiles(page, [pkg], []);
  await expect(problems.getByRole("listitem")).toHaveCount(5);
  for (const label of ["Mira", "Tomas", "Saltmarsh", "Mira's memories"]) {
    await expect(problems.getByText(`harbour.voxpkg (${label})`, { exact: true })).toBeVisible();
  }
  await expect(cardList(page).locator(".card-name")).toHaveCount(4);
  expect(errors).toEqual([]);
});
