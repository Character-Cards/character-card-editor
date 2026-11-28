import { describe, expect, test } from "vitest";
import { unzipSync } from "fflate";
import { authoredProvenance, provenanceOf, writeCard, writeV4 } from "../src/write/write.ts";
import { CORE_VERSION } from "../src/version.ts";
import { liftJson } from "../src/lift/lift.ts";
import { readChunks, readText } from "../src/container/png.ts";
import { WriteError } from "../src/errors.ts";
import { clone, type JsonObject } from "../src/json.ts";
import { makePng } from "./helpers/png.ts";

const card = (assets: JsonObject[] = []) => liftJson({ spec: "chara_card_v3", data: { name: "W", assets } }).doc;
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe("json", () => {
  test("format and inlined assets", () => {
    const doc = card([{ type: "emotion", uri: "embeded://assets/emotion/images/a.png", name: "a", ext: "png" }, { type: "emotion", uri: "embeded://gone.png", name: "b", ext: "png" }]);
    const w = writeV4(doc, { assets: new Map(Object.entries({ "embeded://assets/emotion/images/a.png": new Uint8Array([1, 2]) })) }, "json");
    const text = dec(w.bytes);
    expect(text.endsWith("}\n")).toBe(true);
    const out = JSON.parse(text) as JsonObject;
    const assets = (out.data as JsonObject).assets as JsonObject[];
    expect(assets[0]!.uri).toBe("data:image/png;base64,AQI=");
    expect(assets[1]!.uri).toBe("embeded://gone.png");
    expect(w.changes.map((c) => c.kind)).toEqual(["info", "loss"]);
  });
  test("provenance without mutating", () => {
    const doc = card();
    const before = clone(doc);
    const w = writeV4(doc, { assets: new Map() }, "json", { provenance: { sha256: "ab", fileName: "x.png", form: "v3", converter: "0.1.0" } });
    expect(((JSON.parse(dec(w.bytes)).data as JsonObject).extensions as JsonObject).ccedit).toEqual({ source: { sha256: "ab", fileName: "x.png", form: "v3", converter: "0.1.0" } });
    expect(doc).toEqual(before);
  });
  test("an authored document's provenance records its origin and no source file", () => {
    expect(authoredProvenance("new", "v4")).toEqual({ origin: "new", form: "v4", converter: CORE_VERSION });
    expect(authoredProvenance("extracted", "lorebook-v4")).toEqual({ origin: "extracted", form: "lorebook-v4", converter: CORE_VERSION });
    const w = writeV4(card(), { assets: new Map() }, "json", { provenance: authoredProvenance("new", "v4") });
    const source = (((JSON.parse(dec(w.bytes)).data as JsonObject).extensions as JsonObject).ccedit as JsonObject).source as JsonObject;
    expect(source).toEqual({ origin: "new", form: "v4", converter: CORE_VERSION });
    expect(Object.hasOwn(source, "fileName")).toBe(false);
    expect(Object.hasOwn(source, "sha256")).toBe(false);
  });
  test("an imported card's provenance is unchanged", () => {
    expect(provenanceOf({ sha256: "ab", fileName: "x.png", form: "v3" })).toEqual({ sha256: "ab", fileName: "x.png", form: "v3", converter: CORE_VERSION });
    // Phase 7 §2.4: an item of a multi-item file records its id.
    expect(provenanceOf({ sha256: "ab", fileName: "h.voxpkg", form: "voxta-character", item: "g-1" }))
      .toEqual({ sha256: "ab", fileName: "h.voxpkg", form: "voxta-character", item: "g-1", converter: CORE_VERSION });
  });
});

describe("png", () => {
  test("one ccv4 chunk, other chunks untouched", () => {
    const image = makePng();
    const w = writeV4(card(), { image, assets: new Map() }, "png");
    const chunks = readChunks(w.bytes);
    expect(chunks.map((c) => c.type)).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
    const t = readText(chunks[2]!)!;
    expect(t.keyword).toBe("ccv4");
    expect(JSON.parse(dec(Uint8Array.fromBase64(t.text))).spec).toBe("chara_card_v4");
    expect(chunks[1]!.data).toEqual(readChunks(image)[1]!.data);
  });
  test("main icon as image", () => {
    const icon = makePng();
    const doc = card([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
    const w = writeV4(doc, { assets: new Map(Object.entries({ "embeded://assets/icon/images/main.png": icon })) }, "png");
    const t = readText(readChunks(w.bytes).find((c) => c.type === "tEXt")!)!;
    const assets = (JSON.parse(dec(Uint8Array.fromBase64(t.text))).data as JsonObject).assets as JsonObject[];
    expect(assets[0]!.uri).toBe("ccdefault:");
  });
  test("no image", () => {
    expect(() => writeV4(card(), { assets: new Map() }, "png")).toThrow(WriteError);
  });
});

describe("charx", () => {
  test("card_v4.json, files, default icon", () => {
    const doc = card([{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }]);
    const w = writeV4(doc, { image: makePng(), assets: new Map(Object.entries({ "embeded://assets/other/images/x.png": new Uint8Array([7]) })) }, "charx");
    const files = unzipSync(w.bytes);
    expect(Object.keys(files).sort()).toEqual(["assets/icon/images/main.png", "assets/other/images/x.png", "card_v4.json"]);
    const out = JSON.parse(dec(files["card_v4.json"]!)) as JsonObject;
    expect(((out.data as JsonObject).assets as JsonObject[])[0]!.uri).toBe("embeded://assets/icon/images/main.png");
  });
  test("missing files and a default icon without a picture are losses", () => {
    const doc = card([{ type: "x", uri: "embeded://gone.png", name: "g", ext: "png" }, { type: "icon", uri: "ccdefault:", name: "main", ext: "png" }]);
    const w = writeV4(doc, { assets: new Map() }, "charx");
    expect(w.changes.map((c) => [c.kind, c.path])).toEqual([["loss", "/data/assets/0/uri"], ["loss", "/data/assets/1/uri"]]);
  });
  test("change paths index the raw assets array", () => {
    const doc = card([]);
    (doc.data as JsonObject).assets = [null, { type: "x", uri: "embeded://gone.png", name: "g", ext: "png" }];
    expect(writeV4(doc, { assets: new Map() }, "json").changes[0]!.path).toBe("/data/assets/1/uri");
  });
  test.each(["embeded:///etc/passwd", "embeded://../evil.png", "embeded://a/../../b.png", "embeded://a//b.png", "embeded://./a.png", "embeded://a\\b.png", "embeded://", "embeded://card.json", "embeded://CARD_V4.json"])(
    "refuses unsafe path %s",
    (uri) => {
      const doc = card([{ type: "x", uri, name: "x", ext: "png" }]);
      let error: unknown;
      try {
        writeV4(doc, { assets: new Map(Object.entries({ [uri]: new Uint8Array([1]) })) }, "charx");
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(WriteError);
      expect((error as WriteError).code).toBe("bad-path");
    },
  );
});

test("lorebooks are JSON only", () => {
  const { doc } = liftJson({ entries: [] });
  expect(() => writeV4(doc, { assets: new Map() }, "png")).toThrow(/JSON/);
  let error: unknown;
  try {
    writeV4(doc, { assets: new Map() }, "charx");
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(WriteError);
  expect((error as WriteError).code).toBe("bad-format");
});

describe("binaries the format can't carry are losses", () => {
  const lost = (w: ReturnType<typeof writeV4>) => w.changes.filter((c) => c.step === "write.binaries").map((c) => [c.kind, c.path]);
  // A CHARX's extra files (RisuAI module, x_meta), a legacy chunk nothing refers to, and the source picture.
  const binaries = () => ({
    image: makePng(),
    assets: new Map(Object.entries({
      "embeded://module.risum": new Uint8Array([1]),
      "embeded://x_meta/a.json": new Uint8Array([2]),
      "__asset:orphan.png": new Uint8Array([3]),
    })),
  });
  test("json carries no files and no picture", () => {
    expect(lost(writeV4(card(), binaries(), "json"))).toEqual([
      ["loss", "image"], ["loss", "embeded://module.risum"], ["loss", "embeded://x_meta/a.json"], ["loss", "__asset:orphan.png"],
    ]);
  });
  test("png carries the picture and referenced files only", () => {
    const doc = card([{ type: "emotion", uri: "embeded://module.risum", name: "m", ext: "bin" }]);
    expect(lost(writeV4(doc, binaries(), "png"))).toEqual([["loss", "embeded://x_meta/a.json"], ["loss", "__asset:orphan.png"]]);
  });
  test("png made from the main icon carries that icon", () => {
    const doc = card([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
    expect(lost(writeV4(doc, { assets: new Map(Object.entries({ "embeded://assets/icon/images/main.png": makePng(), "__asset:x": new Uint8Array([1]) })) }, "png"))).toEqual([["loss", "__asset:x"]]);
  });
  test("charx carries every embedded file and the picture as the default icon, not legacy chunks", () => {
    const doc = card([{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }]);
    expect(lost(writeV4(doc, binaries(), "charx"))).toEqual([["loss", "__asset:orphan.png"]]);
  });
  test("charx of a card with no assets list carries the picture as the main icon (spec §7.1's default)", () => {
    // SillyTavern writes most cards with no `assets`: read as [{icon, ccdefault:, main, png}], so the PNG's picture
    // is the main icon.
    const doc = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "2471" } }).doc;
    expect((doc.data as JsonObject).assets).toBeUndefined();
    const image = makePng();
    const w = writeV4(doc, { image, assets: new Map() }, "charx");
    expect(lost(w)).toEqual([]);
    const files = unzipSync(w.bytes);
    expect(files["assets/icon/images/main.png"]).toEqual(image);
    const out = JSON.parse(dec(files["card_v4.json"]!)) as JsonObject;
    expect((out.data as JsonObject).assets).toEqual([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
    expect(w.changes).toContainEqual(expect.objectContaining({ kind: "info", step: "write.image", path: "/data/assets",
      message: "The card has no assets list, which means its picture is the main icon; the list was written out so the CHARX carries it." }));
    // The source document is not changed.
    expect((doc.data as JsonObject).assets).toBeUndefined();
  });
  test("the V3.1 companion of such a CHARX names the icon too", () => {
    const doc = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "2471" } }).doc;
    const w = writeCard(doc, { image: makePng(), assets: new Map() }, "charx", { target: "v4+v31" });
    const v3 = JSON.parse(dec(unzipSync(w.bytes)["card.json"]!)) as JsonObject;
    expect((v3.data as JsonObject).assets).toEqual([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
  });
  test("a card with no assets list and no picture writes no icon", () => {
    const doc = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "2471" } }).doc;
    const w = writeV4(doc, { assets: new Map() }, "charx");
    expect(Object.keys(unzipSync(w.bytes))).toEqual(["card_v4.json"]);
    expect(w.changes).toEqual([]);
  });
  test("charx without a default icon has no place for the picture", () => {
    const doc = card([]);
    (doc.data as JsonObject).assets = [];
    expect(lost(writeV4(doc, binaries(), "charx"))).toEqual([["loss", "image"], ["loss", "__asset:orphan.png"]]);
  });
  test("nothing extra, nothing recorded", () => {
    expect(lost(writeV4(card(), { image: makePng(), assets: new Map() }, "png"))).toEqual([]);
  });
});
