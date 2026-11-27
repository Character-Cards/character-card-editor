// V3X steps 1 to 15 (references/v3-export.md): ccedit's export with extras off gives the reference's card and loss
// report, the expected values taken from the vendored exportV3. Step 14 is also tested with extras on, where scripts and variables are ccedit extras.
import { describe, expect, test } from "vitest";
import { liftJson, v4AsV3, WriteError, type Json, type JsonObject } from "../src/index.ts";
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

const asset = (extra: JsonObject = {}): JsonObject => ({ type: "icon", uri: "ccdefault:", name: "main", ext: "png", ...extra });

describe("V3 export steps 8 to 10, as the reference writes them", () => {
  test("V3X step 8: a card rated general with an adult asset is written adult, with the nsfw tag, a changed loss, and 3.1", () => {
    const input = card({ rating: "general", assets: [asset({ rating: "adult" })] });
    same(input);
    for (const v4Only of ["keep", "drop"] as const) {
      const r = v4AsV3(input, "card", { v4Only });
      const data = r.doc.data as JsonObject;
      expect(r.doc.spec_version).toBe("3.1");
      expect((data.extensions as JsonObject).rating).toBe("adult");
      expect(data.tags).toStrictEqual(["nsfw"]);
      expect(r.specLosses).toContainEqual({ pointer: "/data/rating", kind: "changed", rule: "V3X step 8" });
    }
  });

  test("V3X step 8: the rating written is the highest of the card's and its assets', skipped assets counting", () => {
    same(card({ rating: "mature", assets: [asset({ rating: "adult" })] }));
    same(card({ rating: "mature", assets: [asset({ rating: "general" })] }));
    same(card({ assets: [asset({ rating: "mature" }), asset({ name: "b", rating: "general" })] }));
    same(card({ assets: [{ rating: "adult" }, null, "x", asset({ rating: "bogus" })] }));
    same(card({ rating: "general", assets: [asset({ uri: 5, rating: "adult" })] }));
    same(card({ rating: "adult", assets: [asset({ rating: "general" })] }));
    same(card({ assets: [asset()] }));
  });

  test("V3X step 8: a rating that is none of the three is dropped and read as absent", () => {
    same(card({ rating: "explicit" }));
    same(card({ rating: 3, assets: [asset({ rating: "mature" })] }));
    same(card({ rating: null, tags: ["nsfw"] }));
  });

  test("V3X step 9: nsfw is added for adult, compared with ASCII case folded only, and the case of a tag kept", () => {
    same(card({ rating: "adult", tags: ["a"] }));
    same(card({ rating: "adult", tags: ["NSFW", "a"] }));
    same(card({ rating: "adult", tags: [" nsfw", "nsfw ", "nſsfw"] }));
    same(card({ rating: "adult" }));
  });

  test("V3X step 9: nsfw is removed, each at its index, for a general or mature rating, and kept when there is none", () => {
    same(card({ rating: "general", tags: ["nsfw", "a", "NSFW", 1, "Nsfw"] }));
    same(card({ rating: "mature", tags: ["a", "nsFw"] }));
    same(card({ tags: ["nsfw", "a"] }));
    same(card({ rating: "general", tags: [" nsfw", "nsfw "] }));
    same(card({ rating: "general", assets: [asset({ rating: "mature" })], tags: ["nsfw"] }));
  });

  test("V3X step 9: point-of-view tags follow the genders; others are removed at their index, wanted ones appended", () => {
    same(card({ user_pov: { genders: ["female", "male"] }, tags: ["x"] }));
    same(card({ user_pov: { genders: ["male"] }, tags: ["Female POV", "any pov", "male pov", "y"] }));
    same(card({ user_pov: { genders: [] }, tags: ["female pov", "ANY POV"] }));
    same(card({ user_pov: { genders: ["nonbinary"] }, tags: ["male pov", "any pov"] }));
    same(card({ user_pov: { role: "r" }, tags: ["male pov", "x"] }));
    same(card({ tags: ["male pov"] }));
    same(card({ rating: "adult", user_pov: { genders: ["female"] }, tags: ["male pov"] }));
    same(card({ rating: "general", user_pov: { genders: [] }, tags: ["nsfw", "female pov"] }));
    same(card({ user_pov: { genders: ["female", "other"] }, tags: [] }));
  });

  test("V3X step 9: the tags added stay an info change with no spec loss", () => {
    const r = v4AsV3(card({ rating: "adult", tags: ["a"] }), "card", { extras: false });
    expect(r.specLosses).toStrictEqual([]);
    expect(r.changes.some((c) => c.kind === "info" && c.path === "/data/tags")).toBe(true);
  });

  test("V3X step 10: items that are not objects, or lack a string type, uri, name or ext, are skipped; an assets that is no list is dropped", () => {
    same(card({ assets: [] }));
    same(card({ assets: "x" }));
    same(card({ assets: null }));
    same(card({ assets: [1, null, "s", [], { type: "icon" }, asset({ ext: 3 }), asset({ type: null }), asset({ name: "n" })] }));
    same(card({ assets: [{}, {}] }));
  });

  test("V3X step 10: types are copied, inline is written x-risu-asset, and keys with no place are dropped each at its pointer", () => {
    same(card({ assets: [asset({ type: "inline", name: "i" }), asset({ type: "x-risu-asset", name: "j" }), asset({ type: "x_thing", name: "k", uri: "data:text/plain,a" })] }));
    same(card({ assets: [asset({ alt: "a", rating: "general", credit: "c", license: { id: "MIT" }, localizations: {}, extra: 1, later: null })] }));
  });

  test.fails("[§ phase 18 T3] V3X step 10: lang and variant_of go to asset_info for the first asset of a (type, name) pair; later ones are dropped", () => {
    same(card({ assets: [asset({ lang: "fr" }), asset({ lang: "de", variant_of: "main" }), asset({ name: "other", type: "background", variant_of: "x" })] }));
    same(card({ assets: [asset({ name: "a" }), asset({ name: "a", lang: "fr" }), asset({ name: "a", lang: "de", variant_of: "a" })] }));
    same(card({ assets: [asset({ lang: 5, variant_of: ["x"] }), asset({ name: "b", lang: "en" })] }));
    same(card({ assets: [asset({ type: "inline", name: "z", lang: "it" }), asset({ type: "x-risu-asset", name: "z", lang: "es" })] }));
  });

  test.fails("[§ phase 18 T3] V3X step 10: the main icon is written main when 2+ icons, one not a variant, and no other is named main", () => {
    same(card({ assets: [asset({ name: "face" }), asset({ name: "face-fr", lang: "fr", variant_of: "face" })] }));
    same(card({ assets: [asset({ name: "face-fr", lang: "fr", variant_of: "face" }), asset({ name: "face" }), asset({ name: "face-de", lang: "de", variant_of: "face" }), asset({ name: "o", lang: "x", variant_of: "other" })] }));
    same(card({ assets: [asset({ name: "face" }), asset({ name: "other" })] }));
    same(card({ assets: [asset({ name: "face" }), asset({ name: "main", lang: "fr", variant_of: "face" })] }));
    same(card({ assets: [asset({ name: "face" })] }));
    same(card({ assets: [asset({ name: "a", lang: "fr", variant_of: "b" }), asset({ name: "c", lang: "de", variant_of: "b" })] }));
    same(card({ assets: [asset({ name: "face" }), asset({ name: "bg", type: "background" }), asset({ name: "x", lang: "fr", variant_of: "face", uri: 1 })] }));
  });

  // The card V3 and V4 both read with every default filled, so the round trip compares like with like.
  const filled = (data: JsonObject): JsonObject => card({
    creator: "", character_version: "", description: "", personality: "", scenario: "", mes_example: "", system_prompt: "",
    post_history_instructions: "", first_mes: "", creator_notes: "", alternate_greetings: [], group_only_greetings: [], tags: [],
    extensions: {}, ...data,
  });

  test("keep mode: a clamped talkativeness and a floored depth keep their original, so V4 to V3.1 to V4 returns the card", () => {
    const input = filled({ talkativeness: 1.5, depth_prompt: { prompt: "p", depth: -3, role: "user" } });
    const kept = v4AsV3(input, "card", { v4Only: "keep" });
    const ext = (kept.doc.data as JsonObject).extensions as JsonObject;
    expect(ext.talkativeness).toBe(1);
    expect((ext.depth_prompt as JsonObject).depth).toBe(0);
    expect((ext.ccedit as JsonObject).v4).toStrictEqual({ "/data/talkativeness": 1.5, "/data/depth_prompt/depth": -3 });
    const dropped = v4AsV3(input, "card", { v4Only: "drop" });
    expect(((dropped.doc.data as JsonObject).extensions as JsonObject).ccedit).toBeUndefined();
    // The V3 output is the same in both modes, less ccedit's own keys.
    expect(withoutOwn(kept.doc)).toStrictEqual(withoutOwn(dropped.doc));
    expect(liftJson(kept.doc).doc).toStrictEqual(input);
    for (const [talkativeness, depth] of [[-0.5, 2.7], [2, -0.5], [0.5, 3]] as const) {
      const inp = filled({ talkativeness, depth_prompt: { prompt: "p", depth, role: "system" } });
      expect(liftJson(v4AsV3(inp, "card", { v4Only: "keep" }).doc).doc).toStrictEqual(inp);
    }
  });
});

const entry = (extra: JsonObject = {}): JsonObject => ({ keys: ["k"], content: "c", use_regex: false, enabled: true, insertion_order: 0, extensions: {}, ...extra });
const book = (entries: Json[], extra: JsonObject = {}): JsonObject => ({ entries, extensions: {}, ...extra });

describe("V3 export steps 11 to 15, as the reference writes them", () => {
  test("V3X step 11: the book's fields are read by type; localizations and other keys are dropped; entries are checked", () => {
    same(card({ character_book: book([entry()], { name: "n", description: "d", scan_depth: 3, token_budget: 100, recursive_scanning: true }) }));
    same(card({ character_book: { name: 1, description: [], scan_depth: "3", token_budget: null, recursive_scanning: "yes", extensions: "x", entries: [] } }));
    same(card({ character_book: { localizations: { fr: { name: "x" } }, x_other: 1, later: null, entries: [entry()] } }));
    same(card({ character_book: { entries: "nope" } }));
    same(card({ character_book: { entries: [entry(), 1, null, "s", [], entry({ keys: ["b"] })] } }));
    same(card({ character_book: {} }));
    same(card({ character_book: "a string" }));
    same(card({ character_book: [] }));
    same(card({ character_book: null }));
  });

  test("V3X step 12: an entry is rebuilt with V4's defaults; keys with no place and wrong types are dropped", () => {
    same(card({ character_book: book([{}]) }));
    same(card({ character_book: book([{ keys: ["a", 1, null, "b"], content: 5, use_regex: "no", enabled: 0, insertion_order: "1" }]) }));
    same(card({ character_book: book([entry({ id: 7, name: "n", comment: "c", case_sensitive: true, constant: false, priority: 3 })]) }));
    same(card({ character_book: book([entry({ id: "x" }), entry({ id: [1] }), entry({ id: true, name: 1, comment: 2, case_sensitive: "y", constant: 1, priority: "p" })]) }));
    same(card({ character_book: book([entry({ position: "before_char", secondary_keys: ["s"], selective: true, x_app: 1, gone: null })]) }));
    same(card({ character_book: book([entry({ extensions: "not an object" }), entry({ extensions: null })]) }));
    same(card({ character_book: book([entry({ extensions: { a: 1, localizations: { fr: { content: "x" } } } })]) }));
    // Decorators stay in the content as they are.
    same(card({ character_book: book([entry({ content: "@@position before_char\n@@depth 2\n@@unknown x\n\ntext" })]) }));
  });

  test("V3X step 13: an entry's translations are rebuilt from keys, content, name and comment; the rest is dropped", () => {
    same(card({ character_book: book([entry({ localizations: {
      fr: { keys: ["a", 2, null], content: "c", name: "n", comment: "m", additional_keys: ["z"], base_hash: "0123456789abcdef", other: 1 },
      de: "not an object", es: null, it: {}, pt: { keys: "k", content: 5, name: [], comment: {} },
    } })]) }));
    same(card({ character_book: book([entry({ localizations: "x" }), entry({ localizations: [] }), entry({ localizations: {} }), entry({ localizations: null })]) }));
  });

  test("V3X step 13: base_hash is a fingerprint (info, never kept); additional_keys is kept in keep mode", () => {
    const input = card({ character_book: book([entry({ localizations: { fr: { content: "c", additional_keys: ["z"], base_hash: "0123456789abcdef" } } })]) });
    const kept = v4AsV3(input, "card", { extras: false, v4Only: "keep" });
    const ext = (kept.doc.data as JsonObject).extensions as JsonObject;
    expect((ext.ccedit as JsonObject).v4).toStrictEqual({ "/data/character_book/entries/0/localizations/fr/additional_keys": ["z"] });
    expect(kept.changes.filter((c) => c.step === "down.fingerprints")).toHaveLength(1);
    expect(v4AsV3(input, "card", { extras: false, v4Only: "drop" }).changes.some((c) => c.kind === "loss" && c.path.endsWith("/additional_keys"))).toBe(true);
  });

  test("V3X step 14: the fields with no place are dropped whole, whatever their type", () => {
    same(card({ content_warnings: ["w"], characters_adult: true, appearance: "tall", picture_prompt: "p", voice: { engines: {} } }));
    same(card({ content_warnings: 5, characters_adult: "yes", appearance: [], picture_prompt: {}, voice: "v", scripts: "s", variables: [] }));
    same(card({ content_warnings: null, appearance: null, scripts: null, variables: null }));
  });

  const scripts = [{ find: "/a/g", replace: "b", targets: ["ai_output"], mode: "display" }];

  test("V3X step 14, extras off: scripts and variables are dropped and reported, kept under ccedit.v4 in keep mode", () => {
    same(card({ scripts, variables: { mood: "calm" } }));
    same(card({ scripts: [], variables: {} }));
    const input = card({ scripts, variables: { mood: "calm" } });
    const kept = v4AsV3(input, "card", { extras: false, v4Only: "keep" });
    const ext = (kept.doc.data as JsonObject).extensions as JsonObject;
    expect(ext.regex_scripts).toBeUndefined();
    expect(ext.risuai).toBeUndefined();
    expect((ext.ccedit as JsonObject).v4).toStrictEqual({ "/data/scripts": scripts, "/data/variables": { mood: "calm" } });
    expect(kept.specLosses).toStrictEqual([
      { pointer: "/data/scripts", kind: "dropped", rule: "V3X step 14" },
      { pointer: "/data/variables", kind: "dropped", rule: "V3X step 14" },
    ]);
  });

  test("V3X step 14, extras on: scripts and variables are written in the applications' forms, with no spec loss", () => {
    const input = card({ scripts, variables: { mood: "calm", n: "2" }, appearance: "tall" });
    const before = structuredClone(input);
    for (const v4Only of ["keep", "drop"] as const) {
      const on = v4AsV3(input, "card", { v4Only });
      const off = v4AsV3(input, "card", { extras: false, v4Only });
      const ext = (on.doc.data as JsonObject).extensions as JsonObject;
      expect(ext.regex_scripts).toHaveLength(1);
      expect((ext.risuai as JsonObject).defaultVariables).toBe("mood=calm\nn=2");
      // The rest of the card is the reference's, and the report has only what stays a loss.
      const strip = (r: typeof on): unknown => {
        const d = (withoutOwn(r.doc) as JsonObject).data as JsonObject;
        const { regex_scripts: _s, risuai: _r, ...rest } = d.extensions as JsonObject;
        return { ...d, extensions: rest };
      };
      expect(strip(on)).toStrictEqual(strip(off));
      expect(on.specLosses).toStrictEqual([{ pointer: "/data/appearance", kind: "dropped", rule: "V3X step 14" }]);
      expect(off.specLosses).toStrictEqual([
        { pointer: "/data/appearance", kind: "dropped", rule: "V3X step 14" },
        { pointer: "/data/scripts", kind: "dropped", rule: "V3X step 14" },
        { pointer: "/data/variables", kind: "dropped", rule: "V3X step 14" },
      ]);
    }
    expect(input).toStrictEqual(before);
  });

  const lang = (data: JsonObject): unknown => v4AsV3(card(data), "card", { extras: false }).doc.spec_version;

  test("V3X step 15: {{lang}} in any ASCII case, in a macro text of the card as written, makes it 3.1; else 3.0", () => {
    expect(lang({})).toBe("3.0");
    for (const k of ["description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions", "first_mes"]) {
      expect(lang({ [k]: "a {{Lang}} b" }), k).toBe("3.1");
      same(card({ [k]: "a {{LANG}} b" }));
    }
    expect(lang({ alternate_greetings: ["x", "{{lang}}"] })).toBe("3.1");
    expect(lang({ group_only_greetings: ["{{ lang }}"] })).toBe("3.0");
    expect(lang({ group_only_greetings: ["{{upper::{{lang}}}}"] })).toBe("3.1");
    expect(lang({ depth_prompt: { prompt: "{{lang}}" } })).toBe("3.1");
    expect(lang({ character_book: book([entry({ content: "{{lang}}" })]) })).toBe("3.1");
    expect(lang({ language: "en", localizations: { fr: { description: "{{lang}}" } } })).toBe("3.1");
    same(card({ language: "en", localizations: { fr: { first_mes: "{{lang}}", alternate_greetings: ["{{lang}}"], depth_prompt: { prompt: "{{lang}}" } } } }));
    same(card({ character_book: book([entry({ content: "{{lang}}", localizations: { fr: { content: "{{lang}}" } } })]) }));
    // The macro is not changed.
    expect((v4AsV3(card({ description: "{{Lang}}" }), "card", { extras: false }).doc.data as JsonObject).description).toBe("{{Lang}}");
  });

  test("V3X step 15: a text that is not a macro text, or not written, doesn't count", () => {
    expect(lang({ name: "{{lang}}", nickname: "{{lang}}", creator: "{{lang}}", creator_notes: "{{lang}}", tags: ["{{lang}}"] })).toBe("3.0");
    expect(lang({ character_book: book([entry({ name: "{{lang}}", comment: "{{lang}}", keys: ["{{lang}}"] })]) })).toBe("3.0");
    expect(lang({ appearance: "{{lang}}", voice: { x: "{{lang}}" }, extensions: { x: "{{lang}}" } })).toBe("3.0");
    // Scripts and variables are left out with extras off, and are not macro texts with extras on.
    expect(lang({ scripts: [{ find: "{{lang}}", replace: "{{lang}}", targets: ["ai_output"], mode: "display" }], variables: { a: "{{lang}}" } })).toBe("3.0");
    expect(v4AsV3(card({ scripts: [{ find: "{{lang}}", replace: "x", targets: ["ai_output"], mode: "display" }] }), "card").doc.spec_version).toBe("3.0");
    // A text of the wrong type is not written, so it doesn't count.
    expect(lang({ description: ["{{lang}}"] })).toBe("3.0");
    same(card({ appearance: "{{lang}}", character_book: book([entry({ name: "{{lang}}" })]) }));
  });

  test("V3X step 15: a 3.1 key, or a locale on an entry, makes it 3.1", () => {
    expect(lang({ narration: { person: "second" } })).toBe("3.1");
    expect(lang({ talkativeness: 0.5, depth_prompt: { prompt: "p" } })).toBe("3.0");
    expect(lang({ character_book: book([entry({ localizations: { fr: {} } })]) })).toBe("3.1");
    expect(lang({ character_book: book([entry({ extensions: { localizations: {} } })]) })).toBe("3.0");
  });
});

describe("V3X step 14, extras on: what is not written is still a spec loss", () => {
  const ok = { find: "/a/g", replace: "b", targets: ["ai_output"], mode: "display" };
  const losses = (data: JsonObject): unknown => v4AsV3(card(data), "card").specLosses;
  const dropped = (...p: string[]): unknown => p.map((pointer) => ({ pointer, kind: "dropped", rule: "V3X step 14" }));

  test("a script the form can't carry is reported at its index; written ones are not", () => {
    expect(losses({ scripts: [ok, { nonsense: true }, ok] })).toStrictEqual(dropped("/data/scripts/1"));
    expect(losses({ scripts: [{ nonsense: true }] })).toStrictEqual(dropped("/data/scripts"));
    expect(losses({ scripts: [ok] })).toStrictEqual([]);
  });
  test("an empty or non-list scripts is reported whole, as the reference does", () => {
    for (const scripts of [[], "s", {}, 3]) {
      expect(losses({ scripts: scripts as Json })).toStrictEqual(dropped("/data/scripts"));
      expect(exportV3(structuredClone(card({ scripts: scripts as Json })) as never).losses.map((l: { pointer: string }) => l.pointer)).toStrictEqual(["/data/scripts"]);
    }
  });
  test("a script is not written when extensions.regex_scripts is not a list: reported whole", () => {
    expect(losses({ scripts: [ok, ok], extensions: { regex_scripts: "x" } })).toStrictEqual(dropped("/data/scripts"));
  });
  test("a variable RisuAI's form can't fit is reported by name; the ones written are not", () => {
    expect(losses({ variables: { a: "1", b: 2, "c=d": "x" } })).toStrictEqual(dropped("/data/variables/b", "/data/variables/c=d"));
    expect(losses({ variables: { b: 2 } })).toStrictEqual(dropped("/data/variables"));
    expect(losses({ variables: { a: "1" } })).toStrictEqual([]);
  });
  test("an empty, non-object, or unplaceable variables is reported whole", () => {
    for (const variables of [{}, [], "v", 4]) expect(losses({ variables: variables as Json })).toStrictEqual(dropped("/data/variables"));
    expect(losses({ variables: { a: "1" }, extensions: { risuai: "x" } })).toStrictEqual(dropped("/data/variables"));
    expect(losses({ variables: { a: "1" }, extensions: { risuai: { defaultVariables: 5 } } })).toStrictEqual(dropped("/data/variables"));
  });
  test("each reported pointer is inside a value the reference reports", () => {
    for (const data of [{ scripts: [ok, { nonsense: true }] }, { variables: { a: "1", b: 2 } }]) {
      const ref = new Set(exportV3(structuredClone(card(data)) as never).losses.map((l: { pointer: string }) => l.pointer));
      for (const l of losses(data) as { pointer: string }[]) {
        const whole = l.pointer.split("/").slice(0, 3).join("/");
        expect(ref.has(whole), l.pointer).toBe(true);
      }
    }
  });
  test("null variables is absent (Convention 1): a kept defaultVariables the lift derived is removed, as for absent variables", () => {
    const input = card({ variables: null, extensions: { risuai: { defaultVariables: "a=1" }, ccedit: { derived: ["variables"] } } });
    const r = v4AsV3(input, "card");
    expect(((r.doc.data as JsonObject).extensions as JsonObject).risuai).toBeUndefined();
    expect(r.specLosses).toStrictEqual([]);
    expect(r.changes.some((c) => c.step === "down.variables" && c.path === "/data/variables")).toBe(true);
    // The same card with the variables absent gives the same result.
    const { variables: _v, ...rest } = input.data as JsonObject;
    expect(v4AsV3({ ...input, data: rest }, "card").doc).toStrictEqual(r.doc);
  });
});
