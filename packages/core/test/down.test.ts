import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { isObject, v4AsV3, WriteError, type JsonObject } from "../src/index.ts";
import { stForm } from "../src/down/appendix-f.ts";
import { stScript } from "../src/lift/appendix-f-card.ts";

const card = (data: JsonObject): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "A", tags: [], extensions: {}, ...data } });
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const extOf = (doc: JsonObject) => dataOf(doc).extensions as JsonObject;
const keptOf = (doc: JsonObject) => (extOf(doc).ccedit as JsonObject).v4 as JsonObject;

describe("v4AsV3: fields with a 3.1 key", () => {
  test("3.1's fields go back to extensions; language and localizations become extensions.localizations", () => {
    const { doc, changes } = v4AsV3(card({
      rating: "mature", license: { id: "CC-BY-4.0" }, narration: { person: "second" }, depth_prompt: { prompt: "p", depth: 4 },
      talkativeness: 0.5, language: "en-GB", localizations: { fr: { description: "d" } },
    }), "card");
    expect(doc.spec).toBe("chara_card_v3");
    expect(doc.spec_version).toBe("3.1");
    expect(extOf(doc)).toEqual({
      rating: "mature", license: { id: "CC-BY-4.0" }, narration: { person: "second" }, depth_prompt: { prompt: "p", depth: 4, role: "system" },
      talkativeness: 0.5, localizations: { language: "en-GB", locales: { fr: { description: "d" } } },
    });
    expect(changes).toEqual([]);
  });

  test("rating adult adds the nsfw tag, user_pov its tags, unless already there in any case", () => {
    const { doc, changes } = v4AsV3(card({ tags: ["x", "Female POV"], rating: "adult", user_pov: { genders: ["female", "male"] } }), "card");
    expect(dataOf(doc).tags).toEqual(["x", "Female POV", "nsfw", "male pov"]);
    expect(changes.map((c) => [c.step, c.kind, c.path])).toEqual([["down.tags", "info", "/data/tags"]]);
    expect(dataOf(v4AsV3(card({ user_pov: { genders: [] } }), "card").doc).tags).toEqual(["any pov"]);
  });

  test("assets: inline is x-risu-asset; lang and variant_of become asset_info", () => {
    const { doc } = v4AsV3(card({ assets: [
      { type: "inline", uri: "embeded://a.png", name: "a", ext: "png", lang: "fr", variant_of: "b" },
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
    ] }), "card");
    expect(dataOf(doc).assets).toEqual([
      { type: "x-risu-asset", uri: "embeded://a.png", name: "a", ext: "png" },
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
    ]);
    expect(extOf(doc).asset_info).toEqual([{ type: "x-risu-asset", name: "a", lang: "fr", variant_of: "b" }]);
  });

  test("entry translations go to the entry's extensions; additional_keys kept, base_hash left out", () => {
    const { doc, changes } = v4AsV3(card({ character_book: { entries: [
      { id: "e", keys: ["k"], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: {},
        localizations: { fr: { content: "fc", additional_keys: ["x"], base_hash: "0123456789abcdef" } } },
    ], extensions: {} } }), "card");
    const entry = ((dataOf(doc).character_book as JsonObject).entries as JsonObject[])[0]!;
    expect(entry.localizations).toBeUndefined();
    expect(entry.extensions).toEqual({ localizations: { fr: { content: "fc" } } });
    expect(keptOf(doc)).toEqual({ "/data/character_book/entries/0/localizations/fr/additional_keys": ["x"] });
    expect(changes.map((c) => [c.step, c.kind])).toEqual([["down.kept", "info"], ["down.fingerprints", "info"]]);
    expect(doc.spec_version).toBe("3.1");
  });
});

describe("v4AsV3: fields with no place in V3", () => {
  const rich = card({
    content_warnings: ["violence"], characters_adult: true, appearance: "tall", picture_prompt: { positive: "p" }, voice: { gender: "female" },
    assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png", alt: "a face", rating: "general", credit: "me", license: { id: "CC0-1.0" } }],
    character_book: { entries: [], extensions: {}, localizations: { fr: { name: "Livre" } } },
    extensions: { rating: "theirs", other: 1 },
  });
  const pointers = [
    "/data/extensions/rating", "/data/assets/0/alt", "/data/assets/0/rating", "/data/assets/0/credit", "/data/assets/0/license",
    "/data/character_book/localizations", "/data/content_warnings", "/data/characters_adult", "/data/appearance",
    "/data/picture_prompt", "/data/voice",
  ];

  test("keep: under extensions.ccedit.v4 by V4 pointer, each an info change", () => {
    const { doc, changes } = v4AsV3(rich, "card");
    expect(Object.keys(keptOf(doc)).sort()).toEqual([...pointers].sort());
    expect(keptOf(doc)["/data/extensions/rating"]).toBe("theirs");
    expect(keptOf(doc)["/data/voice"]).toEqual({ gender: "female" });
    expect(extOf(doc).other).toBe(1);
    expect(extOf(doc).rating).toBe("general"); // the asset's (V3X step 8); the card's own `extensions.rating` is kept above
    expect(changes.filter((c) => c.step === "down.kept").map((c) => c.path).sort()).toEqual([...pointers].sort());
    expect(changes.every((c) => c.kind === "info")).toBe(true);
    for (const k of ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice"]) expect(dataOf(doc)[k]).toBeUndefined();
  });

  test("drop: left out, each a loss change", () => {
    const { doc, changes } = v4AsV3(rich, "card", { v4Only: "drop" });
    expect(extOf(doc).ccedit).toBeUndefined();
    expect(changes.filter((c) => c.kind === "loss").map((c) => c.path).sort()).toEqual([...pointers].sort());
    expect(changes.some((c) => c.step === "down.kept")).toBe(false);
  });

  test("the input is not changed", () => {
    const before = structuredClone(rich);
    v4AsV3(rich, "card");
    expect(rich).toEqual(before);
  });

  test("locale fingerprints are left out; a meta left empty is written {} (V3X step 5)", () => {
    const { doc, changes } = v4AsV3(card({ localizations: {
      fr: { description: "d", meta: { base_hashes: { description: "0123456789abcdef" } } },
      de: { description: "e", meta: { origin: "author", base_hashes: {} } },
    } }), "card");
    expect((extOf(doc).localizations as JsonObject).locales).toEqual({ fr: { description: "d", meta: {} }, de: { description: "e", meta: { origin: "author" } } });
    expect(changes.map((c) => [c.step, c.path])).toEqual([
      ["down.fingerprints", "/data/localizations/fr/meta/base_hashes"], ["down.fingerprints", "/data/localizations/de/meta/base_hashes"],
    ]);
  });
});

describe("v4AsV3: scripts and variables (Appendix F)", () => {
  const fits = { id: "s1", name: "Tidy", find: "/a(b)/g", replace: "[$&|$1|$$$]", targets: ["user_input", "ai_output"], mode: "display", enabled: false, min_depth: 1, trim: ["x"] };
  const lang = { find: "/a/", replace: "b", targets: ["ai_output"], mode: "save", lang: "fr" };
  const translation = { find: "/a/", replace: "b", targets: ["translation"], mode: "display" };

  test("a script SillyTavern's form carries becomes a regex_scripts item that reads back as itself", () => {
    const form = stForm(fits)!;
    expect(form).toEqual({ id: "s1", scriptName: "Tidy", findRegex: "/a(b)/g", replaceString: "[$0|$1|$$]", placement: [1, 2], disabled: true, markdownOnly: true, minDepth: 1, trimStrings: ["x"] });
    expect(stScript(form)).toEqual({ scripts: [fits] });
  });

  test("scripts ST can't carry exactly are kept; the others are written after the card's own regex_scripts", () => {
    const own = { scriptName: "theirs", findRegex: "/q/", runOnEdit: true, placement: [1] };
    const { doc, changes } = v4AsV3(card({ scripts: [fits, lang, translation, { ...fits, replace: "$&1" }], extensions: { regex_scripts: [own] } }), "card");
    expect(extOf(doc).regex_scripts).toEqual([stForm(fits), own]);
    expect(keptOf(doc)).toEqual({ "/data/scripts/1": lang, "/data/scripts/2": translation, "/data/scripts/3": { ...fits, replace: "$&1" } });
    expect(dataOf(doc).scripts).toBeUndefined();
    expect(changes.filter((c) => c.step === "down.scripts")).toHaveLength(1);
  });

  test("variables become RisuAI's defaultVariables; one that can't be a line is kept", () => {
    const { doc } = v4AsV3(card({ variables: { hp: "10", "a=b": "1", empty: "", mood: "calm" }, extensions: { risuai: { other: true } } }), "card");
    expect(extOf(doc).risuai).toEqual({ other: true, defaultVariables: "hp=10\nmood=calm" });
    expect(keptOf(doc)).toEqual({ "/data/variables/a=b": "1", "/data/variables/empty": "" });
  });

  test("an empty scripts list and an empty variables object are kept, so nothing changes on the way back", () => {
    const { doc } = v4AsV3(card({ scripts: [], variables: {} }), "card");
    expect(keptOf(doc)).toEqual({ "/data/scripts": [], "/data/variables": {} });
    expect(extOf(doc).regex_scripts).toBeUndefined();
  });

  test("an existing defaultVariables is rewritten from the variables; lines for other keys are dropped and named", () => {
    const { doc, changes } = v4AsV3(card({ variables: { hp: "10" }, extensions: { risuai: { defaultVariables: "x=1\nhp=3" } } }), "card");
    expect((extOf(doc).risuai as JsonObject).defaultVariables).toBe("hp=10");
    expect(extOf(doc).ccedit).toBeUndefined();
    const change = changes.find((c) => c.step === "down.variables")!;
    expect(change.kind).toBe("info");
    expect(change.before).toBe("x=1\nhp=3");
    expect(change.after).toBe("hp=10");
    expect(change.message).toContain("x");
  });

  test("a defaultVariables that isn't a string is taken: the variables are kept", () => {
    const { doc } = v4AsV3(card({ variables: { hp: "10" }, extensions: { risuai: { defaultVariables: 5 } } }), "card");
    expect((extOf(doc).risuai as JsonObject).defaultVariables).toBe(5);
    expect(keptOf(doc)).toEqual({ "/data/variables": { hp: "10" } });
  });
});

describe("v4AsV3: label, provenance, lorebooks", () => {
  test("spec_version is 3.0 without 3.1's keys; {{lang}} in a text makes it 3.1", () => {
    expect(v4AsV3(card({ depth_prompt: { prompt: "p", depth: 1 }, talkativeness: 0.5 }), "card").doc.spec_version).toBe("3.0");
    expect(v4AsV3(card({ description: "in {{lang}}" }), "card").doc.spec_version).toBe("3.1");
    expect(v4AsV3(card({ scripts: [{ find: "/a/", replace: "{{lang}}", targets: ["ai_output"], mode: "save" }] }), "card").doc.spec_version).toBe("3.0");
  });

  test("extensions.ccedit (provenance, kept originals) is carried unchanged", () => {
    const own = { source: { sha256: "ab", fileName: "a.png", form: "v3", converter: "0.1.0" }, original: { "/data/x": 1 } };
    const { doc } = v4AsV3(card({ appearance: "tall", extensions: { ccedit: own } }), "card");
    expect(extOf(doc).ccedit).toEqual({ ...own, v4: { "/data/appearance": "tall" } });
  });

  test("a lorebook: lorebook_v3, its own localizations kept, entries as on a card", () => {
    const { doc, changes } = v4AsV3({ spec: "lorebook_v4", spec_version: "4.0", data: {
      name: "B", localizations: { fr: { name: "L" } }, extensions: {},
      entries: [{ id: 1, keys: [], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: {}, localizations: { fr: { content: "x" } } }],
    } }, "lorebook");
    expect(doc).toEqual({ spec: "lorebook_v3", data: {
      name: "B", extensions: { ccedit: { v4: { "/data/localizations": { fr: { name: "L" } } } } },
      entries: [{ id: 1, keys: [], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: { localizations: { fr: { content: "x" } } } }],
    } });
    expect(changes.map((c) => c.path)).toEqual(["/data/localizations"]);
  });

  test("a locale tagged __proto__ survives, on the card and on an entry", () => {
    const loc = JSON.parse('{"__proto__": {"description": "d"}}') as JsonObject;
    const entryLoc = JSON.parse('{"__proto__": {"content": "c", "base_hash": "0123456789abcdef"}}') as JsonObject;
    const { doc } = v4AsV3(card({ localizations: loc, character_book: { entries: [
      { id: "e", keys: [], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: {}, localizations: entryLoc },
    ], extensions: {} } }), "card");
    const locales = (extOf(doc).localizations as JsonObject).locales as JsonObject;
    expect(Object.keys(locales)).toEqual(["__proto__"]);
    expect(Object.getOwnPropertyDescriptor(locales, "__proto__")!.value).toEqual({ description: "d" });
    const entry = ((dataOf(doc).character_book as JsonObject).entries as JsonObject[])[0]!;
    const el = (entry.extensions as JsonObject).localizations as JsonObject;
    expect(Object.getOwnPropertyDescriptor(el, "__proto__")!.value).toEqual({ content: "c" });
  });

  test("an existing extensions.ccedit.v4 is replaced, itself kept under its pointer", () => {
    const prior = { "/data/x": 1 };
    const { doc, changes } = v4AsV3(card({ appearance: "tall", extensions: { ccedit: { v4: prior } } }), "card");
    expect(keptOf(doc)).toEqual({ "/data/extensions/ccedit/v4": prior, "/data/appearance": "tall" });
    expect(changes.map((c) => [c.step, c.kind, c.path]).sort()).toEqual([
      ["down.kept", "info", "/data/appearance"], ["down.kept", "info", "/data/extensions/ccedit/v4"],
    ]);
    const bare = v4AsV3(card({ extensions: { ccedit: { v4: prior } } }), "card", { v4Only: "drop" });
    expect(extOf(bare.doc).ccedit).toEqual({});
    expect(bare.changes.map((c) => [c.kind, c.path])).toEqual([["loss", "/data/extensions/ccedit/v4"]]);
  });

  test("never throws, whatever the document holds, except a card's refusal (V3X step 1: data not an object)", () => {
    fc.assert(fc.property(fc.jsonValue(), fc.jsonValue(), fc.constantFrom("card" as const, "lorebook" as const), (data, extra, kind) => {
      const doc = { spec: "chara_card_v4", data, extra } as JsonObject;
      if (kind === "card" && !isObject(data)) {
        expect(() => v4AsV3(doc, kind)).toThrow(WriteError);
        return;
      }
      const { changes } = v4AsV3(doc, kind);
      expect(changes.every((c) => c.kind === "info" || c.kind === "loss")).toBe(true);
    }));
  });
});
