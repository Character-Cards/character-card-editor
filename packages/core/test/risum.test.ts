import { describe, expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { zipSync } from "fflate";
import { isRisum, moduleMember, readRisum, RISUM_DAMAGED } from "../src/container/risum.ts";
import { rpackEncode } from "../src/container/rpack.ts";
import { unpack } from "../src/container/unpack.ts";
import { liftFile } from "../src/lift/file.ts";
import { ReadError } from "../src/errors.ts";
import type { JsonObject } from "../src/json.ts";
import { writeRisum } from "./helpers/risum.ts";
import { BELL, buildFixtures, CHARX_MODULE, LAMP, MODULE } from "./helpers/risu-fixtures.ts";

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../../fixtures/apps/risu/${name}`, import.meta.url)));
const u32le = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const concat = (...parts: (Uint8Array | number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]));
/** A .risum whose JSON part is `text`, RPack-encoded, followed by `rest` (raw bytes: marks, lengths, files). */
const risumOf = (text: string, rest: number[] = [0]): Uint8Array => {
  const packed = rpackEncode(new TextEncoder().encode(text));
  return concat([111, 0], u32le(packed.length), packed, rest);
};
const damaged = (bytes: Uint8Array) => {
  let error: unknown;
  try {
    readRisum(bytes);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ReadError);
  expect(error).toMatchObject({ code: "damaged", message: RISUM_DAMAGED });
};
const dataUri = (type: string, bytes: Uint8Array) => `data:${type};base64,${bytes.toBase64()}`;

describe("isRisum", () => {
  test("the first bytes 111, 0", () => {
    expect(isRisum(Uint8Array.from([111, 0, 5]))).toBe(true);
    expect(isRisum(Uint8Array.from([111, 1]))).toBe(false);
    expect(isRisum(new TextEncoder().encode('{"type":"risuModule"}'))).toBe(false);
    expect(isRisum(new Uint8Array())).toBe(false);
  });
});

describe("readRisum", () => {
  test("the fixture: the module, each listed asset's file inlined as a data URI", () => {
    const json = readRisum(fixture("tidewatch.risum"));
    expect(json.type).toBe("risuModule");
    expect(json.module).toEqual({
      ...MODULE,
      assets: [["lamp.png", dataUri("image/png", LAMP), "png"], ["bell.mp3", dataUri("audio/mpeg", BELL), "mp3"]],
    });
  });
  test("read as JSON, never by key order: type before module reads the same", () => {
    const text = JSON.stringify({ type: "risuModule", module: { name: "M", assets: [["a.png", "", "png"]] } });
    const packedFile = rpackEncode(LAMP);
    const bytes = risumOf(text, [1, ...u32le(packedFile.length), ...packedFile, 0]);
    expect(readRisum(bytes)).toEqual({ type: "risuModule", module: { name: "M", assets: [["a.png", dataUri("image/png", LAMP), "png"]] } });
  });
  test("fewer files than listed assets: the rest keep their rows; an unknown extension is octet-stream", () => {
    const bytes = writeRisum({ name: "M", assets: [["a.bin", "", "zzz"], ["b.png", "", "png"]] }, [Uint8Array.from([1, 2, 3])]);
    expect((readRisum(bytes).module as JsonObject).assets).toEqual([["a.bin", "data:application/octet-stream;base64,AQID", "zzz"], ["b.png", "", "png"]]);
  });
  test("no assets list and no files: the module as it came", () => {
    expect(readRisum(writeRisum({ name: "M" }))).toEqual({ module: { name: "M" }, type: "risuModule" });
  });
  test("a __proto__ key is kept as an own key", () => {
    const json = readRisum(risumOf('{"type":"risuModule","module":{"__proto__":{"x":1},"name":"M"}}'));
    expect(Object.hasOwn(json.module as JsonObject, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(json.module)).toBe(Object.prototype);
  });

  describe("every damaged file is ReadError(damaged)", () => {
    const good = writeRisum({ name: "M", assets: [["a.png", "", "png"]] }, [LAMP]);
    test("too short for its header", () => damaged(Uint8Array.from([111, 0, 1, 0])));
    test("a version other than 0", () => damaged(concat([111, 1], good.subarray(2))));
    test("a length past the end of the file", () => damaged(concat([111, 0], u32le(good.length), good.subarray(6))));
    test("JSON part not UTF-8", () => damaged(concat([111, 0], u32le(2), rpackEncode(Uint8Array.from([0xc3, 0x28])), [0])));
    test("JSON part not JSON", () => damaged(risumOf("{not json")));
    test("JSON not a risuModule", () => damaged(risumOf('{"type":"risu","module":{}}')));
    test("module not an object", () => damaged(risumOf('{"type":"risuModule","module":[1]}')));
    test("no end mark", () => damaged(good.subarray(0, good.length - 1)));
    test("a mark other than 0 or 1", () => damaged(risumOf('{"type":"risuModule","module":{}}', [2, 0])));
    test("a cut asset length", () => damaged(risumOf('{"type":"risuModule","module":{"assets":[["a","","png"]]}}', [1, 5, 0])));
    test("an asset longer than the rest of the file", () => damaged(risumOf('{"type":"risuModule","module":{"assets":[["a","","png"]]}}', [1, ...u32le(10), 1, 2, 0])));
    test("more files than listed assets", () => damaged(risumOf('{"type":"risuModule","module":{"assets":[]}}', [1, ...u32le(1), 7, 0])));
    test("a file whose listed asset is not a row", () => damaged(risumOf('{"type":"risuModule","module":{"assets":["a.png"]}}', [1, ...u32le(1), 7, 0])));
    test("bytes after the end mark", () => damaged(concat(good, [0])));
    test("not a zip, though it starts PK", () => damaged(Uint8Array.from([0x50, 0x4b, 3, 4, 9, 9, 9])));
    test("a zip without module.risum", () => damaged(zipSync({ "other.txt": Uint8Array.from([1]) })));
    test("a card CHARX (card.json) holding a module.risum", () => damaged(zipSync({ "card.json": new TextEncoder().encode("{}"), "module.risum": good })));
    test("a module CHARX whose module.risum is damaged", () => damaged(zipSync({ "module.risum": good.subarray(0, 10) })));
  });

  test("a module CHARX: its module.risum, found at any depth and in any case", () => {
    const inner = writeRisum(CHARX_MODULE);
    expect(readRisum(fixture("tidewatch.module.charx"))).toEqual({ module: CHARX_MODULE, type: "risuModule" });
    expect(readRisum(zipSync({ "x/y/Module.RISUM": inner, "x/readme.txt": Uint8Array.from([1]) }))).toEqual({ module: CHARX_MODULE, type: "risuModule" });
    expect(moduleMember(Object.keys({ "a/module.risum.bak": inner, "b/module.risum": inner }))).toBe("b/module.risum");
    expect(moduleMember(Object.keys({ "module.risumx": inner }))).toBeUndefined();
  });
  test("a module CHARX past the CHARX expansion limit is too-large", () => {
    const zip = zipSync({ "module.risum": writeRisum(CHARX_MODULE) });
    expect(() => readRisum(zip, { maxExpanded: 10 })).toThrow(expect.objectContaining({ code: "too-large" }));
  });
});

describe("review fixes", () => {
  test("an asset ext naming an Object.prototype key is octet-stream", () => {
    for (const ext of ["constructor", "__proto__", "toString"]) {
      const row = (readRisum(writeRisum({ name: "M", assets: [["a", "", ext]] }, [Uint8Array.from([1])])).module as JsonObject).assets as string[][];
      expect(row[0]![1]).toBe("data:application/octet-stream;base64,AQ==");
    }
  });
  test("a zip inside a module CHARX's module.risum is damaged, not unzipped again", () => {
    const inner = zipSync({ "module.risum": writeRisum(CHARX_MODULE) });
    expect(() => unpack(zipSync({ "module.risum": inner }))).toThrow(expect.objectContaining({ code: "damaged", message: RISUM_DAMAGED }));
  });
  test("unpack's maxExpanded limits a module CHARX", () => {
    const zip = zipSync({ "module.risum": writeRisum(CHARX_MODULE) });
    expect(() => unpack(zip, { maxExpanded: 10 })).toThrow(expect.objectContaining({ code: "too-large" }));
  });
});

describe("the committed fixtures", () => {
  test("are what the generator builds (node packages/core/test/helpers/risu-fixtures.ts)", () => {
    for (const [name, bytes] of Object.entries(buildFixtures())) expect(fixture(name), name).toEqual(bytes);
  });
});

describe("unpack", () => {
  test("a .risum: container risum, its module the chosen payload", () => {
    const u = unpack(fixture("tidewatch.risum"));
    expect(u.container).toBe("risum");
    expect(u.payloads).toEqual([u.chosen]);
    expect(u.chosen.location).toEqual({ kind: "risum" });
    expect((u.chosen.json as JsonObject).type).toBe("risuModule");
    expect(u.binaries).toEqual({ assets: new Map() });
    expect(u.notes).toEqual([]);
  });
  test("a damaged .risum, or one of another version, is ReadError(damaged)", () => {
    const good = fixture("tidewatch.risum");
    expect(() => unpack(good.subarray(0, 40))).toThrow(expect.objectContaining({ code: "damaged", message: RISUM_DAMAGED }));
    expect(() => unpack(concat([111, 1], good.subarray(2)))).toThrow(expect.objectContaining({ code: "damaged" }));
  });
  test("a JSON module is a JSON file, as before", () => {
    const u = unpack(fixture("harbour-rules.json"));
    expect(u.container).toBe("json");
    expect(u.chosen.location).toEqual({ kind: "json-file" });
  });
  test("a module CHARX: container charx, the module.risum the payload; other files are a recorded loss", () => {
    const u = unpack(fixture("tidewatch.module.charx"));
    expect(u).toMatchObject({ container: "charx", chosen: { location: { kind: "risum", path: "module.risum" } }, binaries: { assets: new Map() }, notes: [] });
    expect(u.chosen.json).toEqual({ module: CHARX_MODULE, type: "risuModule" });
    const more = unpack(zipSync({ "m/module.risum": writeRisum(CHARX_MODULE), "m/icon.png": LAMP, "m/": new Uint8Array() }));
    expect(more.chosen.location).toEqual({ kind: "risum", path: "m/module.risum" });
    expect(more.notes).toEqual([{ kind: "loss", message: "The module CHARX also holds m/icon.png; a lorebook has no place for files, so it was left out." }]);
  });
  test("a card CHARX holding a module.risum is a card as before, keeping the file, with a note", () => {
    const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Mira" } };
    const risum = writeRisum(CHARX_MODULE);
    const u = unpack(zipSync({ "card.json": new TextEncoder().encode(JSON.stringify(card)), "module.risum": risum }));
    expect(u.container).toBe("charx");
    expect(u.chosen).toMatchObject({ location: { kind: "charx-file", path: "card.json" }, json: card });
    expect(u.binaries.assets).toEqual(new Map([["embeded://module.risum", risum]]));
    expect(u.notes).toEqual([{ kind: "info", message: "This card carries a RisuAI module; import the .risum on its own to edit its lorebook." }]);
    const lifted = liftFile(zipSync({ "card.json": new TextEncoder().encode(JSON.stringify(card)), "module.risum": risum }), "mira.charx");
    expect(lifted.kind).toBe("card");
    expect(lifted.report.changes.filter((c) => c.step === "container")).toEqual([expect.objectContaining({ kind: "info", path: "", message: "This card carries a RisuAI module; import the .risum on its own to edit its lorebook." })]);
  });
  test("a CHARX with neither a card nor a module.risum is refused as before", () => {
    expect(() => unpack(zipSync({ "x.txt": Uint8Array.from([1]) }))).toThrow(expect.objectContaining({ code: "no-card" }));
  });
});

describe("liftFile names the payload", () => {
  test("risum, or risum:<member> inside a module CHARX", () => {
    expect(liftFile(fixture("tidewatch.risum"), "tidewatch.risum").source).toMatchObject({ container: "risum", payloads: [{ location: "risum", chosen: true, readable: true }] });
    expect(liftFile(fixture("tidewatch.module.charx"), "tidewatch.module.charx").source).toMatchObject({ container: "charx", payloads: [{ location: "risum:module.risum", chosen: true, readable: true }] });
  });
});

// Real RisuAI exports from the clean-room derivation (chatbot docs/reports/2026-10-29-rpack-cleanroom/exports/), only
// read, in place: the owner released the RPack table alone into ccedit, so the exports are not copied. A machine-local
// check: skipped on any machine without that checkout.
const EXPORTS = "/home/ramccor/repos/chatbot/docs/reports/2026-10-29-rpack-cleanroom/exports/";
describe.skipIf(!existsSync(EXPORTS))("real RisuAI exports (machine-local: read in place from chatbot, whose exports aren't released into ccedit; skipped where absent)", () => {
  const assets = (name: string) => ((readRisum(new Uint8Array(readFileSync(EXPORTS + name))).module as JsonObject).assets as string[][]);
  const head = (uri: string, n: number) => [...Uint8Array.fromBase64(uri.slice(uri.indexOf(",") + 1)).subarray(0, n)];
  test("export1.risum: one asset, a WebP file", () => {
    const rows = assets("export1.risum");
    expect(rows.map((r) => [r[0], r[2]])).toEqual([["probe1_ascending.png", "png"]]);
    expect(String.fromCharCode(...head(rows[0]![1]!, 4))).toBe("RIFF");
  });
  test("export3.risum: two assets, a stylesheet and an MP3", () => {
    const rows = assets("export3.risum");
    expect(rows.map((r) => [r[0], r[2]])).toEqual([["probe9_css_desc.css", "css"], ["probe10_mp3_prng.mp3", "mp3"]]);
    expect(String.fromCharCode(...head(rows[0]![1]!, 2))).toBe("/*");
    expect(String.fromCharCode(...head(rows[1]![1]!, 3))).toBe("ID3");
  });
});
