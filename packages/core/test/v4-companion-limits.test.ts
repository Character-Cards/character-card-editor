// Phase 18 final review I2: the item limits and the depth hold only the payload that is read, as the reference's read
// runs them only on the card it chose. A V4 PNG or CHARX whose ignored V3 companion is past an item limit, or nests too
// deeply, is read as V4; a too-deep payload is read as one that doesn't parse, so another can be used.
import { describe, expect, test } from "vitest";
import { liftFile, ReadError } from "../src/index.ts";
import { MAX_JSON_DEPTH, MAX_LOREBOOK_ENTRIES, TOO_DEEP_TEXT } from "../src/container/safe.ts";
import { textChunk } from "../src/container/png.ts";
import { cardChunk, makePng } from "./helpers/png.ts";
import { strToU8, zipSync } from "./helpers/zip.ts";
import { card } from "./helpers/lint.ts";
import { read } from "./helpers/reference.ts";

const v4 = card({ name: "Four" });
const overLimit = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Three", character_book: { entries: new Array(MAX_LOREBOOK_ENTRIES + 1).fill(null) } } };
/** A V3 card's JSON text nested past the depth limit. */
const deepText = `{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Deep","extensions":{"x":${"[".repeat(MAX_JSON_DEPTH + 5)}${"]".repeat(MAX_JSON_DEPTH + 5)}}}}`;
const base64 = (text: string) => new TextEncoder().encode(text).toBase64();

const png = (companion: string) => makePng([cardChunk("ccv4", v4), textChunk("ccv3", base64(companion))]);
const charx = (companion: string) => zipSync({ "card_v4.json": strToU8(JSON.stringify(v4)), "card.json": strToU8(companion) });
const companions: [string, string][] = [["past the entry limit", JSON.stringify(overLimit)], ["nested too deeply", deepText]];

describe("a V4 file is read as V4 whatever its ignored V3 companion holds", () => {
  for (const [what, text] of companions) {
    for (const [container, bytes] of [["PNG", png(text)], ["CHARX", charx(text)]] as const) {
      test(`${container}, a companion ${what}`, () => {
        const ref = read(bytes);
        expect(ref.card?.spec).toBe("chara_card_v4");
        for (const extras of [false, true]) {
          const lifted = liftFile(bytes, container === "PNG" ? "c.png" : "c.charx", { extras });
          expect(lifted.report.form).toBe("v4");
          expect((lifted.doc.data as { name: string }).name).toBe("Four");
        }
      });
    }
  }
});

describe("only the payload read is held to the limits", () => {
  test("a V3 PNG chunk past the entry limit, read, is still refused", () => {
    const bytes = makePng([textChunk("ccv3", base64(JSON.stringify(overLimit)))]);
    expect(() => liftFile(bytes, "c.png")).toThrow("more than 50000 lorebook entries");
  });
  test("a too-deep ccv4 chunk is read as one that doesn't parse: the ccv3 chunk is used, as the reference reads it", () => {
    const deepV4 = deepText.replace('"chara_card_v3","spec_version":"3.0"', '"chara_card_v4","spec_version":"4.0"');
    const bytes = makePng([textChunk("ccv4", base64(deepV4)), cardChunk("ccv3", { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Three" } })]);
    expect(read(bytes).card?.spec).toBe("chara_card_v3");
    const lifted = liftFile(bytes, "c.png");
    expect((lifted.doc.data as { name: string }).name).toBe("Three");
    expect(lifted.report.changes.some((c) => c.message.includes("nested deeper than"))).toBe(true);
  });
  test("when every payload is too deep the file is refused as too deep, PNG and CHARX", () => {
    for (const [bytes, name] of [[makePng([textChunk("ccv3", base64(deepText))]), "c.png"], [zipSync({ "card.json": strToU8(deepText) }), "c.charx"]] as const) {
      let error: unknown;
      try {
        liftFile(bytes, name);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ReadError);
      expect((error as ReadError).code).toBe("bad-json");
      expect((error as ReadError).message).toBe(TOO_DEEP_TEXT);
    }
  });
});
