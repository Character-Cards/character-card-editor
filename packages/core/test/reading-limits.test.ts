// Phase 15 Task 4 and phase 16 Task 2: reading limits (packages/CHOICES.md, "CHARX, size limit", "PNG, first chunk", "Validation errors").
import { describe, expect, test } from "vitest";
import { strToU8, zipSync } from "fflate";
import { liftFile, MAX_CARD_BYTES, ReadError, textChunk, unpack, validate } from "../src/index.ts";
import { cardChunk, makePng } from "./helpers/png.ts";
import type { PngChunk } from "../src/container/png.ts";
import { liftJson } from "../src/lift/lift.ts";
import { readTextWithin, MAX_PNG_TEXT } from "../src/container/png.ts";
import { MAX_ZIP_ENTRIES, unzipMembers } from "../src/container/safe.ts";
import type { JsonObject } from "../src/json.ts";
import { refReadCharx } from "./helpers/reference.ts";
import { expectCostGrowth } from "./helpers/cost.ts";

const u32 = (b: Uint8Array, i: number): number => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16)) + b[i + 3]! * 0x1000000;
const put32 = (b: Uint8Array, i: number, n: number): void => { for (let k = 0; k < 4; k++) b[i + k] = (n >>> (8 * k)) & 0xff; };
const card = (name: string) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name } });

describe("CHARX, size limit: a card file declared over the cap is never inflated", () => {
  test("a stream that would expand to 512 MiB, declared 9 MiB, reads no card in under 200 ms", () => {
    const zip = zipSync({ "card.json": new Uint8Array(512 * 1024 * 1024) }, { level: 1 });
    const declared = MAX_CARD_BYTES + 1024 * 1024;
    // The size the local header (at 0) and the central record say.
    put32(zip, 22, declared);
    const end = zip.length - 22;
    const central = u32(zip, end + 16);
    put32(zip, central + 24, declared);
    const started = performance.now();
    let message = "";
    try { unpack(zip); } catch (e) { message = e instanceof ReadError ? e.message : String(e); }
    const took = performance.now() - started;
    expect(message).toMatch(/card\.json holds 9437184 bytes, more than the 8 MiB a card may hold/);
    expect(took).toBeLessThan(200);
  }, 60_000);
  test("card_v4.json over the cap is skipped and card.json is used", () => {
    const zip = zipSync({ "card_v4.json": new Uint8Array(MAX_CARD_BYTES + 1), "card.json": strToU8(JSON.stringify(card("Small"))) });
    expect((liftFile(zip, "x.charx").doc.data as { name: string }).name).toBe("Small");
  });
});

describe("PNG, first chunk: only the first tEXt chunk of a card keyword is parsed", () => {
  test("a second ccv3 chunk is not read and is listed in the report", () => {
    const first = textChunk("ccv3", btoa(JSON.stringify(card("First"))));
    const second = textChunk("ccv3", "!!! not base64 and not JSON, would fail if parsed");
    const un = unpack(makePng([first, second]));
    expect(un.payloads).toHaveLength(1);
    expect((un.chosen.json as { data: { name: string } }).data.name).toBe("First");
    expect(un.notes.some((n) => /second, different ccv3 card chunk/.test(n.message))).toBe(true);
  });
});

describe("Validation errors: past 20,000 values the first error and a note", () => {
  const bigCard = (n: number) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: 5, tags: Array.from({ length: n }, () => 1) } });
  const schemaErrors = (doc: unknown) => validate(doc, "card").filter((d) => d.rule === "schema");
  test("a small invalid card lists every error", () => {
    const errors = schemaErrors(bigCard(10));
    expect(errors.length).toBeGreaterThan(5);
    expect(errors.some((d) => /more errors are not listed/.test(d.message))).toBe(false);
  });
  test("a card of more than 20,000 values gets the first error and the note", () => {
    const started = performance.now();
    const errors = schemaErrors(bigCard(30_000));
    expect(errors).toHaveLength(2);
    expect(errors[1]!.message).toBe("more errors are not listed: the card holds more than 20000 values");
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

// Phase 16 Task 2: entry limits, damaged archives and the longest PNG text (packages/CHOICES.md, "App readers, entry limit",
// "CHARX, damaged archives", "CHARX, size limit", Known limits "Longest PNG text").
const refusal = (fn: () => unknown): ReadError => {
  try { fn(); } catch (e) { if (e instanceof ReadError) return e; throw e; }
  throw new Error("not refused");
};

describe("lorebook entry limit", () => {
  const entry = { keys: ["a"], content: "b", comment: "c" };
  // A shared entry object keeps building the input cheap.
  const worldInfo = (n: number): JsonObject => {
    const entries: JsonObject = {};
    for (let i = 0; i < n; i++) entries[String(i)] = entry;
    return { entries };
  };
  const agnai = (n: number): JsonObject => ({
    kind: "character", name: "A", persona: { kind: "text", attributes: { text: ["p"] } }, greeting: "g", scenario: "s", sampleChat: "",
    characterBook: { name: "b", entries: Array.from({ length: n }, () => entry) },
  });

  test("World Info with 50,001 entries is refused before any entry is read", () => {
    const input = worldInfo(50_001);
    const t = performance.now();
    const err = refusal(() => liftJson(input));
    expect(err.message).toContain("more than 50000 lorebook entries");
    expect(performance.now() - t).toBeLessThan(1000);
  });
  test("an Agnai character whose book has 50,001 entries is refused before any entry is read", () => {
    const input = agnai(50_001);
    const t = performance.now();
    const err = refusal(() => liftJson(input));
    expect(err.message).toContain("more than 50000 lorebook entries");
    expect(performance.now() - t).toBeLessThan(1000);
  });
  test("50,000 entries still read", () => {
    expect(() => liftJson(worldInfo(50_000))).not.toThrow();
    expect(() => liftJson(agnai(50_000))).not.toThrow();
  }, 60_000);
});

describe("CHARX directory entry limit", () => {
  /** A zip that is only a ZIP64 end record, its locator and an end of central directory record, declaring `count` entries. */
  function eocd64(count: number): Uint8Array {
    const b = new Uint8Array(56 + 20 + 22);
    const v = new DataView(b.buffer);
    v.setUint32(0, 0x06064b50, true);
    v.setBigUint64(4, 44n, true);
    v.setBigUint64(24, BigInt(count), true);
    v.setBigUint64(32, BigInt(count), true);
    v.setUint32(56, 0x07064b50, true);
    v.setUint32(56 + 20, 0x06054b50, true);
    v.setUint16(56 + 20 + 10, 0xffff, true);
    return b;
  }
  /** A ZIP64 archive of `count` empty stored files, `f0` to `f<count - 1>`. */
  function emptyFiles(count: number): Uint8Array {
    const names = Array.from({ length: count }, (_, i) => new TextEncoder().encode(`f${i}`));
    let local = 0;
    let central = 0;
    for (const n of names) {
      local += 30 + n.length;
      central += 46 + n.length;
    }
    const b = new Uint8Array(local + central + 56 + 20 + 22);
    const v = new DataView(b.buffer);
    let at = 0;
    let c = local;
    for (const n of names) {
      v.setUint32(at, 0x04034b50, true);
      v.setUint16(at + 4, 20, true);
      v.setUint16(at + 26, n.length, true);
      b.set(n, at + 30);
      v.setUint32(c, 0x02014b50, true);
      v.setUint16(c + 4, 20, true);
      v.setUint16(c + 6, 20, true);
      v.setUint16(c + 28, n.length, true);
      v.setUint32(c + 42, at, true);
      b.set(n, c + 46);
      at += 30 + n.length;
      c += 46 + n.length;
    }
    v.setUint32(c, 0x06064b50, true);
    v.setBigUint64(c + 4, 44n, true);
    v.setUint16(c + 12, 45, true);
    v.setUint16(c + 14, 45, true);
    v.setBigUint64(c + 24, BigInt(count), true);
    v.setBigUint64(c + 32, BigInt(count), true);
    v.setBigUint64(c + 40, BigInt(central), true);
    v.setBigUint64(c + 48, BigInt(local), true);
    v.setUint32(c + 56, 0x07064b50, true);
    v.setBigUint64(c + 56 + 8, BigInt(c), true);
    v.setUint32(c + 56 + 16, 1, true);
    const e = c + 76;
    v.setUint32(e, 0x06054b50, true);
    v.setUint16(e + 8, 0xffff, true);
    v.setUint16(e + 10, 0xffff, true);
    v.setUint32(e + 12, 0xffffffff, true);
    v.setUint32(e + 16, 0xffffffff, true);
    return b;
  }
  // The reference's MAX_ENTRIES at 70658ea (CHOICES "CHARX, size limit"): 100,000, down from 1,000,000.
  test("100,001 declared entries are refused without reading them, under 1 s, as the reference refuses them", () => {
    const t = performance.now();
    const err = refusal(() => unzipMembers(eocd64(100_001), 1 << 20));
    expect(performance.now() - t).toBeLessThan(1000);
    expect(err.message).toBe("bad ZIP: more than 100000 entries");
    expect(MAX_ZIP_ENTRIES).toBe(100_000);
    expect(refReadCharx(eocd64(100_001))).toEqual({ ok: false, error: "bad ZIP: more than 100000 entries" });
  });
  test("100,000 declared entries pass the limit and fail later on the missing directory", () => {
    const err = refusal(() => unzipMembers(eocd64(100_000), 1 << 20));
    expect(err.message).not.toContain("more than");
  });
  test("an archive of 100,000 files is read in linear time, as the reference reads it; one of 100,001 is refused, as it refuses it", () => {
    const most = emptyFiles(100_000);
    const quarter = emptyFiles(25_000);
    let files: ReadonlyMap<string, Uint8Array> = new Map();
    // 25,000 against 100,000 files is the check (phase 19 final fix wave: a bare 1 s bound came within 2 times of
    // failing at a load of 5 to 12).
    expectCostGrowth("unzipMembers", (n) => { files = unzipMembers(n === 25_000 ? quarter : most, 1 << 20); }, 25_000);
    expect(files.size).toBe(100_000);
    const ref = refReadCharx(most);
    expect(ref.ok ? ref.files.size : ref.error).toBe(100_000);
    const over = emptyFiles(100_001);
    const t2 = performance.now();
    expect(refusal(() => unzipMembers(over, 1 << 20)).message).toBe("bad ZIP: more than 100000 entries");
    expect(performance.now() - t2).toBeLessThan(1000);
    expect(refReadCharx(over)).toEqual({ ok: false, error: "bad ZIP: more than 100000 entries" });
  }, 30_000);
  test("the cap reports the caller's error code: a .risum is damaged, a CHARX bad-zip", () => {
    const risum = refusal(() => unzipMembers(eocd64(100_001), 1 << 20, () => new ReadError("damaged", "damaged")));
    expect(risum.code).toBe("damaged");
    const charx = refusal(() => unzipMembers(eocd64(100_001), 1 << 20));
    expect(charx.code).toBe("bad-zip");
    expect(charx.message).toBe("bad ZIP: more than 100000 entries");
  });
});

describe("maxPngText can only lower the PNG text limit", () => {
  test("a value above MAX_PNG_TEXT is the default; a lower one stands", async () => {
    const { pngTextLimit } = await import("../src/container/unpack.ts");
    expect(pngTextLimit(undefined)).toBe(MAX_PNG_TEXT);
    expect(pngTextLimit(MAX_PNG_TEXT + 1)).toBe(MAX_PNG_TEXT);
    expect(pngTextLimit(Infinity)).toBe(MAX_PNG_TEXT);
    expect(pngTextLimit(NaN)).toBe(MAX_PNG_TEXT);
    expect(pngTextLimit(-1)).toBe(MAX_PNG_TEXT);
    expect(pngTextLimit(0)).toBe(0);
    expect(pngTextLimit(200)).toBe(200);
  });
});

describe("PNG over-long text chunks are named for their length", () => {
  const long = (keyword: string): PngChunk => ({ type: "tEXt", data: new Uint8Array(Buffer.from(`${keyword}\0${"x".repeat(300)}`, "latin1")) });
  const small = { maxPngText: 200 };
  test("alone, an over-long card chunk is a no-card error that says it was skipped for its length", () => {
    const err = refusal(() => unpack(makePng([long("chara")]), small));
    expect(err.code).toBe("no-card");
    expect(err.message).toContain("a tEXt chara chunk was skipped for its length");
    expect(err.message).not.toContain("only from a tEXt chunk");
  });
  test("beside another card, a loss names the length", () => {
    const notes = unpack(makePng([long("ccv4"), cardChunk("chara", card("T"))]), small).notes.filter((n) => n.message.includes("skipped"));
    expect(notes).toHaveLength(1);
    expect(notes[0]!.kind).toBe("loss");
    expect(notes[0]!.message).toContain("for its length");
    expect(notes[0]!.message).not.toContain("only from a tEXt chunk");
  });
  test("an over-long asset chunk stays in the picture and an info note says it was not read", () => {
    const u = unpack(makePng([long("chara-ext-asset_:a.png"), cardChunk("chara", card("T"))]), small);
    const note = u.notes.find((n) => n.message.includes("chara-ext-asset_:a.png"));
    expect(note?.kind).toBe("info");
    expect(note?.message).toContain("longer than");
  });
});

describe("PNG text length guard", () => {
  const chunk = { type: "tEXt", data: new Uint8Array(Buffer.from("chara\0abc", "latin1")) };
  test("a text longer than the guard is skipped, one at the guard is read", () => {
    expect(MAX_PNG_TEXT).toBe(0x1fffffe8);
    expect(readTextWithin(chunk, 3)?.text).toBe("abc");
    expect(readTextWithin(chunk, 2)).toBeNull();
  });
});
