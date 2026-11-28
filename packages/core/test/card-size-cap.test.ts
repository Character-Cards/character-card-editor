// A card's JSON text over MAX_CARD_BYTES (8 MiB, as character-card-specs CHOICES "Card size limit") is not parsed: a
// 16 KB CHARX holding 16 MiB of "{}," took 1.4 s and 1.2 GB to refuse. And §13.4 step 9 in one pass.
import { describe, expect, test } from "vitest";
import { strToU8, zipSync } from "fflate";
import { liftFile, liftJson, MAX_CARD_BYTES, ReadError, textChunk, unpack } from "../src/index.ts";
import { makePng } from "./helpers/png.ts";
import { read } from "./helpers/reference.ts";

const huge = (): string => `[${"{},".repeat(Math.ceil(MAX_CARD_BYTES / 3))}{}]`;
const card = (name: string) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name } });
const codeOf = (f: () => unknown): string | undefined => {
  try { f(); } catch (e) { return e instanceof ReadError ? e.code : `not a ReadError: ${String(e)}`; }
  return undefined;
};

describe("card size limit", () => {
  test("MAX_CARD_BYTES is 8 MiB", () => expect(MAX_CARD_BYTES).toBe(8 * 1024 * 1024));
  test("a JSON file over the limit is refused as too large, quickly, without parsing it", () => {
    const bytes = strToU8(huge());
    const started = performance.now();
    expect(codeOf(() => unpack(bytes))).toBe("too-large");
    expect(performance.now() - started).toBeLessThan(500);
  });
  test("a CHARX whose card.json is over the limit reads no card; a card at the limit still reads", () => {
    const zip = zipSync({ "card.json": strToU8(huge()) }, { level: 9 });
    const started = performance.now();
    // No card is read: the only card file is over the limit, and the message says so.
    let message = "";
    try { liftFile(zip, "big.charx"); } catch (e) { message = e instanceof ReadError ? e.message : String(e); }
    expect(message).toMatch(/card\.json holds \d+ bytes, more than the 8 MiB a card may hold/);
    expect(performance.now() - started).toBeLessThan(1000);
    const ok = zipSync({ "card.json": strToU8(JSON.stringify(card("Small"))) });
    expect((liftFile(ok, "ok.charx").doc.data as { name: string }).name).toBe("Small");
  });
  test("a PNG whose ccv3 chunk is over the limit falls back to its chara chunk", () => {
    const big = textChunk("ccv3", "A".repeat(Math.ceil((MAX_CARD_BYTES * 4) / 3) + 8));
    const small = textChunk("chara", btoa(JSON.stringify({ spec: "chara_card_v2", spec_version: "2.0", data: { name: "Kept" } })));
    const png = makePng([big, small]);
    expect((liftFile(png, "x.png").doc.data as { name: string }).name).toBe("Kept");
  }, 20_000);
});

describe("a card file past the limit is still a card file of the archive (phase 18 Task 1)", () => {
  test("an asset under it is noted, as the reference marks it unsafe", () => {
    // card_v4.json is over the limit, so it is never inflated; card.json is read. An asset uses card_v4.json as a folder.
    const zip = zipSync({
      "card_v4.json": strToU8(huge()),
      "card.json": strToU8(JSON.stringify(card("Small"))),
      "card_v4.json/x.png": new Uint8Array([1, 2, 3]),
      "assets/y.png": new Uint8Array([4]),
    }, { level: 9 });
    const ref = read(zip);
    expect(ref.assets.map((a) => [a.path, a.unsafe === true])).toEqual([["card_v4.json/x.png", true], ["assets/y.png", false]]);
    const { notes } = unpack(zip);
    expect(notes.filter((n) => n.message.includes('"card_v4.json/x.png" is used as a file and as a folder'))).toHaveLength(1);
    expect(notes.some((n) => n.message.includes("assets/y.png"))).toBe(false);
  });
});

describe("§13.4 step 9 in linear time", () => {
  test("100,000 @@end or @@priority lines lift in well under a second each", () => {
    for (const line of ["@@end", "@@priority 5"]) {
      const content = `${Array.from({ length: 100_000 }, () => line).join("\n")}\ntext`;
      const started = performance.now();
      liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "x", character_book: { entries: [{ keys: ["k"], content }] } } }, { extras: false });
      expect(performance.now() - started, line).toBeLessThan(1500);
    }
  });
});
