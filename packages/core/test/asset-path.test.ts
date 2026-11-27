import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assetPathKey, unsafeAssetPath, unsafeEmbeddedUri } from "../src/asset-path.ts";
import { liftJson } from "../src/lift/lift.ts";
import { writeV4 } from "../src/write/write.ts";
import { WriteError } from "../src/errors.ts";
import { KNOWN_UNREFUSED_PATHS } from "./helpers/charx-paths-known.ts";

const CASES = JSON.parse(readFileSync(fileURLToPath(new URL("../../../fixtures/spec/write/charx-paths.json", import.meta.url)), "utf8")) as { path: string; refused: boolean }[];

describe("unsafeAssetPath", () => {
  for (const c of CASES) (KNOWN_UNREFUSED_PATHS.has(c.path) ? test.fails : test)(JSON.stringify(c.path), () => expect(unsafeAssetPath(c.path) !== null).toBe(c.refused));
});

describe("unsafeEmbeddedUri", () => {
  test.each(["embeded:/x.png", "embeded:x.png", "EMBEDED:x", "Embeded://a%2e%2e/x", "embeded://../x", "embeded://"])("%s is refused", (u) =>
    expect(unsafeEmbeddedUri(u)).not.toBeNull());
  test.each(["embeded://a/b.png", "EMBEDED://a.png", "ccdefault:", "https://x/y", 5, undefined])("%s is accepted", (u) =>
    expect(unsafeEmbeddedUri(u)).toBeNull());
});

test("assetPathKey folds NFC and A-Z", () => {
  expect(assetPathKey("A.PNG")).toBe("a.png");
  expect(assetPathKey("e\u0301.png")).toBe(assetPathKey("\u00e9.png"));
});

function card(uris: string[]) {
  return liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N", assets: uris.map((uri, i) => ({ type: "x", uri, name: `a${i}`, ext: "png" })) } }).doc;
}

describe("every writer refuses an unsafe asset", () => {
  for (const format of ["json", "png", "charx"] as const) {
    test(`${format}: an unsafe path`, () => {
      expect(() => writeV4(card(["embeded://../x.png"]), { assets: {} }, format)).toThrow(WriteError);
    });
    test(`${format}: embeded: with a %`, () => {
      expect(() => writeV4(card(["embeded://a%2fb.png"]), { assets: {} }, format)).toThrow(/a%2fb/);
    });
    test(`${format}: embeded in capitals, no //`, () => {
      expect(() => writeV4(card(["EMBEDED:/x.png"]), { assets: {} }, format)).toThrow(WriteError);
    });
  }
  test("charx: paths equal after NFC and A-Z folding", () => {
    const a = "embeded://a.png", b = "embeded://A.png";
    expect(() => writeV4(card([a, b]), { assets: { [a]: new Uint8Array([1]), [b]: new Uint8Array([2]) } }, "charx")).toThrow(WriteError);
    const c = "embeded://é.png", d = "embeded://é.png";
    expect(() => writeV4(card([c, d]), { assets: { [c]: new Uint8Array([1]), [d]: new Uint8Array([2]) } }, "charx")).toThrow(WriteError);
  });
});
