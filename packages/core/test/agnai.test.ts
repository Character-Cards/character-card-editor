import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { applyGuesses, liftFile } from "../src/lift/file.ts";
import { agnaiCharacterAsV3, agnaiMemoryAsV2, agnaiTextgenAsV3, ENTRY_EXTENSION_NAMES, personaText } from "../src/lift/agnai.ts";
import { Recorder } from "../src/recorder.ts";
import { validate } from "../src/validate/index.ts";
import { deepEqual, isObject as isObjectJson, type Json, type JsonObject } from "../src/json.ts";
import { expectDisjointJudgements } from "./helpers/judgements.ts";

const at = (name: string) => new URL(`../../../fixtures/apps/agnai/${name}`, import.meta.url);
const fixture = (name: string): JsonObject => JSON.parse(readFileSync(at(name), "utf8")) as JsonObject;
const bytesOf = (name: string) => new Uint8Array(readFileSync(at(name)));
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const extOf = (o: JsonObject) => o.extensions as JsonObject;
const agnaiOf = (o: JsonObject) => extOf(o).agnai as JsonObject;
const keptOf = (o: JsonObject) => (((extOf(o).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject);
const PNG = Uint8Array.fromBase64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4kGAAAAOUAXG43JsVAAAAAElFTkSuQmCC");
const ATTRS = { species: ["fox", "spirit"], mind: ["curious", "kind"], likes: ["tea", "lanterns"] };
const FIXTURES = ["character-wpp.json", "character-sbf.json", "character-boostyle.json", "character-attributes.json", "character-text.json", "textgen.json", "memory-book.json"];

describe("detect", () => {
  test.each([
    ["character-wpp.json", "card", "agnai-character"], ["character-sbf.json", "card", "agnai-character"],
    ["character-boostyle.json", "card", "agnai-character"], ["character-attributes.json", "card", "agnai-character"],
    ["character-text.json", "card", "agnai-character"], ["textgen.json", "card", "agnai-textgen"], ["memory-book.json", "lorebook", "agnai-memory"],
  ])("%s", (name, kind, form) => {
    expect(detect(fixture(name))).toEqual({ kind, form, specVersion: null });
  });
});

describe("personaText: as Agnai's formatCharacter", () => {
  test.each([
    ["wpp", '[character("Ash") {\nspecies("fox" + "spirit")\nmind("curious" + "kind")\nlikes("tea" + "lanterns")\n}]'],
    ["sbf", '[ character: "Ash"; species: "fox", "spirit"; mind: "curious", "kind"; likes: "tea", "lanterns" ]'],
    ["boostyle", "Ash + fox + spirit + curious + kind + tea + lanterns"],
    ["attributes", "Name: Ash\nspecies: fox, spirit\nmind: curious, kind\nlikes: tea, lanterns"],
  ])("%s", (kind, text) => {
    expect(personaText("Ash", { kind, attributes: ATTRS })).toEqual({ text, skipped: 0 });
  });
  test("text: the first text attribute, or empty", () => {
    expect(personaText("Ash", { kind: "text", attributes: { text: ["One.", "Two."] } })).toEqual({ text: "One.", skipped: 0 });
    expect(personaText("Ash", { kind: "text", attributes: {} })).toEqual({ text: "", skipped: 0 });
    expect(personaText("Ash", { kind: "text", attributes: { text: [7] } })).toEqual({ text: "", skipped: 0 });
  });
  test("empty attributes give Agnai's empty output", () => {
    expect(personaText("Ash", { kind: "wpp", attributes: {} }).text).toBe('[character("Ash") {\n\n}]');
    expect(personaText("Ash", { kind: "sbf", attributes: {} }).text).toBe('[ character: "Ash";  ]');
    expect(personaText("Ash", { kind: "boostyle", attributes: {} }).text).toBe("Ash");
    expect(personaText("Ash", { kind: "attributes", attributes: {} }).text).toBe("Name: Ash\n");
  });
  test("values that aren't text are skipped and counted; a key whose values aren't a list is dropped", () => {
    expect(personaText("Ash", { kind: "sbf", attributes: { a: ["x", 1], b: "no" } })).toEqual({ text: '[ character: "Ash"; a: "x" ]', skipped: 2 });
  });
  test("unreadable: an unknown kind, attributes that aren't an object, a persona that isn't an object", () => {
    expect(personaText("Ash", { kind: "plist", attributes: ATTRS }).text).toBeNull();
    expect(personaText("Ash", { kind: "wpp", attributes: [] }).text).toBeNull();
    expect(personaText("Ash", { kind: "text" }).text).toBeNull();
    expect(personaText("Ash", "A fox.").text).toBeNull();
  });
});

describe("native character, field by field", () => {
  test("the V3 card Agnai's Tavern export writes", () => {
    const rec = new Recorder();
    const v3 = agnaiCharacterAsV3(fixture("character-wpp.json"), rec);
    expect(v3.spec).toBe("chara_card_v3");
    const data = dataOf(v3);
    expect(data).toMatchObject({
      name: "Ash",
      description: '[character("Ash") {\nspecies("fox" + "spirit")\nmind("curious" + "kind")\nlikes("tea" + "lanterns")\n}]',
      creator_notes: "A fox spirit who keeps the lantern shrine. Made for the ccedit fixtures.",
      first_mes: "*The lantern flickers.* Welcome, {{user}}.",
      alternate_greetings: ["Oh! A visitor.", "You came back."],
      scenario: "{{user}} climbs to the shrine at dusk.",
      mes_example: "<START>\n{{user}}: Who are you?\n{{char}}: Ash, keeper of the lantern.",
      appearance: "A small grey fox with a lantern tail.",
      tags: ["fantasy", "fox"], creator: "ccedit fixtures", character_version: "1.2",
      system_prompt: "Write as {{char}}.", post_history_instructions: "Stay in character.",
      language: "en-US",
      assets: [{ type: "icon", uri: fixture("character-wpp.json").avatar!, name: "main", ext: "png" }],
    });
    expect(extOf(data).depth_prompt).toEqual({ depth: 4, prompt: "{{char}} speaks softly." });
    expect(extOf(data).talkativeness).toBe("0.5");
    expect(agnaiOf(data)).toEqual({
      _id: "ch-ash", kind: "character", userId: "u-1", voice: { service: "webspeechsynthesis", voiceId: "en-GB" }, voiceDisabled: false,
      imageSettings: { type: "sd", prefix: "fox" }, prefill: "",
      createdAt: "2026-01-02T03:04:05.000Z", updatedAt: "2026-01-02T03:04:05.000Z", favorite: true,
      persona: { kind: "wpp", attributes: ATTRS }, culture: "en-us",
    });
    expect(rec.changes.map((c) => [c.step, c.kind, c.path, c.message])).toEqual([
      ["agnai-character", "mechanical", "/data", "Read as an Agnai character"],
      ["agnai-character", "info", "/data/extensions/agnai", "Agnai's fields with no card equivalent are kept in extensions.agnai: _id, kind, userId, voice, voiceDisabled, imageSettings, prefill, createdAt, updatedAt, favorite."],
    ]);
  });
  test("the character book: memory-book mapping, SillyTavern's names in the entry's extensions", () => {
    const book = dataOf(agnaiCharacterAsV3(fixture("character-wpp.json"), new Recorder())).character_book as JsonObject;
    expect(book).toEqual(agnaiMemoryAsV2(fixture("memory-book.json"), new Recorder()));
  });
  test("the lifted card: valid V4, depth_prompt in its field, the picture an embedded main icon", () => {
    const lifted = liftFile(bytesOf("character-wpp.json"), "character-wpp.json");
    expect(lifted.report.form).toBe("agnai-character");
    expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
    const data = dataOf(lifted.doc);
    expect(data.depth_prompt).toEqual({ depth: 4, prompt: "{{char}} speaks softly." });
    expect(data.talkativeness).toBe(0.5);
    expect(data.assets).toEqual([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
    expect(Object.keys(lifted.binaries.assets)).toEqual(["embeded://assets/icon/images/main.png"]);
    expect(lifted.binaries.assets["embeded://assets/icon/images/main.png"]).toEqual(PNG);
    expect(lifted.report.changes.at(-1)).toMatchObject({ step: "agnai-character", kind: "mechanical", path: "/data/assets/0/uri", before: "data:…", after: "embeded://assets/icon/images/main.png" });
    expectDisjointJudgements(lifted.report);
  });
  test("liftJson alone leaves the data: icon as a data: URI", () => {
    const { doc } = liftJson(fixture("character-wpp.json"));
    expect((dataOf(doc).assets as JsonObject[])[0]!.uri).toBe(fixture("character-wpp.json").avatar);
  });
  test.each([
    ["character-sbf.json", '[ character: "Ash"; species: "fox", "spirit"; mind: "curious", "kind"; likes: "tea", "lanterns" ]'],
    ["character-boostyle.json", "Ash + fox + spirit + curious + kind + tea + lanterns"],
    ["character-attributes.json", "Name: Ash\nspecies: fox, spirit\nmind: curious, kind\nlikes: tea, lanterns"],
    ["character-text.json", "Ash is a fox spirit who keeps the lantern shrine."],
  ])("%s: the description is the rendered persona, the persona kept", (name, description) => {
    const { doc } = liftJson(fixture(name));
    expect(dataOf(doc).description).toBe(description);
    expect(agnaiOf(dataOf(doc)).persona).toEqual(fixture(name).persona);
  });
  test("the input is not changed", () => {
    const input = fixture("character-wpp.json");
    const copy = structuredClone(input);
    liftJson(input);
    expect(input).toEqual(copy);
  });
});

describe("pictures: never fetched", () => {
  const notFetched = (avatar: string) =>
    `The character's picture (${avatar}) was not downloaded (ccedit makes no network requests); its address is kept in extensions.agnai.avatar.`;
  test.each([
    ["character-boostyle.json", "https://example.invalid/ash.png"],
    ["character-attributes.json", "http://example.invalid/ash.webp"],
    ["character-sbf.json", "/assets/ch-sbf.png"],
  ])("%s: an info change, the address kept, no asset", (name, avatar) => {
    const { doc, report } = liftJson(fixture(name));
    expect(dataOf(doc).assets).toBeUndefined();
    expect(agnaiOf(dataOf(doc)).avatar).toBe(avatar);
    expect(report.changes.filter((c) => c.path === "/data/extensions/agnai/avatar")).toMatchObject([{ step: "agnai-character", kind: "info", message: notFetched(avatar) }]);
  });
  test("a data: URI that isn't base64 is kept, with an info change", () => {
    const { doc, report } = liftJson({ kind: "character", name: "A", avatar: "data:image/png;base64,***" });
    expect(dataOf(doc).assets).toBeUndefined();
    expect(agnaiOf(dataOf(doc)).avatar).toBe("data:image/png;base64,***");
    expect(report.changes.find((c) => c.path === "/data/extensions/agnai/avatar")?.message).toMatch(/isn't valid base64/);
  });
  test("a JPEG data: picture is a jpg icon; an empty avatar is kept with no change", () => {
    const jpeg = liftFile(new TextEncoder().encode(JSON.stringify({ kind: "character", name: "A", avatar: "data:image/jpeg;base64,AAEC" })), "a.json");
    expect(Object.keys(jpeg.binaries.assets)).toEqual(["embeded://assets/icon/images/main.jpg"]);
    const empty = liftJson({ kind: "character", name: "A", avatar: "" });
    expect(agnaiOf(dataOf(empty.doc)).avatar).toBe("");
    expect(empty.report.changes.some((c) => c.path.includes("avatar"))).toBe(false);
  });
});

describe("native character: other cases", () => {
  test("a persona kind ccedit can't read: description empty, persona kept, a loss", () => {
    const persona = { kind: "plist", attributes: ATTRS };
    const { doc, report } = liftJson({ kind: "character", name: "A", persona });
    expect(dataOf(doc).description).toBe("");
    expect(agnaiOf(dataOf(doc)).persona).toEqual(persona);
    expect(report.changes.find((c) => c.kind === "loss")).toMatchObject({
      step: "agnai-character", path: "/data/description", before: persona, after: "",
      message: 'The character\'s persona is in a form ccedit can\'t read (kind "plist"), so the description is empty; the persona is kept in extensions.agnai.persona.',
    });
  });
  test("skipped attribute values: an info change", () => {
    const { report } = liftJson({ kind: "character", name: "A", persona: { kind: "sbf", attributes: { a: ["x", 1] } } });
    expect(report.changes.find((c) => c.path === "/data/description" && c.kind === "info")?.message).toMatch(/^1 persona attribute value wasn't a list of text/);
  });
  test("culture: a language tag becomes the language; anything else stays in extensions.agnai only", () => {
    expect(dataOf(liftJson({ kind: "character", name: "A", culture: "fr-ca" }).doc).language).toBe("fr-CA");
    const bad = liftJson({ kind: "character", name: "A", culture: "not a tag" });
    expect(dataOf(bad.doc).language).toBeUndefined();
    expect(agnaiOf(dataOf(bad.doc)).culture).toBe("not a tag");
    expect(bad.report.changes.find((c) => c.path === "/data/extensions/agnai/culture")?.kind).toBe("info");
  });
  test("the character's own extensions merge into the card's, as Agnai's Tavern export writes them", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", extensions: { chub: { id: 9 }, risuai: { x: 1 }, depth_prompt: { depth: 2, prompt: "p" } } }, rec));
    expect(extOf(data)).toEqual({ chub: { id: 9 }, risuai: { x: 1 }, depth_prompt: { depth: 2, prompt: "p" }, agnai: { kind: "character" } });
    expect(rec.changes.some((c) => c.path.startsWith("/data/extensions/") && c.message.includes("clashes"))).toBe(false);
    expect(dataOf(liftJson({ kind: "character", name: "A", extensions: { depth_prompt: { depth: 2, prompt: "p" } } }).doc).depth_prompt).toEqual({ depth: 2, prompt: "p" });
  });
  test("a clash with a key the step writes: the step's value wins, the original kept in extensions.agnai.extensions, an info change", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", insert: { depth: 4, prompt: "mine" },
      extensions: { depth_prompt: { depth: 2, prompt: "theirs" }, agnai: { old: true }, chub: 1 } }, rec));
    expect(extOf(data).depth_prompt).toEqual({ depth: 4, prompt: "mine" });
    expect(extOf(data).chub).toBe(1);
    expect(agnaiOf(data)).toEqual({ kind: "character", extensions: { depth_prompt: { depth: 2, prompt: "theirs" }, agnai: { old: true } } });
    expect(rec.changes.filter((c) => c.message.includes("clashes")).map((c) => [c.kind, c.path])).toEqual([
      ["info", "/data/extensions/depth_prompt"], ["info", "/data/extensions/agnai"],
    ]);
  });
  test("extensions that aren't an object are kept in extensions.agnai.extensions", () => {
    expect(agnaiOf(dataOf(liftJson({ kind: "character", name: "A", extensions: 5 }).doc)).extensions).toBe(5);
  });
  test("an insert that isn't an object is kept in extensions.agnai", () => {
    const { doc } = liftJson({ kind: "character", name: "A", insert: "x" });
    expect(dataOf(doc).depth_prompt).toBeUndefined();
    expect(agnaiOf(dataOf(doc)).insert).toBe("x");
  });
  test("wrong-typed fields are losses kept in extensions.ccedit.original (main §11)", () => {
    const { doc, report } = liftJson({ kind: "character", name: 7, greeting: ["x"], tags: ["a", 1], characterBook: "b" });
    const data = dataOf(doc);
    expect([data.name, data.first_mes, data.tags, data.character_book]).toEqual(["", "", ["a"], undefined]);
    expect(keptOf(data)).toMatchObject({ "/data/name": 7, "/data/first_mes": ["x"], "/data/tags": ["a", 1], "/data/character_book": "b" });
    expect(report.changes.filter((c) => c.kind === "loss").map((c) => c.path).sort()).toEqual(["/data/character_book", "/data/first_mes", "/data/name", "/data/tags"]);
  });
});

describe("textgen", () => {
  test("field by field, the other keys in extensions.agnai", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiTextgenAsV3(fixture("textgen.json"), rec));
    expect(data).toEqual({
      name: "Ash", description: "A fox spirit who keeps the lantern shrine.", first_mes: "Welcome, traveller.",
      scenario: "The shrine at dusk.", mes_example: "<START>\nYou: Who are you?\nAsh: The keeper of the lantern.",
      extensions: { agnai: { example_count: 1 } },
    });
    expect(rec.changes.map((c) => [c.step, c.kind, c.message])).toEqual([
      ["agnai-textgen", "mechanical", "Read as an Agnai textgen character"],
      ["agnai-textgen", "info", "The textgen file's fields with no card equivalent are kept in extensions.agnai: example_count."],
    ]);
    const { doc, report } = liftJson(fixture("textgen.json"));
    expect(report.form).toBe("agnai-textgen");
    expect(validate(doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  });
});

describe("memory book", () => {
  test("field by field: V2 names, SillyTavern's in the entry's extensions", () => {
    const rec = new Recorder();
    const book = agnaiMemoryAsV2(fixture("memory-book.json"), rec);
    expect(book).toEqual({
      extensions: { agnai: { _id: "mb-ash", kind: "memory", userId: "u-1" } },
      name: "Lantern Shrine", description: "Places around the shrine.", scan_depth: 50, token_budget: 500, recursive_scanning: false,
      entries: [
        { extensions: {}, comment: "The Shrine", content: "The shrine sits above the village. <BOT> tends its lantern.", keys: ["shrine", "lantern"], priority: 10, insertion_order: 5, enabled: true },
        {
          extensions: { selectiveLogic: 2, probability: 40, useProbability: true, exclude_recursion: true },
          name: "Village", comment: "The village below", content: "The village trades in lamp oil.", keys: ["village"], priority: 0, insertion_order: 3,
          enabled: true, id: 7, secondary_keys: ["market"], selective: true, constant: false, position: "after_char",
        },
        { extensions: {}, comment: "Old Road", content: "Nobody walks the old road after dark.", keys: ["road"], priority: 0, insertion_order: 1, enabled: false },
      ],
    });
    expect(rec.changes.map((c) => [c.step, c.kind, c.path, c.message])).toEqual([["agnai-memory", "mechanical", "/data", "Read as an Agnai memory book"]]);
  });
  test("the lifted book: valid V4, Appendix F decorators as a judgement, rejecting gives the plain conversion", () => {
    const { doc, kind, report } = liftJson(fixture("memory-book.json"));
    expect([kind, report.form]).toEqual(["lorebook", "agnai-memory"]);
    expect(validate(doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    const entries = dataOf(doc).entries as JsonObject[];
    expect(entries.map((e) => [e.id, e.comment, e.enabled, e.insertion_order, e.priority])).toEqual([
      [0, "The Shrine", true, 5, 10], [7, "The village below", true, 3, 0], [2, "Old Road", false, 1, 0],
    ]);
    expect(entries[0]!.content).toBe("The shrine sits above the village. {{char}} tends its lantern.");
    expect(entries[1]!.content).toBe("@@position after_char\n@@exclude_keys market\n@@probability 40\n@@no_recursive_search\nThe village trades in lamp oil.");
    expect(report.changes[0]).toMatchObject({ step: "agnai-memory", kind: "mechanical", message: "Read as an Agnai memory book" });
    expect(report.changes.filter((c) => c.kind === "judgement").map((c) => [c.step, c.path])).toEqual([["appendix-f.sillytavern-entry", "/data/entries/1"]]);
    const plain = applyGuesses(doc, report, "reject");
    // selectiveLogic 2 and the probability are §13.4 steps 5 and 6 now; only exclude_recursion is Appendix F's.
    expect((dataOf(plain).entries as JsonObject[])[1]!.content).toBe("@@position after_char\n@@exclude_keys market\n@@probability 40\nThe village trades in lamp oil.");
  });
  test("the book's own extensions are kept; its own extensions.agnai object is merged, anything else kept aside", () => {
    const merged = agnaiMemoryAsV2({ kind: "memory", entries: [], extensions: { st: 1, agnai: { mine: 2, kind: "old" } } }, new Recorder());
    expect(merged.extensions).toEqual({ st: 1, agnai: { mine: 2, kind: "memory" }, ccedit: { original: { "/extensions/agnai/kind": "old" } } });
    const rec = new Recorder();
    const replaced = agnaiMemoryAsV2({ kind: "memory", entries: [], extensions: { agnai: "x" } }, rec);
    expect(replaced.extensions).toEqual({ agnai: { kind: "memory" }, ccedit: { original: { "/extensions/agnai": "x" } } });
    expect(rec.changes.find((c) => c.kind === "loss")).toMatchObject({ step: "agnai-memory", path: "/data/extensions/agnai", before: "x" });
    expect(agnaiMemoryAsV2({ kind: "memory", entries: [], extensions: 5 }, new Recorder()).extensions).toEqual({ agnai: { kind: "memory", extensions: 5 } });
  });
  test("an entry that isn't an object is left for the book step (a loss, kept)", () => {
    const { doc, report } = liftJson({ kind: "memory", entries: ["bad", { name: "A", entry: "x", keywords: [] }] });
    expect((dataOf(doc).entries as JsonObject[]).map((e) => e.comment)).toEqual(["A"]);
    expect(keptOf(dataOf(doc))).toEqual({ "/entries/0": "bad" });
    expect(report.changes.some((c) => c.kind === "loss" && c.path === "/data/entries")).toBe(true);
  });
  test("a character book whose entries aren't a list keeps them in extensions.agnai", () => {
    const { doc } = liftJson({ kind: "character", name: "A", characterBook: { name: "B", entries: "x" } });
    const book = dataOf(doc).character_book as JsonObject;
    expect(book.entries).toEqual([]);
    expect(agnaiOf(book).entries).toBe("x");
  });
});

describe("every fixture validates", () => {
  test.each(FIXTURES)("%s", (name) => {
    const lifted = liftFile(bytesOf(name), name);
    expect(validate(lifted.doc, lifted.kind).filter((d) => d.severity === "error")).toEqual([]);
  });
});

describe("nothing lost (property)", () => {
  const word = fc.stringMatching(/^[a-z]{0,8}$/);
  const value = fc.oneof(fc.boolean(), fc.integer(), word, fc.constant(null), fc.array(word, { maxLength: 2 }));
  /** A key no reader here maps, with no prototype tricks (own() keeps those apart, tested in proto-keys). */
  const unknownKey = (known: readonly string[]) =>
    fc.stringMatching(/^[a-zA-Z_][a-zA-Z0-9_]{0,8}$/).filter((k) => !known.includes(k) && k !== "__proto__");
  const withUnknown = (k: JsonObject, u: Record<string, Json>): JsonObject => {
    const raw: JsonObject = { ...k };
    for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
    return raw;
  };
  /** A V4 text field that reached the card, or a wrong-typed value kept under its V3 pointer, or null (absent, §2.3). */
  const reachedField = (data: JsonObject, field: string, v: Json): boolean =>
    v === null || deepEqual(data[field], v) || deepEqual(keptOf(data)[`/data/${field}`], v);

  const CHARACTER: Record<string, string> = {
    name: "name", description: "creator_notes", greeting: "first_mes", alternateGreetings: "alternate_greetings", scenario: "scenario",
    sampleChat: "mes_example", appearance: "appearance", tags: "tags", creator: "creator", characterVersion: "character_version",
    systemPrompt: "system_prompt", postHistoryInstructions: "post_history_instructions",
  };
  const SPECIAL = ["kind", "persona", "insert", "characterBook", "culture", "avatar", "extensions"];
  const character = fc.record({
    ...Object.fromEntries(Object.keys(CHARACTER).map((k) => [k, value])),
    persona: fc.oneof(value, fc.constant({ kind: "wpp", attributes: { a: ["b"] } })),
    insert: fc.oneof(value, fc.record({ depth: fc.integer({ min: 0, max: 9 }), prompt: word })),
    characterBook: fc.oneof(value, fc.constant({ name: "B", entries: [{ name: "E", entry: "x", keywords: ["k"] }] })),
    culture: fc.oneof(value, fc.constant("en-us")),
    avatar: fc.oneof(value, fc.constant("data:image/png;base64,AAEC"), fc.constant("https://example.invalid/a.png")),
    extensions: fc.oneof(value, fc.dictionary(fc.stringMatching(/^x_[a-z]{1,4}$/), value, { maxKeys: 3 }), fc.constant({ depth_prompt: { depth: 1, prompt: "theirs" } })),
  }, { requiredKeys: [] });

  test("every key of a native character reaches the V4 card or an extensions entry", () => {
    fc.assert(fc.property(character, fc.dictionary(unknownKey([...Object.keys(CHARACTER), ...SPECIAL]), value, { maxKeys: 3 }), (k, u) => {
      const raw = withUnknown({ kind: "character", ...(k as JsonObject) }, u);
      const { doc } = liftJson(raw);
      const data = dataOf(doc);
      const agnai = agnaiOf(data);
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          if (Object.hasOwn(CHARACTER, name)) return reachedField(data, CHARACTER[name]!, v);
          switch (name) {
            case "insert": return deepEqual(data.depth_prompt, v) || deepEqual(agnai.insert, v);
            case "characterBook": return v === null || typeof data.character_book === "object" || deepEqual(keptOf(data)["/data/character_book"], v);
            case "avatar": return deepEqual(agnai.avatar, v) || Array.isArray(data.assets);
            case "extensions": {
              if (!isObjectJson(v)) return deepEqual(agnai.extensions, v);
              const clashed = (agnai.extensions ?? {}) as JsonObject;
              return Object.entries(v).every(([key, x]) => deepEqual(clashed[key], x) || deepEqual(extOf(data)[key], x) || (key === "depth_prompt" && deepEqual(data.depth_prompt, x)));
            }
            default: return deepEqual(agnai[name], v);
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the card: ${JSON.stringify(data)}`);
      }
    }), { numRuns: 300 });
  });

  const TEXTGEN: Record<string, string> = { char_name: "name", char_greeting: "first_mes", world_scenario: "scenario", char_persona: "description", example_dialogue: "mes_example" };
  test("every key of a textgen file reaches the V4 card or extensions.agnai", () => {
    const known = fc.record(Object.fromEntries(Object.keys(TEXTGEN).map((k) => [k, value])), { requiredKeys: [] });
    fc.assert(fc.property(known, fc.dictionary(unknownKey(Object.keys(TEXTGEN)), value, { maxKeys: 3 }), (k, u) => {
      const raw = withUnknown({ char_name: "A", char_greeting: "", ...(k as JsonObject) }, u);
      const data = dataOf(liftJson(raw).doc);
      for (const [name, v] of Object.entries(raw)) {
        const reached = Object.hasOwn(TEXTGEN, name) ? reachedField(data, TEXTGEN[name]!, v) : deepEqual(agnaiOf(data)[name], v);
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the card: ${JSON.stringify(data)}`);
      }
    }), { numRuns: 200 });
  });

  const ENTRY = ["name", "entry", "keywords", "priority", "weight", "enabled", "id", "comment", "secondaryKeys", "constant", "position", "selective", ...Object.keys(ENTRY_EXTENSION_NAMES), "extensions"];
  test("every key of a memory entry reaches the V4 book or an extensions entry", () => {
    const known = fc.record({
      ...Object.fromEntries(ENTRY.filter((k) => k !== "extensions").map((k) => [k, value])),
      position: fc.oneof(value, fc.constantFrom("before_char", "after_char")),
    }, { requiredKeys: [] });
    fc.assert(fc.property(known, fc.dictionary(unknownKey(ENTRY), value, { maxKeys: 3 }), (k, u) => {
      const raw = withUnknown(k as JsonObject, u);
      const { doc, report } = liftJson({ kind: "memory", entries: [raw] });
      const e = (dataOf(doc).entries as JsonObject[])[0]!;
      const ext = extOf(e);
      const kept = keptOf(e);
      const recorded = (step: string) => report.changes.some((c) => c.step === step && c.path.startsWith("/data/entries/0"));
      const v4 = (field: string, v: Json) => v === null || deepEqual(e[field], v) || deepEqual(kept[`/${field}`], v);
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          switch (name) {
            case "name": return v === null || deepEqual(Object.hasOwn(raw, "comment") ? e.name : e.comment, v);
            case "comment": return v === null || deepEqual(e.comment, v);
            case "entry": return typeof v === "string" ? (e.content as string).endsWith(v) : v === null || deepEqual(kept["/content"], v);
            case "keywords": return v4("keys", v);
            case "weight": return v4("insertion_order", v);
            case "priority": case "enabled": case "constant": return v4(name, v);
            case "id": return v4("id", v) || recorded("lorebook.ids");
            case "secondaryKeys": case "selective": return v === null || recorded("lorebook.secondary-keys") || /@@(additional|exclude)_keys/.test(e.content as string);
            case "position": return v === null || v === "" || recorded("lorebook.position");
            default: {
              const where = Object.hasOwn(ENTRY_EXTENSION_NAMES, name) ? ENTRY_EXTENSION_NAMES[name]! : undefined;
              return where !== undefined ? deepEqual(ext[where], v) : deepEqual((ext.agnai as JsonObject)[name], v);
            }
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(e)}`);
      }
    }), { numRuns: 300 });
  });
});

describe("a __proto__ key stays an own property (own())", () => {
  const proto = (o: unknown) => Object.getOwnPropertyDescriptor(o as JsonObject, "__proto__")?.value;
  test("character, book and entry", () => {
    const raw = JSON.parse(`{"kind": "character", "name": "A", "__proto__": {"top": 1},
      "characterBook": {"__proto__": {"book": 2}, "entries": [{"name": "E", "entry": "x", "keywords": [], "__proto__": {"entry": 3}}]}}`);
    const data = dataOf(liftJson(raw, { extras: false }).doc);
    expect(proto(agnaiOf(data))).toEqual({ top: 1 });
    const book = data.character_book as JsonObject;
    expect(proto(agnaiOf(book))).toEqual({ book: 2 });
    expect(proto(agnaiOf((book.entries as JsonObject[])[0]!))).toEqual({ entry: 3 });
    expect(({} as Record<string, unknown>).top).toBeUndefined();
  });
});

describe("fix round 1", () => {
  const infoAt = (changes: { kind: string; path: string; message: string }[], path: string) => changes.filter((c) => c.kind === "info" && c.path === path);
  test("a data: picture that isn't an image is kept, not the icon", () => {
    const avatar = "data:text/plain;base64,aGVsbG8=";
    const { doc, report } = liftJson({ kind: "character", name: "A", avatar });
    expect(dataOf(doc).assets).toBeUndefined();
    expect(agnaiOf(dataOf(doc)).avatar).toBe(avatar);
    expect(infoAt(report.changes, "/data/extensions/agnai/avatar").map((c) => c.message)).toEqual(["The character's avatar isn't a picture (text/plain), so it was kept in extensions.agnai.avatar but not used."]);
    const lifted = liftFile(new TextEncoder().encode(JSON.stringify({ kind: "character", name: "A", avatar })), "a.json");
    expect(Object.keys(lifted.binaries.assets)).toEqual([]);
  });
  test("a data: URI that isn't base64 gets its own info change", () => {
    const avatar = "data:image/svg+xml,%3Csvg%3E";
    const { doc, report } = liftJson({ kind: "character", name: "A", avatar });
    expect(dataOf(doc).assets).toBeUndefined();
    expect(agnaiOf(dataOf(doc)).avatar).toBe(avatar);
    expect(infoAt(report.changes, "/data/extensions/agnai/avatar").map((c) => c.message)).toEqual(["The character's avatar is written as a non-base64 data: URI, so it was kept in extensions.agnai.avatar but not used."]);
  });
  test("no persona: an info change", () => {
    for (const raw of [{ kind: "character", name: "A" }, { kind: "character", name: "A", persona: null }]) {
      const { report } = liftJson(raw);
      expect(infoAt(report.changes, "/data/description").map((c) => c.message)).toEqual(["The character has no persona, so its description is empty."]);
    }
  });
  test("an own extension equal to the step's value is not a clash", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", insert: { depth: 4, prompt: "p" }, extensions: { depth_prompt: { depth: 4, prompt: "p" } } }, rec));
    expect(extOf(data).depth_prompt).toEqual({ depth: 4, prompt: "p" });
    expect(agnaiOf(data).extensions).toBeUndefined();
    expect(rec.changes.some((c) => c.message.includes("clashes"))).toBe(false);
  });
  test("entries that aren't a list: an info change", () => {
    const rec = new Recorder();
    const book = agnaiMemoryAsV2({ kind: "memory", entries: "x" }, rec);
    expect(book.entries).toEqual([]);
    expect(infoAt(rec.changes, "/data/extensions/agnai/entries").map((c) => c.message)).toEqual(["The memory book's entries weren't a list, so the book has none; they are kept in extensions.agnai.entries."]);
  });
});
