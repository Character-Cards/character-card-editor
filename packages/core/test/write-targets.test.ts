import { describe, expect, test } from "vitest";
import { unzipSync, zlibSync } from "fflate";
import {
  defaultTarget, liftFile, liftJson, readChunks, readText, unpack, v4AsV3, writeCard, writeV4, WriteError,
  type JsonObject, type Target,
} from "../src/index.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

const decoder = new TextDecoder();
const v4 = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: {
  name: "Kaylee", appearance: "tall", rating: "adult", content_warnings: ["violence"],
  assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }],
} }).doc;
const provenance = { sha256: "ab", fileName: "kaylee.png", form: "v4" as const, converter: "0.1.0" };
const image = makePng();
const keywords = (bytes: Uint8Array) => readChunks(bytes).flatMap((c) => readText(c)?.keyword ?? []);
const chunkJson = (bytes: Uint8Array, keyword: string): unknown => {
  const found = readChunks(bytes).map(readText).find((t) => t?.keyword === keyword);
  return JSON.parse(decoder.decode(Uint8Array.fromBase64(found!.text)));
};
const zipFiles = (bytes: Uint8Array) => unzipSync(bytes);

test("defaultTarget: PNG and CHARX carry the V3.1 companion, JSON is V4", () => {
  expect(defaultTarget("png")).toBe("v4+v31");
  expect(defaultTarget("charx")).toBe("v4+v31");
  expect(defaultTarget("json")).toBe("v4");
});

describe("png", () => {
  test("v4+v31: a ccv4 and a ccv3 chunk, never chara; the ccv3 card is v4AsV3 of the V4 card as written", () => {
    const written = writeCard(v4, { image, assets: new Map() }, "png", { target: "v4+v31", provenance });
    expect(keywords(written.bytes)).toEqual(["ccv4", "ccv3"]);
    expect(chunkJson(written.bytes, "ccv4")).toEqual(written.doc);
    const v3 = chunkJson(written.bytes, "ccv3") as JsonObject;
    expect(v3).toEqual(v4AsV3(written.doc, "card").doc);
    expect(((v3.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: provenance, v4: { "/data/appearance": "tall" } });
    expect(written.changes.filter((c) => c.step === "down.kept").map((c) => c.path)).toEqual(["/data/content_warnings", "/data/appearance"]);
  });

  test("v4+v31 reads back as the V4 card, with no loss", () => {
    const written = writeCard(v4, { image, assets: new Map() }, "png", { target: "v4+v31" });
    const again = liftFile(written.bytes, "k.png");
    expect(again.report.form).toBe("v4");
    expect(again.doc).toEqual(written.doc);
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  });

  test("v31: a ccv3 chunk only", () => {
    const written = writeCard(v4, { image, assets: new Map() }, "png", { target: "v31" });
    expect(keywords(written.bytes)).toEqual(["ccv3"]);
    expect(unpack(written.bytes).chosen.location).toEqual({ kind: "png-chunk", keyword: "ccv3" });
  });

  test("a source picture's old card chunks are replaced, chara included", () => {
    const old = makePng([{ type: "tEXt", data: new TextEncoder().encode("chara\0e30=") }]);
    expect(keywords(writeCard(v4, { image: old, assets: new Map() }, "png", { target: "v4+v31" }).bytes)).toEqual(["ccv4", "ccv3"]);
  });

  test("zTXt and iTXt card chunks of the source are stripped too (§4.2: a V4 writer adds no chara chunk)", () => {
    const enc = new TextEncoder();
    const compressed = (keyword: string) => ({ type: "zTXt", data: new Uint8Array([...enc.encode(keyword), 0, 0, ...zlibSync(enc.encode("e30="))]) });
    const international = (keyword: string) => ({ type: "iTXt", data: new Uint8Array([...enc.encode(keyword), 0, 0, 0, 0, 0, ...enc.encode("e30=")]) });
    const other = { type: "zTXt", data: new Uint8Array([...enc.encode("Comment"), 0, 0, ...zlibSync(enc.encode("kept"))]) };
    const source = makePng([cardChunk("ccv3", { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Z" } }),
      compressed("chara"), international("ccv3"), compressed("ccv4"), other]);
    const lifted = liftFile(source, "z.png");
    for (const target of ["v4", "v4+v31", "v31"] as const) {
      const written = writeCard(lifted.doc, lifted.binaries, "png", { target });
      const textTypes = readChunks(written.bytes).filter((c) => c.type === "zTXt" || c.type === "iTXt");
      expect(textTypes.map((c) => decoder.decode(c.data.subarray(0, c.data.indexOf(0)))), target).toEqual(["Comment"]);
    }
  });
});

describe("charx", () => {
  test("v4+v31: card_v4.json and card.json", () => {
    const written = writeCard(v4, { image, assets: new Map() }, "charx", { target: "v4+v31" });
    const files = zipFiles(written.bytes);
    expect(Object.keys(files).sort()).toEqual(["assets/icon/images/main.png", "card.json", "card_v4.json"]);
    expect(JSON.parse(decoder.decode(files["card_v4.json"]))).toEqual(written.doc);
    expect(JSON.parse(decoder.decode(files["card.json"]))).toEqual(v4AsV3(written.doc, "card").doc);
    expect(liftFile(written.bytes, "k.charx").doc).toEqual(written.doc);
  });

  test("v31: card.json only", () => {
    const files = zipFiles(writeCard(v4, { image, assets: new Map() }, "charx", { target: "v31" }).bytes);
    expect(Object.keys(files).sort()).toEqual(["assets/icon/images/main.png", "card.json"]);
  });
});

describe("json", () => {
  test("v31 is the V3 document; v4 is writeV4", () => {
    const written = writeCard(v4, { assets: new Map() }, "json", { target: "v31", v4Only: "drop" });
    const v3 = JSON.parse(decoder.decode(written.bytes)) as JsonObject;
    expect(v3).toEqual(v4AsV3(written.doc, "card", { v4Only: "drop" }).doc);
    expect(v3.spec).toBe("chara_card_v3");
    expect(written.changes.filter((c) => c.kind === "loss").map((c) => c.path)).toEqual(["/data/content_warnings", "/data/appearance"]);
    expect(writeCard(v4, { assets: new Map() }, "json", { target: "v4" }).bytes).toEqual(writeV4(v4, { assets: new Map() }, "json").bytes);
  });

  test("v4+v31 is refused, pointing to v4 and v31", () => {
    const attempt = () => writeCard(v4, { assets: new Map() }, "json", { target: "v4+v31" });
    expect(attempt).toThrow(WriteError);
    expect(attempt).toThrow(/v4 or v31/);
    try {
      attempt();
    } catch (e) {
      expect((e as WriteError).code).toBe("bad-format");
    }
  });
});

describe("lorebooks", () => {
  const book = liftJson({ spec: "lorebook_v4", spec_version: "4.0", data: { name: "B", localizations: { fr: { name: "L" } }, entries: [] } }).doc;

  test("v31 writes a V3 lorebook JSON; v4 a V4 one", () => {
    const v3 = JSON.parse(decoder.decode(writeCard(book, { assets: new Map() }, "json", { target: "v31" }).bytes)) as JsonObject;
    expect(v3.spec).toBe("lorebook_v3");
    expect(liftJson(v3).doc).toEqual(book);
    expect(JSON.parse(decoder.decode(writeCard(book, { assets: new Map() }, "json", { target: "v4" }).bytes)).spec).toBe("lorebook_v4");
  });

  test.each<[Target, "png" | "charx" | "json"]>([["v4+v31", "json"], ["v31", "png"], ["v4", "charx"]])("%s as %s is refused", (target, format) => {
    expect(() => writeCard(book, { image, assets: new Map() }, format, { target })).toThrow(WriteError);
  });
});

describe("extras option (phase 12)", () => {
  const withScript = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: {
    name: "Kaylee", scripts: [{ id: "s1", name: "Tidy", find: "/a/g", replace: "b", targets: ["ai_output"], mode: "display" }],
  } }).doc;
  const ext = (bytes: Uint8Array) => ((chunkJson(bytes, "ccv3") as JsonObject).data as JsonObject).extensions as JsonObject;
  test("extras on (the default) writes scripts into the V3.1 card; off drops them as the reference does", () => {
    expect(ext(writeCard(withScript, { assets: new Map(), image }, "png", { target: "v4+v31" }).bytes).regex_scripts).toBeDefined();
    const off = writeCard(withScript, { assets: new Map(), image }, "png", { target: "v4+v31", extras: false });
    expect(ext(off.bytes).regex_scripts).toBeUndefined();
    expect(off.changes.some((c) => c.path === "/data/scripts")).toBe(true);
  });
});
