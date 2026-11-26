// Phase 15 Task 4: reading limits (packages/CHOICES.md, "CHARX, size limit", "PNG, first chunk", "Validation errors").
import { describe, expect, test } from "vitest";
import { strToU8, zipSync } from "fflate";
import { liftFile, MAX_CARD_BYTES, ReadError, textChunk, unpack, validate } from "../src/index.ts";
import { makePng } from "./helpers/png.ts";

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
