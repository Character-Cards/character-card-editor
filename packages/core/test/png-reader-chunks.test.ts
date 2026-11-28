// Phase 18 Task 5 (parked from Task 1): reading a PNG card keeps no object or slice for a chunk that is no card or
// asset chunk, as the reference's readChunks with onlyCards; the picture without its card chunks is copied from the
// file's bytes, and every result is as before.
import { describe, expect, test } from "vitest";
import { readCardChunks, readChunks, readPng, readText, textChunk, writeChunks, type PngChunk } from "../src/container/png.ts";
import { unpack } from "../src/container/unpack.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "P" } };
const chunk = (type: string, data: number[] = []): PngChunk => ({ type, data: new Uint8Array(data) });
const kw = (k: string) => [...k].map((c) => c.charCodeAt(0));
/** The picture as unpack made it before: every chunk but the tEXt card and asset chunks, written again. */
const before = (png: Uint8Array): Uint8Array => writeChunks(readPng(png).chunks.filter((c) => {
  const k = readText(c)?.keyword;
  return !(k !== undefined && (["chara", "ccv3", "ccv4"].includes(k) || k.startsWith("chara-ext-asset_")));
}));

describe("readCardChunks keeps the card and asset chunks only", () => {
  test("1,000 other chunks and a card: one chunk kept, at its place in the file", () => {
    const others = Array.from({ length: 1000 }, () => chunk("prVt", [1, 2]));
    const png = makePng([...others, cardChunk("ccv3", card)]);
    const read = readCardChunks(png);
    expect(read.chunks.map((c) => c.type)).toEqual(["tEXt"]);
    expect(readText(read.chunks[0]!)?.keyword).toBe("ccv3");
    expect(png.subarray(read.chunks[0]!.start, read.chunks[0]!.end)).toEqual(writeChunks([cardChunk("ccv3", card)]).subarray(8));
    expect(read.apng).toBe(false);
  });
  test("the caps and damage refusals are readPng's", () => {
    const png = makePng([cardChunk("ccv3", card)]);
    const broken = png.slice();
    broken[40] = broken[40]! ^ 1; // inside IDAT
    expect(() => readCardChunks(broken)).toThrow(/bad checksum/);
    expect(() => readCardChunks(png.slice(0, png.length - 6))).toThrow(/cut short/);
  });
});

describe("unpack gives the same picture as before", () => {
  const cases: [string, Uint8Array][] = [];
  const mixed = makePng([
    textChunk("Comment", "hello"), chunk("zTXt", [...kw("ccv3"), 0, 0, 1]), cardChunk("chara", card), cardChunk("ccv3", card),
    textChunk("chara-ext-asset_:a.png", "AAEC"), textChunk("chara-ext-asset_b.png", "!!"), chunk("prVt", [9]), chunk("iTXt", [...kw("chara"), 0, 0, 0, 0, 0]),
  ]);
  cases.push(["mixed chunks", mixed]);
  cases.push(["an animated picture", makePng([cardChunk("ccv3", card)], { apng: true })]);
  const zeroed = makePng([cardChunk("ccv3", card)]);
  zeroed.fill(0, zeroed.length - 4);
  cases.push(["an IEND with a wrong checksum", zeroed]);
  const withData = writeChunks([...readChunks(makePng([cardChunk("ccv3", card)])).slice(0, -1), chunk("IEND", [1])]);
  cases.push(["an IEND with data, then bytes after it", new Uint8Array([...withData, 7, 7, 7])]);
  test.each(cases)("%s", (_name, png) => {
    const u = unpack(png);
    expect(u.binaries.image).toEqual(before(png));
    expect(u.container).toBe(readPng(png).chunks.some((c) => c.type === "acTL") ? "apng" : "png");
  });
});
