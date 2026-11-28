// Phase 19 Task 1 (character-card-specs 70658ea, CHANGELOG "Seventh audit" X5): the V3 export's PNG writer builds both
// card texts before it reads the picture, so a number JSON can't hold is refused as such whatever the picture is; the
// core's PNG writer (a V4 card alone) builds its text after taking the picture's bytes and before reading its chunks.
// The loss budget still comes first. Each case against the vendored writers.
import { describe, expect, test } from "vitest";
import { writeCard, WriteError, type JsonObject } from "../src/index.ts";
import { refWritePng, writePngWithV3 } from "./helpers/reference.ts";
import { makePng } from "./helpers/png.ts";

const card = (data: JsonObject, top: JsonObject = {}): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", ...top, data: { name: "A", ...data } });

/** The error `run` throws (fails when it throws none). */
function thrown(run: () => unknown): Error {
  try {
    run();
  } catch (e) {
    return e as Error;
  }
  throw new Error("expected a throw");
}

const png = makePng();
const pictures: [string, unknown][] = [
  ["no bytes", "png"],
  ["3 bytes", png.slice(0, 3)],
  ["a bad signature", new Uint8Array([...png.slice(0, 7), 0, ...png.slice(8)])],
  ["a signature alone", png.slice(0, 8)],
  ["IEND alone", new Uint8Array([...png.slice(0, 8), 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])],
  ["a bad CRC", (() => { const b = png.slice(); b[29] = b[29]! ^ 1; return b; })()],
];
const numbers: [string, unknown, "not-finite" | "bigint"][] = [
  ["NaN", Number.NaN, "not-finite"],
  ["Infinity", Number.POSITIVE_INFINITY, "not-finite"],
  ["a boxed NaN", new Number(Number.NaN), "not-finite"],
  ["a BigInt", 1n, "bigint"],
  ["a boxed BigInt", Object(1n), "bigint"],
];

describe("the V3 PNG writers: both card texts before the picture", () => {
  for (const [pname, picture] of pictures) {
    for (const [nname, n, code] of numbers) {
      test(`${nname} and a picture of ${pname}: the number is refused, as the reference refuses it`, () => {
        const input = card({ extensions: { n } as JsonObject });
        const ref = thrown(() => writePngWithV3(input as never, picture as never));
        expect(ref.message).toBe(code === "bigint" ? "cannot write a BigInt" : "cannot write a number that is not finite");
        for (const target of ["v4+v31", "v31"] as const) {
          const e = thrown(() => writeCard(input, { assets: new Map(), image: picture as Uint8Array }, "png", { target }));
          expect(e).toBeInstanceOf(WriteError);
          expect((e as WriteError).code).toBe(code);
          expect(e.message).toContain(ref.message);
        }
      });
    }
  }
  test("a writable card and each bad picture: refused for its picture, as the reference refuses it", () => {
    // Refused by both; a damaged picture's words are ccedit's own PNG reader's (only the two below are the reference's).
    const got = pictures.map(([, picture]) => thrown(() => writeCard(card({}), { assets: new Map(), image: picture as Uint8Array }, "png", { target: "v4+v31" })));
    const ref = pictures.map(([, picture]) => thrown(() => writePngWithV3(card({}) as never, picture as never)).message);
    expect(got.map((e) => (e as WriteError).code)).toEqual(pictures.map(() => "bad-png"));
    expect(ref.every((m) => /PNG|CRC/.test(m))).toBe(true);
    expect([got[0]!.message, got[4]!.message]).toEqual([ref[0], ref[4]]);
  });
  test("the loss budget still comes first: a 16,000,000-character key, a NaN and a bad picture", () => {
    const BUDGET = "more than 1000000 losses, or more than 16000000 characters of loss pointers";
    const input = card({ extensions: { n: Number.NaN } }, { ["k".repeat(16_000_000)]: 1 });
    const bad = png.slice(0, 3);
    expect(thrown(() => writePngWithV3(input as never, bad as never)).message).toBe(BUDGET);
    const e = thrown(() => writeCard(input, { assets: new Map(), image: bad }, "png", { target: "v4+v31" }));
    expect(e).toBeInstanceOf(WriteError);
    expect(e.message).toContain(BUDGET);
  });
});

describe("the V4 PNG writer: the picture's bytes, then the card's text, then its chunks", () => {
  for (const [pname, picture] of pictures) {
    for (const [nname, n, code] of numbers) {
      test(`${nname} and a picture of ${pname}: refused as the core's writePng refuses it`, () => {
        const input = card({ extensions: { n } as JsonObject });
        const ref = thrown(() => refWritePng(input as never, picture as never));
        const e = thrown(() => writeCard(input, { assets: new Map(), image: picture as Uint8Array }, "png", { target: "v4" }));
        expect(e).toBeInstanceOf(WriteError);
        expect(e.message).toContain(ref.message);
        // Only bytes that are no bytes at all are refused before the text is built.
        expect((e as WriteError).code).toBe(pname === "no bytes" ? "bad-png" : code);
      });
    }
  }
});
