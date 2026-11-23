// @vitest-environment node
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const pub = fileURLToPath(new URL("../public/", import.meta.url));

interface Manifest {
  name: string; short_name: string; display: string; start_url: string; scope: string;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
}

/** Width and height from a PNG's IHDR chunk. */
function pngSize(bytes: Uint8Array): { width: number; height: number } {
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

test("the manifest names the app, runs standalone and stays relative to its folder", () => {
  const m = JSON.parse(readFileSync(`${pub}manifest.webmanifest`, "utf8")) as Manifest;
  expect(m).toMatchObject({ name: "ccedit — Character Card Editor", short_name: "ccedit", display: "standalone", start_url: "./", scope: "./" });
  for (const icon of m.icons) expect(icon.src).not.toMatch(/^(\/|[a-z]+:)/);
});

test("192 and 512 px icons plus a 512 px maskable one, each the size it claims", () => {
  const m = JSON.parse(readFileSync(`${pub}manifest.webmanifest`, "utf8")) as Manifest;
  expect(m.icons.map((i) => `${i.sizes} ${i.purpose ?? "any"}`)).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
  for (const icon of m.icons) {
    const [w, h] = icon.sizes.split("x").map(Number);
    expect(icon.type).toBe("image/png");
    expect(pngSize(readFileSync(`${pub}${icon.src}`))).toEqual({ width: w, height: h });
  }
  expect(readFileSync(`${pub}icons/icon.svg`, "utf8")).toMatch(/^<svg [^>]*viewBox="0 0 512 512"/);
});
