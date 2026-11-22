import { describe, expect, test } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { unpack } from "../src/container/unpack.ts";
import { readChunks, textChunk } from "../src/container/png.ts";
import { ReadError } from "../src/errors.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const codeOf = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof ReadError ? e.code : String(e);
  }
  return "none";
};

describe("json", () => {
  test("bom accepted", () => {
    const u = unpack(enc('﻿{"spec":"chara_card_v3","data":{}}'));
    expect(u.container).toBe("json");
    expect(u.chosen.json).toEqual({ spec: "chara_card_v3", data: {} });
  });
  test("bad json", () => expect(codeOf(() => unpack(enc("{nope")))).toBe("bad-json"));
});

describe("png", () => {
  const v4 = { spec: "chara_card_v4", spec_version: "4.0", data: { name: "Four" } };
  const v3 = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Three" } };
  const v2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "Two" } };

  test("ccv4 wins and the rest are recorded", () => {
    const u = unpack(makePng([cardChunk("chara", v2), cardChunk("ccv3", v3), cardChunk("ccv4", v4)]));
    expect(u.container).toBe("png");
    expect(u.chosen.location).toEqual({ kind: "png-chunk", keyword: "ccv4" });
    expect(u.payloads.map((p) => p.location)).toHaveLength(3);
  });
  test("ccv3 wins over chara", () => {
    const u = unpack(makePng([cardChunk("chara", v2), cardChunk("ccv3", v3)]));
    expect(u.chosen.json).toEqual(v3);
  });
  test("raw JSON in a chunk is accepted", () => {
    const u = unpack(makePng([textChunk("chara", JSON.stringify(v2))]));
    expect(u.chosen.json).toEqual(v2);
  });
  test("image keeps everything but card chunks; legacy assets are collected", () => {
    const png = makePng([cardChunk("ccv3", v3), textChunk("chara-ext-asset_:smile.png", btoa("PIX")), textChunk("Software", "x")]);
    const u = unpack(png);
    expect(readChunks(u.binaries.image!).map((c) => c.type)).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
    expect(new TextDecoder().decode(u.binaries.assets["__asset:smile.png"])).toBe("PIX");
  });
  test("apng", () => {
    expect(unpack(makePng([cardChunk("ccv3", v3)], { apng: true })).container).toBe("apng");
  });
  test("no card", () => expect(codeOf(() => unpack(makePng()))).toBe("no-card"));
});

describe("charx", () => {
  const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
  test("card_v4.json wins; files become embeded assets", () => {
    const u = unpack(
      zip({
        "card.json": JSON.stringify({ spec: "chara_card_v3", data: {} }),
        "card_v4.json": JSON.stringify({ spec: "chara_card_v4", spec_version: "4.0", data: {} }),
        "assets/icon/images/main.png": "PNGDATA",
      }),
    );
    expect(u.container).toBe("charx");
    expect(u.chosen.location).toEqual({ kind: "charx-file", path: "card_v4.json" });
    expect(Object.keys(u.binaries.assets)).toEqual(["embeded://assets/icon/images/main.png"]);
  });
  test("card.json alone", () => {
    const u = unpack(zip({ "card.json": JSON.stringify({ spec: "chara_card_v3", data: {} }) }));
    expect(u.chosen.location).toEqual({ kind: "charx-file", path: "card.json" });
  });
  test("bad zip", () => expect(codeOf(() => unpack(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])))).toBe("bad-zip"));
  test("too large", () => {
    const big = zip({ "card.json": JSON.stringify({ spec: "chara_card_v3", data: { x: "a".repeat(5000) } }) });
    expect(codeOf(() => unpack(big, { maxExpanded: 1000 }))).toBe("too-large");
  });
});
