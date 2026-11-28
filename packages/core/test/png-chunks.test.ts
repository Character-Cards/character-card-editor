// Phase 18 Task 1 (character-card-specs cbab27a, CHOICES "PNG chunks"): a reader keeps at most 1,000,000 card chunks
// and 100,000 asset chunks, counted apart and before anything is built for a chunk; a keyword longer than the longest
// string is no keyword; a writer removes card chunks in any letter case and refuses a picture of more than 1,000,000
// chunks or whose first chunk is not a 13-byte IHDR.
import { describe, expect, test } from "vitest";
import {
  chunkKind, MAX_ASSET_CHUNKS, MAX_CARD_CHUNKS, MAX_PICTURE_CHUNKS, readPng, readTextWithin, textChunk, textKeyword, writeChunks,
  type PngChunk,
} from "../src/container/png.ts";
import { ReadError, WriteError } from "../src/errors.ts";
import { liftFile } from "../src/index.ts";
import { liftJson } from "../src/lift/lift.ts";
import { writeCard } from "../src/write/write.ts";
import { makePng } from "./helpers/png.ts";
import { CardError, read, refReadChunks, writePngWithV3 } from "./helpers/reference.ts";

const CARD = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "P" } };
const cardText = new TextEncoder().encode(JSON.stringify(CARD)).toBase64();
const empty = (type: string, keyword: string): PngChunk => {
  const k = textChunk(keyword, "");
  return { type, data: k.data };
};
/** A PNG of the card, then `n` chunks made by `chunk`. */
const pngOf = (n: number, chunk: (i: number) => PngChunk, card = true): Uint8Array =>
  makePng([...(card ? [textChunk("ccv3", cardText)] : []), ...Array.from({ length: n }, (_, i) => chunk(i))]);

const refusal = (f: () => unknown): { name: string; message: string } | null => {
  try { f(); } catch (e) { return { name: e instanceof Error ? e.constructor.name : typeof e, message: e instanceof Error ? e.message : String(e) }; }
  return null;
};

describe("PNG reading: chunk limits", () => {
  // The vendored png.js (MAX_CARD_CHUNKS, MAX_ASSET_CHUNKS, MAX_CHUNKS). [§ phase 19 T1] its card cap fell to 100,000.
  test("the asset and picture limits are the reference's", () => {
    expect([MAX_ASSET_CHUNKS, MAX_PICTURE_CHUNKS]).toEqual([100_000, 1_000_000]);
  });
  test.fails("[§ phase 19 T1] the card chunk limit is the reference's", () => {
    expect(MAX_CARD_CHUNKS).toBe(100_000);
  });
  test("100,000 asset chunks are read; 100,001 are refused, as the reference refuses them", () => {
    const most = pngOf(100_000, (i) => textChunk(`chara-ext-asset_${i}`, ""));
    expect(Object.keys(liftFile(most, "a.png").binaries.assets)).toHaveLength(100_000);
    expect(read(most).assets).toHaveLength(100_000);
    const over = pngOf(100_001, (i) => textChunk(`chara-ext-asset_${i}`, ""));
    expect(refusal(() => liftFile(over, "a.png"))).toEqual({ name: "ReadError", message: "bad PNG: more than 100000 asset chunks" });
    expect((() => { try { liftFile(over, "a.png"); } catch (e) { return (e as ReadError).code; } })()).toBe("bad-png");
    expect(read(over).card).toBeNull();
    expect(refReadChunks(over, true)).toEqual({ ok: false, error: "bad PNG: more than 100000 asset chunks" });
  }, 60_000);
  test("an asset chunk in any text form counts; a keyword like it but not it does not", () => {
    const zTxt = pngOf(100_001, (i) => empty("zTXt", `chara-ext-asset_${i}`));
    expect(refusal(() => liftFile(zTxt, "a.png"))?.message).toBe("bad PNG: more than 100000 asset chunks");
    expect(refReadChunks(zTxt, true)).toEqual({ ok: false, error: "bad PNG: more than 100000 asset chunks" });
    const other = pngOf(100_001, (i) => textChunk(`chara-ext-asse_${i}`, ""));
    expect(refusal(() => liftFile(other, "a.png"))).toBeNull();
    expect(read(other).card).not.toBeNull();
  }, 60_000);
  test("card chunks are counted apart, with their own cap: 100,000 of them with 100,000 asset chunks are read", () => {
    // 100,000 asset chunks and 100,000 card chunks (zTXt, never read) and one tEXt card: within both caps.
    const both = makePng([
      textChunk("ccv3", cardText),
      ...Array.from({ length: 100_000 }, (_, i) => textChunk(`chara-ext-asset_${i}`, "")),
      ...Array.from({ length: 99_999 }, () => empty("zTXt", "chara")),
    ]);
    expect(refusal(() => liftFile(both, "a.png"))).toBeNull();
    expect(read(both).card).not.toBeNull();
  }, 60_000);
  // [§ phase 19 T1] the reference refuses 100,001 card chunks; ccedit's cap is still 1,000,000.
  test.fails("[§ phase 19 T1] 100,001 card chunks are refused, as the reference refuses them", () => {
    const over = makePng([
      textChunk("ccv3", cardText),
      ...Array.from({ length: 100_000 }, () => empty("zTXt", "chara")),
    ]);
    expect(refusal(() => liftFile(over, "a.png"))).toEqual({ name: "ReadError", message: "bad PNG: more than 100000 card chunks" });
    expect(refReadChunks(over, true)).toEqual({ ok: false, error: "bad PNG: more than 100000 card chunks" });
  }, 60_000);
  test.fails("[§ phase 19 T1] 1,000,001 card chunks are refused, as the reference refuses them", () => {
    const over = pngOf(MAX_CARD_CHUNKS, () => empty("zTXt", "ccv4"));
    expect(refusal(() => liftFile(over, "a.png"))).toEqual({ name: "ReadError", message: "bad PNG: more than 1000000 card chunks" });
    expect(refReadChunks(over, true)).toEqual({ ok: false, error: "bad PNG: more than 1000000 card chunks" });
    expect(read(over).card).toBeNull();
  }, 120_000);
  test("a chunk is counted from its bytes: card keywords exactly, asset keywords by their prefix", () => {
    const kind = (type: string, keyword: string, text = "x") => {
      const c = textChunk(keyword, text);
      const bytes = writeChunks([{ type, data: c.data }]);
      return chunkKind(bytes, 16, 16 + c.data.length);
    };
    expect(["chara", "ccv3", "ccv4"].map((k) => kind("tEXt", k))).toEqual(["card", "card", "card"]);
    expect(kind("iTXt", "ccv3")).toBe("card");
    expect(["Chara", "ccv5", "ccv", "charax", "CCV3"].map((k) => kind("tEXt", k))).toEqual([null, null, null, null, null]);
    expect(kind("tEXt", "chara-ext-asset_")).toBe("asset");
    expect(kind("tEXt", "chara-ext-asset_:a.png")).toBe("asset");
    expect(kind("IDAT", "ccv3")).toBeNull();
    // A keyword with no NUL is no keyword.
    const raw = writeChunks([{ type: "tEXt", data: new TextEncoder().encode("ccv3") }]);
    expect(chunkKind(raw, 16, 20)).toBeNull();
  });
});

describe("PNG reading: an over-long keyword is no keyword", () => {
  test("textKeyword and readTextWithin give no keyword past the limit", () => {
    const chunk = textChunk("chara-ext-asset_abcdef", "QQ==");
    expect(textKeyword(chunk)).toBe("chara-ext-asset_abcdef");
    expect(textKeyword(chunk, 22)).toBe("chara-ext-asset_abcdef");
    expect(textKeyword(chunk, 21)).toBeNull();
    expect(readTextWithin(chunk, 100, 21)).toBeNull();
    expect(readTextWithin(chunk, 100, 22)).toEqual({ keyword: "chara-ext-asset_abcdef", text: "QQ==" });
  });
  test("chunkKind does not count an asset keyword past the limit", () => {
    const c = textChunk("chara-ext-asset_abcdef", "QQ==");
    const bytes = writeChunks([c]);
    expect(chunkKind(bytes, 16, 16 + c.data.length, 22)).toBe("asset");
    expect(chunkKind(bytes, 16, 16 + c.data.length, 21)).toBeNull();
  });
});

describe("PNG writing", () => {
  const doc = liftJson(CARD).doc;
  const write = (image: Uint8Array) => writeCard(doc, { image, assets: {} }, "png", { target: "v4+v31" });
  const keywords = (png: Uint8Array) => readPng(png).chunks.map((c) => textKeyword(c)).filter((k) => k !== null);
  test("card chunks in any letter case are removed, as the reference removes them", () => {
    const picture = makePng([
      textChunk("CCV3", "x"), empty("zTXt", "Chara"), empty("iTXt", "cCv4"), textChunk("Chara-Ext-Asset_:a.png", "QQ=="),
      textChunk("Comment", "kept"),
    ]);
    const w = write(picture);
    expect(keywords(w.bytes)).toEqual(["Comment", "ccv4", "ccv3"]);
    const ref = writePngWithV3(liftJson(CARD).doc as never, picture);
    expect(keywords(ref)).toEqual(["Comment", "ccv4", "ccv3"]);
    // Nothing is lost silently: each removed chunk is reported.
    const removed = w.changes.filter((c) => c.step === "write.png").map((c) => c.before);
    expect(removed).toEqual(["CCV3", "Chara", "cCv4", "Chara-Ext-Asset_:a.png"]);
  });
  test("every asset chunk that reaches the picture and is removed on write is reported, for every target", () => {
    const lossesFor = (image: Uint8Array, keyword: string) => {
      for (const target of ["v4", "v4+v31", "v31"] as const) {
        const w = writeCard(doc, { image, assets: {} }, "png", { target });
        expect(keywords(w.bytes).includes(keyword), target).toBe(false);
        const lost = w.changes.filter((c) => c.step === "write.png" && c.kind === "loss" && c.before === keyword);
        expect(lost.map((c) => c.message), target).toEqual([
          `The tEXt asset chunk ${keyword} in the picture was removed: a PNG is written without its picture's asset chunks.`,
        ]);
      }
    };
    // An asset chunk longer than the text limit is not read as an asset; it stays in the picture (unpack's note).
    const big = makePng([textChunk("ccv3", cardText), textChunk("chara-ext-asset_:big.png", "QUFB".repeat(cardText.length))]);
    const lifted = liftFile(big, "big.png", { maxPngText: cardText.length + 10 });
    expect(Object.keys(lifted.binaries.assets)).toEqual([]);
    lossesFor(lifted.binaries.image!, "chara-ext-asset_:big.png");
    // An --image picture keeps a `chara-ext-asset_x` chunk (the CLI strips only `chara-ext-asset_:`).
    lossesFor(makePng([textChunk("chara-ext-asset_x", "QQ==")]), "chara-ext-asset_x");
  });
  test("a picture whose first chunk is not a 13-byte IHDR is refused with the reference's message", () => {
    const png = makePng();
    const chunks = readPng(png).chunks;
    const noIhdr = writeChunks(chunks.slice(1));
    const shortIhdr = writeChunks([{ type: "IHDR", data: chunks[0]!.data.subarray(0, 12) }, ...chunks.slice(1)]);
    const late = writeChunks([chunks[1]!, chunks[0]!, ...chunks.slice(2)]);
    for (const picture of [noIhdr, shortIhdr, late]) {
      const mine = refusal(() => write(picture));
      expect(mine).toEqual({ name: "WriteError", message: "bad PNG: its first chunk is not a 13-byte IHDR" });
      expect((() => { try { write(picture); } catch (e) { return (e as WriteError).code; } })()).toBe("bad-png");
      expect(refusal(() => writePngWithV3(doc as never, picture))).toEqual({ name: "CardError", message: "bad PNG: its first chunk is not a 13-byte IHDR" });
    }
    expect(refusal(() => write(png))).toBeNull();
  });
  test("a picture of more than 1,000,000 chunks is refused with the reference's message", () => {
    const pictureOf = (n: number) => {
      const chunks = readPng(makePng()).chunks; // IHDR, IDAT, IEND
      return writeChunks([chunks[0]!, ...Array.from({ length: n - 3 }, () => ({ type: "prIv", data: new Uint8Array(0) })), ...chunks.slice(1)]);
    };
    const most = pictureOf(MAX_PICTURE_CHUNKS);
    expect(refusal(() => write(most))).toBeNull();
    expect(refusal(() => writePngWithV3(doc as never, most))).toBeNull();
    const over = pictureOf(MAX_PICTURE_CHUNKS + 1);
    expect(refusal(() => write(over))).toEqual({ name: "WriteError", message: "bad PNG: more than 1000000 chunks" });
    expect(refusal(() => writePngWithV3(doc as never, over))).toEqual({ name: "CardError", message: "bad PNG: more than 1000000 chunks" });
    // A reader takes such a picture: the cap on a writer's chunks is not a reader's.
    expect(refusal(() => readPng(over))).toBeNull();
  }, 120_000);
  test("the picture is checked after the card and its asset URIs, as the reference checks it", () => {
    const noIhdr = writeChunks(readPng(makePng()).chunks.slice(1));
    const unsafe = liftJson({ ...CARD, data: { name: "P", assets: [{ type: "icon", name: "x", ext: "png", uri: "embeded://../x.png" }] } }).doc;
    expect(refusal(() => writeCard(unsafe, { image: noIhdr, assets: {} }, "png", { target: "v4+v31" }))?.name).toBe("WriteError");
    expect((() => { try { writeCard(unsafe, { image: noIhdr, assets: {} }, "png", { target: "v4+v31" }); } catch (e) { return (e as WriteError).code; } })()).toBe("bad-path");
    let refErr: unknown;
    try { writePngWithV3(unsafe as never, noIhdr); } catch (e) { refErr = e; }
    expect(refErr).toBeInstanceOf(CardError);
    expect((refErr as Error).message).not.toMatch(/IHDR/);
  });
});
