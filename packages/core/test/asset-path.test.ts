import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assetPathKey, unsafeAssetPath, unsafeEmbeddedUri } from "../src/asset-path.ts";
import { liftJson } from "../src/lift/lift.ts";
import { writeV4 } from "../src/write/write.ts";
import { WriteError } from "../src/errors.ts";

const CASES = JSON.parse(readFileSync(fileURLToPath(new URL("../../../fixtures/spec/write/charx-paths.json", import.meta.url)), "utf8")) as { path: string; refused: boolean }[];

describe("unsafeAssetPath", () => {
  for (const c of CASES) test(JSON.stringify(c.path), () => expect(unsafeAssetPath(c.path) !== null).toBe(c.refused));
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

// Phase 16 Task 1: the reference's 6db1481 rule, compared with the vendored v3-export library on the same inputs.
import * as ref from "../../../vendor/character-card-specs/v3-export/dist/paths.js";
import { folderClash } from "../src/asset-path.ts";
import { unpackCard, FolderError } from "../src/folder/index.ts";
import { unpack } from "../src/container/unpack.ts";
import { storedZip } from "../src/container/zip-write.ts";

const PATHS = ["a.png", "A.PNG", "é.png", "É.png", "é.png", "ς.png", "σ.png", "Σ.png", "ß.png", "SS.png", "ǆ.png", "ǅ.png", "İ.png", "ſ.png", "K.png", "K.png",
  "a", "a/b.png", "A/B.png", "card.json/x.png", "card.json", "CARD_V4.JSON", "conin$", "CONOUT$.x", "a/ConIn$ .png", "a<b", "a;b", "x/y?", "｜.png", "ａ＜ｂ.png", "．．／x", "ok/fine.png", "", "a//b"];

describe("the same answers as the vendored paths code", () => {
  test.each(PATHS)("%j", (p) => {
    expect(unsafeAssetPath(p) !== null).toBe(ref.unsafeAssetPath(p));
    expect(assetPathKey(p)).toBe(ref.assetPathKey(p));
  });
  test.each(["embeded://a.png", " embeded://a.png ", " embeded://a:b ", "\tembeded:\n//../x", "embeded:/x", "EMBEDED://a%41", "\u0001embeded://CONIN$", "x embeded://a", "embeded: //a", 5, null])("uri %j", (u) => {
    expect(unsafeEmbeddedUri(u) !== null).toBe(ref.unsafeEmbeddedUri(u));
  });
  // [§ phase 17 T2] the reference replaced `folderClash()` (a checker per path) by `folderClashes(paths)` (sort-based); Task 2
  // moves ccedit to the new shape and rewrites this test against it.
  test.fails("folderClash, path by path [§ phase 17 T2]", () => {
    const lists = [["a", "a/b.png"], ["a/b.png", "a"], ["card.json", "card.json/x.png"], ["a/b", "a/c", "a/b/c"], ["É/x", "é/y", "é"], ["a", "a"], ["ς", "σ/x"], ["a/b/c", "a/b", "a/d"]];
    for (const list of lists) {
      const mine = folderClash(), theirs = (ref as unknown as { folderClash(): (p: string) => boolean }).folderClash();
      for (const p of list) expect(mine(p) !== null).toBe(theirs(p));
    }
  });
});

describe("the 6db1481 rule", () => {
  test("device names CONIN$ and CONOUT$, and the characters Windows can't name", () => {
    for (const p of ["CONIN$", "conout$.txt", "a/CONIN$.png", "a<b", "a>b", 'a"b', "a|b", "a?", "*"]) expect(unsafeAssetPath(p), p).not.toBeNull();
    expect(unsafeAssetPath("console.png")).toBeNull();
  });
  test("assetPathKey folds with the full Unicode mappings", () => {
    expect(assetPathKey("é.png")).toBe(assetPathKey("É.png"));
    expect(assetPathKey("ς")).toBe(assetPathKey("σ"));
  });
  test("a trimmed embeded: uri is held to the rule", () => {
    expect(unsafeEmbeddedUri(" embeded://a:b ")).not.toBeNull();
    expect(unsafeEmbeddedUri("\tembeded://../x")).not.toBeNull();
    expect(unsafeEmbeddedUri(" embeded://a.png ")).toBeNull();
  });
  test("folderClash names a path used as a file and as a folder, in either order", () => {
    const c = folderClash();
    expect(c("a")).toBeNull();
    expect(c("a/b.png")).not.toBeNull();
    const d = folderClash();
    expect(d("a/b.png")).toBeNull();
    expect(d("a")).not.toBeNull();
    const e = folderClash();
    expect(e("card.json")).toBeNull();
    expect(e("card.json/x.png")).not.toBeNull();
    expect(e("card.json")).toBeNull();
  });
  test("folderClash is linear", () => {
    const c = folderClash();
    const t = performance.now();
    for (let i = 0; i < 50_000; i++) expect(c(`d${i % 100}/s${i}/f.png`)).toBeNull();
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe("writers and readers apply the clash and the new key", () => {
  const bytes = new Uint8Array([1]);
  const withAssets = (uris: string[]) => {
    const c = card(uris);
    return { doc: c, binaries: { assets: Object.fromEntries(uris.map((u) => [u, bytes])) } };
  };
  test.each([["embeded://a", "embeded://a/b.png"], ["embeded://a/b.png", "embeded://a"], ["embeded://card.json/x.png"]])("CHARX write refuses %j", (...uris) => {
    const { doc, binaries } = withAssets(uris);
    expect(() => writeV4(doc, binaries, "charx")).toThrow(WriteError);
  });
  test("CHARX write refuses é/É and ς/σ as one file", () => {
    for (const pair of [["embeded://é.png", "embeded://É.png"], ["embeded://ς", "embeded://σ"]]) {
      const { doc, binaries } = withAssets(pair);
      expect(() => writeV4(doc, binaries, "charx")).toThrow(/same file/);
    }
  });
  test.each([["embeded://a", "embeded://a/b.png"], ["embeded://card.json/x.png"]])("folder write refuses %j, naming the path", (...uris) => {
    const { doc, binaries } = withAssets(uris);
    expect(() => unpackCard(doc, "card", binaries, { container: "json" })).toThrow(FolderError);
  });
  test("folder write refuses ς/σ", () => {
    const { doc, binaries } = withAssets(["embeded://ς", "embeded://σ"]);
    expect(() => unpackCard(doc, "card", binaries, { container: "json" })).toThrow(FolderError);
  });
  test("a CHARX with a clash is read, with a note", () => {
    const j = new TextEncoder().encode(JSON.stringify({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N" } }));
    const u = unpack(storedZip([["card.json", j], ["a", bytes], ["a/b.png", bytes], ["card.json/x.png", bytes]]));
    const notes = u.notes.map((n) => n.message);
    expect(notes.some((m) => m.includes('"a/b.png"'))).toBe(true);
    expect(notes.some((m) => m.includes('"card.json/x.png"'))).toBe(true);
    expect(Object.keys(u.binaries.assets)).toHaveLength(3);
  });
});
