import type { Download, Locator, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { expect } from "./fixtures.ts";

/** Uncaught page errors and CSP violations; both must stay empty. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && /Content[- ]Security[- ]Policy/i.test(m.text())) errors.push(`csp: ${m.text()}`);
  });
  return errors;
}

export const cardList = (page: Page): Locator => page.getByRole("region", { name: "Cards" });
export const actions = (page: Page): Locator => page.getByRole("group", { name: "Workspace actions" });
export const json = (value: unknown): Buffer => Buffer.from(JSON.stringify(value));

export async function bytesOf(download: Download): Promise<{ name: string; bytes: Uint8Array }> {
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(await download.path())) };
}

/** Import files with the Import button and wait until each name shows in the card list. */
export async function importFiles(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[], names: string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await (await chooser).setFiles(files);
  for (const name of names) await expect(cardList(page).getByText(name, { exact: true })).toBeVisible();
}

/** Show `card` in the editor on its `tab` tab. */
export async function openCard(page: Page, card: string, tab: string): Promise<void> {
  await cardList(page).getByText(card, { exact: true }).click();
  await page.getByRole("tab", { name: tab, exact: true }).click();
}
