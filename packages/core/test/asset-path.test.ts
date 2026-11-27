import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assetPathKey, unsafeAssetPath, unsafeEmbeddedUri } from "../src/asset-path.ts";
import { liftJson } from "../src/lift/lift.ts";
import { writeV4 } from "../src/write/write.ts";
import { WriteError } from "../src/errors.ts";
import { runInNewContext } from "node:vm";
import { isBytes } from "../src/asset-path.ts";

const CASES = JSON.parse(readFileSync(fileURLToPath(new URL("../../../fixtures/spec/write/charx-paths.json", import.meta.url)), "utf8")) as { path: string; refused: boolean }[];

describe("unsafeAssetPath", () => {
  // [§ phase 18 T3] 8.3 short names of card.json and card_v3.json: the reference refuses them, ccedit does not yet.
  const SHORT_NAMES = new Set(["CARD~1.JSO", "CARD_V~1.JSO", "card_v~12.jso", "card~1"]);
  for (const c of CASES) (SHORT_NAMES.has(c.path) ? test.fails : test)(JSON.stringify(c.path), () => expect(unsafeAssetPath(c.path) !== null).toBe(c.refused));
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
import { folderClashes } from "../src/asset-path.ts";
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
  const LISTS = [["a", "a/b.png"], ["a/b.png", "a"], ["card.json", "card.json/x.png"], ["a/b", "a/c", "a/b/c"], ["É/x", "é/y", "é"], ["a", "a"], ["ς", "σ/x"],
    ["a/b/c", "a/b", "a/d"], ["x/a", "x", "x/b", "x/a/c"], ["a\u0000b", "a/b", "a"], ["card_v4.json", "CARD_V4.JSON/x", "z"], ["a/b", "a/b", "a/b/c", "a"], [], ["é/x", "é", "E\u0301/y"]];
  test.each(LISTS)("folderClashes %j is the reference's", (...list) => {
    expect(folderClashes(list)).toEqual(ref.folderClashes(list));
  });
  test("folderClashes on random path lists is the reference's", () => {
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n);
    const seg = ["a", "A", "b", "é", "É", "x", "\u0000"];
    for (let t = 0; t < 300; t++) {
      const list = Array.from({ length: 1 + rnd(8) }, () => Array.from({ length: 1 + rnd(3) }, () => seg[rnd(seg.length)]).join("/"));
      expect(folderClashes(list), JSON.stringify(list)).toEqual(ref.folderClashes(list));
    }
  });
  test("folderClashes is not quadratic", () => {
    const list = Array.from({ length: 50_000 }, (_, i) => `d${i % 100}/s${i}/f.png`);
    const t = performance.now();
    expect(folderClashes(list).some(Boolean)).toBe(false);
    expect(performance.now() - t).toBeLessThan(3000);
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
});

function catchError(f: () => unknown): unknown {
  try {
    f();
  } catch (e) {
    return e;
  }
  return undefined;
}

describe("the first problem is the reference's (checkedAssets)", () => {
  const bytes = new Uint8Array([1]);
  const firstOf = (uris: string[]) => {
    const doc = card(uris);
    const e = catchError(() => writeV4(doc, { assets: Object.fromEntries(uris.map((u) => [u, bytes])) }, "charx")) as WriteError;
    const r = catchError(() => ref.checkedAssets(uris.map((u) => ({ path: u.slice("embeded://".length), bytes })), ["card_v4.json", "card.json"])) as Error;
    return { e, r };
  };
  test("a folder clash first and an unsafe path later: the unsafe path is reported", () => {
    const { e, r } = firstOf(["embeded://a", "embeded://a/b.png", "embeded://x\\y.png"]);
    expect(r.message).toContain("unsafe asset path");
    expect(e.message).toContain("x\\\\y.png");
    expect(e.message).toContain("backslash");
  });
  test("a folder clash first and a case collision later: the collision is reported", () => {
    const { e, r } = firstOf(["embeded://a", "embeded://a/b.png", "embeded://c.png", "embeded://C.png"]);
    expect(r.message).toContain("differ only in case");
    expect(e.message).toContain("same file up to case");
  });
  test("a folder clash alone names the later path", () => {
    const { e, r } = firstOf(["embeded://a", "embeded://a/b.png"]);
    expect(r.message).toContain("used as a file and as a folder");
    expect(e.message).toContain("a/b.png");
    expect(e.message).toContain("file and as a folder");
  });
  test("an asset's bytes are read once: a getter that returns bytes then undefined is written with no missing-file loss", () => {
    const uri = "embeded://a.png";
    const bytes = new Uint8Array([1]);
    let n = 0;
    const assets = { get [uri]() { return n++ === 0 ? bytes : undefined; } } as unknown as Record<string, Uint8Array>;
    const written = writeV4(card([uri]), { assets }, "charx");
    expect(unpack(written.bytes).binaries.assets[uri]).toEqual(bytes);
    expect(written.changes.filter((c) => c.kind === "loss")).toEqual([]);
  });
  test("the same getter, written as JSON with two assets at one URI, loses neither file", () => {
    const uri = "embeded://a.png";
    const bytes = new Uint8Array([1]);
    let n = 0;
    const assets = { get [uri]() { return n++ === 0 ? bytes : undefined; } } as unknown as Record<string, Uint8Array>;
    const written = writeV4(card([uri, uri]), { assets }, "json");
    expect(written.changes.filter((c) => c.kind === "loss")).toEqual([]);
  });
  test("an asset whose bytes are not a Uint8Array is refused: an asset is {path, bytes}", () => {
    const uri = "embeded://a.png";
    for (const bad of [undefined, "abc", [1, 2], null, { length: 1 }]) {
      const assets = { [uri]: bad } as unknown as Record<string, Uint8Array>;
      const thrown = catchError(() => writeV4(card([uri]), { assets }, "charx"));
      expect(thrown).toBeInstanceOf(WriteError);
      expect((thrown as Error).message).toContain("an asset is {path, bytes}");
      expect((thrown as Error).message).toContain(`${uri}: its bytes are not a Uint8Array`);
    }
  });
  test("a spoofed DataView, a plain DataView and a Float32Array are refused by every writer", () => {
    const uri = "embeded://a.png";
    const spoof = new DataView(new ArrayBuffer(1));
    Object.defineProperty(spoof, Symbol.toStringTag, { value: "Uint8Array" });
    for (const bad of [spoof, new DataView(new ArrayBuffer(1)), new Float32Array(1)]) {
      const assets = { [uri]: bad } as unknown as Record<string, Uint8Array>;
      for (const format of ["json", "charx"] as const) {
        expect(catchError(() => writeV4(card([uri]), { assets }, format))).toBeInstanceOf(WriteError);
      }
      expect(catchError(() => unpackCard(card([uri]), "card", { assets }, { container: "json" }))).toBeInstanceOf(FolderError);
    }
  });
  test("a Node Buffer and a cross-realm Uint8Array are bytes", () => {
    expect(isBytes(Buffer.from([1]))).toBe(true);
    expect(isBytes(runInNewContext("new Uint8Array([1])"))).toBe(true);
    expect(isBytes(new Uint8Array(1))).toBe(true);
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
    const thrown = catchError(() => unpackCard(doc, "card", binaries, { container: "json" }));
    expect(thrown).toBeInstanceOf(FolderError);
    const named = (thrown as FolderError).problems.map((p) => `${p.path} ${p.message}`).join("\n");
    expect(named).toContain(uris[uris.length - 1]!);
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
