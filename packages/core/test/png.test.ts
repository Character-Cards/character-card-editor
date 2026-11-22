import { describe, expect, test } from "vitest";
import { crc32, readChunks, readText, textChunk, writeChunks } from "../src/container/png.ts";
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
    const broken = png.slice();
    broken[broken.length - 1]! ^= 0xff;
    expect(code(() => readChunks(broken))).toBe("bad-crc");
  });
});
