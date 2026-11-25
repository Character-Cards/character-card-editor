// V3X steps 1 to 7 (references/v3-export.md): ccedit's export with extras off gives the reference's card and loss
// report, the expected values taken from the vendored exportV3. The inputs reach no later step's differences.
import { describe, expect, test } from "vitest";
import { v4AsV3, WriteError, type Json, type JsonObject } from "../src/index.ts";
import { exportV3 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const card = (data: JsonObject, top: JsonObject = {}): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", ...top, data: { name: "A", ...data } });

/** ccedit's card (its own keys removed) and spec losses, against the reference's; and the input unchanged. */
function same(input: JsonObject): void {
  const before = structuredClone(input);
  const ref = exportV3(structuredClone(input) as never);
  expect(ref.error).toBeUndefined();
  for (const v4Only of ["keep", "drop"] as const) {
    const r = v4AsV3(input, "card", { extras: false, v4Only });
    expect(withoutOwn(r.doc)).toStrictEqual(ref.card as Json);
    expect(r.specLosses).toStrictEqual(ref.losses);
  }
  expect(input).toStrictEqual(before);
}

describe("V3 export steps 1 to 7, as the reference writes them", () => {
  test("V3X step 1: a card that is not V4, or nested deeper than 1000 levels, is refused with the reference's reason", () => {
    let deep: Json = "x";
    for (let i = 0; i < 1001; i++) deep = [deep];
    const inputs: JsonObject[] = [
      { spec: "chara_card_v3", spec_version: "3.0", data: { name: "A" } },
      { spec: "chara_card_v4", spec_version: "4.0", data: [] },
      { spec: "chara_card_v4", spec_version: "4.0" },
      { spec: "chara_card_v4", spec_version: "4.0", data: { name: "A", extensions: { deep } } },
      { spec: "chara_card_v3", data: { deep } },
    ];
    for (const input of inputs) {
      const before = structuredClone(input);
      const reason = exportV3(input as never).error!;
      expect(reason).toBeTypeOf("string");
      expect(exportV3(input as never).losses).toStrictEqual([]);
      let thrown: unknown;
      try { v4AsV3(input, "card", { extras: false }); } catch (e) { thrown = e; }
      expect(thrown).toBeInstanceOf(WriteError);
      expect((thrown as WriteError).message).toContain(reason);
      expect(input).toStrictEqual(before);
    }
    // The depth is measured before the spec: a deep card of another version gets the depth error.
    expect(exportV3(inputs[4] as never).error).toBe("nested deeper than 1000 levels");
  });

  test("V3X step 2: top-level keys and creator_notes_multilingual are dropped; unknown data keys are copied", () => {
    same(card({ creator_notes_multilingual: { fr: "x" }, x_later: { a: [1, { b: null }] }, __proto__x: 1 }, { extra: 1, x_app: { y: 2 } }));
  });

  test("V3X step 3: copied fields read by type, with V4's defaults; list items filtered or blanked", () => {
    same(card({
      name: 5, description: null, personality: ["p"], creator: "c",
      tags: ["a", 1, null, "b"], alternate_greetings: ["g", 2, null], group_only_greetings: "not a list",
      nickname: 3, source: ["s", {}, null], creation_date: "yesterday", modification_date: 0,
    }));
    same({ spec: "chara_card_v4", spec_version: "4.0", data: {} });
  });

  test("V3X step 4: extensions copied, the eight reserved names removed, a non-object dropped", () => {
    same(card({ extensions: { localizations: 1, asset_info: [], narration: null, user_pov: {}, depth_prompt: "d", rating: "adult", license: {}, talkativeness: 0.1, risuai: { a: 1 }, regex_scripts: [], other: null } }));
    same(card({ extensions: "not an object" }));
    same(card({ extensions: null }));
  });

  test("V3X step 5: language and locales rebuilt from 3.1's Localization fields", () => {
    same(card({
      language: "en",
      localizations: {
        fr: {
          name: "N", description: 5, appearance: "tall", voice: { a: 1 }, other: true,
          alternate_greetings: ["a", 1, null], group_only_greetings: 7,
          user_pov: { role: "you", genders: ["female"] }, depth_prompt: { prompt: "p", depth: 2 },
          meta: { origin: "author", translator: 3, based_on: 2, base_hashes: { description: "0123456789abcdef" }, x: 1 },
        },
        de: "not an object", es: null, it: {}, pt: { meta: { base_hashes: {} }, user_pov: "x", depth_prompt: [] },
      },
    }));
    same(card({ language: 5, localizations: [] }));
    same(card({ localizations: {} }));
  });

  test("V3X step 6: narration, user_pov, license and talkativeness written with 3.1's keys", () => {
    same(card({ narration: { person: "second", tense: 1, x: 2 }, user_pov: { role: "r", genders: ["female", "other", null, 3, "male", "nonbinary"], x: 1 }, license: { id: "MIT", url: 5, x: 1 }, talkativeness: 1.5 }));
    same(card({ narration: "n", user_pov: { genders: "female" }, license: { url: "https://x" }, talkativeness: -0.5 }));
    same(card({ user_pov: {}, license: { id: 5 }, talkativeness: "0.5" }));
    same(card({ user_pov: [], license: "MIT", talkativeness: 0.25 }));
  });

  test("V3X step 7: depth_prompt written as {prompt, depth, role}, defaults filled", () => {
    same(card({ depth_prompt: {} }));
    same(card({ depth_prompt: { prompt: 5, depth: "4", role: "narrator", x: 1 } }));
    same(card({ depth_prompt: { prompt: "p", depth: -3, role: "user" } }));
    same(card({ depth_prompt: { prompt: "p", depth: 2.7, role: "assistant" } }));
    same(card({ depth_prompt: { prompt: "p", depth: -0.5, role: null } }));
    same(card({ depth_prompt: "p" }));
  });

  test("the extras option is accepted and defaults on", () => {
    const doc = card({ description: "d" });
    expect(v4AsV3(doc, "card").doc).toStrictEqual(v4AsV3(doc, "card", { extras: true }).doc);
  });
});
