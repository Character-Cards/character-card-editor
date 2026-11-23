// `pnpm icons`: renders apps/web/public/icons/icon.svg to the PNG icons the manifest lists (phase 4 §4.1), with
// Playwright's Chromium (already a dev dependency; runs offline). The PNGs are committed; re-run after changing the SVG.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const dir = fileURLToPath(new URL("../apps/web/public/icons/", import.meta.url));
const svg = `data:image/svg+xml;base64,${(await readFile(`${dir}icon.svg`)).toString("base64")}`;
/** The maskable icon's background (the SVG's own) and how much of it the icon fills: within the 80% safe zone. */
const BACKGROUND = "#2b4c7e";
const MASKABLE_SCALE = 0.7;

const ICONS = [
  { file: "icon-192.png", size: 192, maskable: false },
  { file: "icon-512.png", size: 512, maskable: false },
  { file: "icon-512-maskable.png", size: 512, maskable: true },
];

const browser = await chromium.launch();
try {
  for (const { file, size, maskable } of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const inner = maskable ? Math.round(size * MASKABLE_SCALE) : size;
    await page.setContent(
      `<html><body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${maskable ? BACKGROUND : "transparent"}">` +
        `<img src="${svg}" width="${inner}" height="${inner}"></body></html>`,
    );
    await page.locator("img").evaluate((img) => img.decode());
    await writeFile(`${dir}${file}`, await page.screenshot({ omitBackground: !maskable, clip: { x: 0, y: 0, width: size, height: size } }));
    await page.close();
    console.log(`wrote apps/web/public/icons/${file} (${size}×${size}${maskable ? ", maskable" : ""})`);
  }
} finally {
  await browser.close();
}
