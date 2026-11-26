import { describe, expect, test } from "vitest";
import { crc32, readChunks, readPng, readText, textChunk, writeChunks } from "../src/container/png.ts";
import { ReadError } from "../src/errors.ts";
import { makePng } from "./helpers/png.ts";

describe("png chunks", () => {
  test("IEND crc", () => {
    expect(crc32(new TextEncoder().encode("IEND"))).toBe(0xae426082);
  });
  test("round trip", () => {
    const png = makePng([textChunk("ccv4", "eyJhIjoxfQ==")]);
    const chunks = readChunks(png);
    expect(chunks.map((c) => c.type)).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
    expect(writeChunks(chunks)).toEqual(png);
    expect(readText(chunks[2]!)).toEqual({ keyword: "ccv4", text: "eyJhIjoxfQ==" });
    expect(readText(chunks[0]!)).toBeNull();
  });
  test("apng helper adds acTL", () => {
    const types = readChunks(makePng([], { apng: true })).map((c) => c.type);
    expect(types).toEqual(["IHDR", "acTL", "IDAT", "IEND"]);
  });
  test("errors", () => {
    const png = makePng();
    const code = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e instanceof ReadError ? e.code : "other";
      }
      return "none";
    };
    expect(code(() => readChunks(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])))).toBe("bad-png");
    expect(code(() => readChunks(png.slice(0, png.length - 6)))).toBe("bad-png");
    // A damaged checksum on a chunk that holds data is refused (the IDAT's last CRC byte sits just before IEND).
    const broken = png.slice();
    broken[broken.length - 13]! ^= 0xff;
    expect(code(() => readChunks(broken))).toBe("bad-crc");
  });
  test("a wrong checksum on an empty IEND is read and reported; any other wrong checksum is refused", () => {
    const png = makePng([textChunk("ccv4", "eyJhIjoxfQ==")]);
    // Some card exports end with an IEND whose CRC is 00000000 instead of ae426082.
    const zeroed = png.slice();
    zeroed.fill(0, zeroed.length - 4);
    const read = readPng(zeroed);
    expect(read.chunks.map((c) => c.type)).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
    expect(read.badEndCrc).toBe(true);
    expect(readPng(png).badEndCrc).toBe(false);
    // An IEND that holds data is not "empty": its checksum still guards something.
    const withData = writeChunks([...readChunks(png).slice(0, -1), { type: "IEND", data: new Uint8Array([1]) }]);
    const damaged = withData.slice();
    damaged.fill(0, damaged.length - 4);
    expect(() => readPng(damaged)).toThrow(/bad checksum/);
    // The card chunk's own checksum is never excused.
    const text = png.slice();
    text[text.length - 13]! ^= 0xff;
    expect(() => readPng(text)).toThrow(/bad checksum/);
  });
});
