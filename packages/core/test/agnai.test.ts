// Agnai's own files (phase 7 §3). A native character is read as the reference's app reader reads it
// (character-card-specs references/app-readers.md, AGNAI steps 1–12); fixtures/spec/apps/agnai is run case by case in
// spec-apps.test.ts. The textgen export and the memory book file are formats the reference does not read.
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
const NOT_LOADED = "[Character not fully loaded]";
const infoAt = (changes: { kind: string; path: string; message: string }[], path: string) => changes.filter((c) => c.kind === "info" && c.path === path);

describe("detect", () => {
  test.each([
    ["character-wpp.json", "card", "agnai-character"], ["character-sbf.json", "card", "agnai-character"],
    ["character-boostyle.json", "card", "agnai-character"], ["character-attributes.json", "card", "agnai-character"],
    ["character-text.json", "card", "agnai-character"], ["textgen.json", "card", "agnai-textgen"], ["memory-book.json", "lorebook", "agnai-memory"],
  ])("%s", (name, kind, form) => {
    expect(detect(fixture(name))).toEqual({ kind, form, specVersion: null });
  });
});

describe("personaText (AGNAI step 3): as Agnai's formatCharacter", () => {
  test.each([
    ["wpp", '[character("Ash") {\nspecies("fox" + "spirit")\nmind("curious" + "kind")\nlikes("tea" + "lanterns")\n}]'],
    ["sbf", '[ character: "Ash"; species: "fox", "spirit"; mind: "curious", "kind"; likes: "tea", "lanterns" ]'],
    ["boostyle", "Ash + fox + spirit + curious + kind + tea + lanterns"],
    ["attributes", "Name: Ash\nspecies: fox, spirit\nmind: curious, kind\nlikes: tea, lanterns"],
  ])("%s", (kind, text) => {
    expect(personaText("Ash", { kind, attributes: ATTRS })).toBe(text);
  });
  test("text: the first item when it is text, else empty", () => {
    expect(personaText("Ash", { kind: "text", attributes: { text: ["One.", "Two."] } })).toBe("One.");
    expect(personaText("Ash", { kind: "text", attributes: {} })).toBe("");
    expect(personaText("Ash", { kind: "text", attributes: { text: [null, "x"] } })).toBe("");
    expect(personaText("Ash", { kind: "text" })).toBe("");
  });
  test("empty attributes, or attributes that aren't an object, give Agnai's empty output", () => {
    expect(personaText("Ash", { kind: "wpp", attributes: {} })).toBe('[character("Ash") {\n\n}]');
    expect(personaText("Ash", { kind: "wpp", attributes: [] })).toBe('[character("Ash") {\n\n}]');
    expect(personaText("Ash", { kind: "sbf", attributes: {} })).toBe('[ character: "Ash";  ]');
    expect(personaText("Ash", { kind: "boostyle", attributes: {} })).toBe("Ash");
    expect(personaText("Ash", { kind: "attributes", attributes: {} })).toBe("Name: Ash\n");
  });
  test("values that aren't text are left out; a value that isn't a list is empty", () => {
    expect(personaText("Ash", { kind: "sbf", attributes: { a: ["x", 1], b: "no" } })).toBe('[ character: "Ash"; a: "x"; b:  ]');
  });
  test("no kind, or a persona that isn't an object: Agnai's placeholder; another kind: empty", () => {
    for (const p of [{ kind: "", attributes: ATTRS }, { kind: 0 }, { attributes: ATTRS }, "A fox.", null]) expect(personaText("Ash", p)).toBe(NOT_LOADED);
    expect(personaText("Ash", { kind: "plist", attributes: ATTRS })).toBe("");
  });
});

describe("native character, field by field", () => {
  test("the V3 card Agnai's Tavern export writes; dropped fields kept; ccedit's extras where V4 has a field", () => {
    const rec = new Recorder();
    const v3 = agnaiCharacterAsV3(fixture("character-wpp.json"), rec);
    expect(v3.spec).toBe("chara_card_v3");
    const data = dataOf(v3);
    expect(data).toMatchObject({
      name: "Ash",
      description: '[character("Ash") {\nspecies("fox" + "spirit")\nmind("curious" + "kind")\nlikes("tea" + "lanterns")\n}]',
      personality: "",
      creator_notes: "A fox spirit who keeps the lantern shrine. Made for the ccedit fixtures.",
      first_mes: "*The lantern flickers.* Welcome, {{user}}.",
      alternate_greetings: ["Oh! A visitor.", "You came back."],
      scenario: "{{user}} climbs to the shrine at dusk.",
      mes_example: "<START>\n{{user}}: Who are you?\n{{char}}: Ash, keeper of the lantern.",
      tags: ["fantasy", "fox"], creator: "ccedit fixtures", character_version: "1.2",
      system_prompt: "Write as {{char}}.", post_history_instructions: "Stay in character.",
      group_only_greetings: [],
      appearance: "A small grey fox with a lantern tail.",
      language: "en-US",
      assets: [{ type: "icon", uri: fixture("character-wpp.json").avatar!, name: "main", ext: "png" }],
    });
    expect(extOf(data).depth_prompt).toEqual({ depth: 4, prompt: "{{char}} speaks softly." });
    expect(extOf(data).talkativeness).toBe("0.5");
    expect(agnaiOf(data)).toEqual({
      voice: { service: "webspeechsynthesis", voiceId: "en-GB" }, persona: { kind: "wpp", attributes: ATTRS },
      appearance: "A small grey fox with a lantern tail.",
    });
    // Step 12: the fields Agnai's export leaves out, and its bookkeeping; the avatar, now the icon, is not kept twice.
    expect(keptOf(data)).toEqual({
      "/_id": "ch-ash", "/userId": "u-1", "/culture": "en-us", "/voiceDisabled": false, "/imageSettings": { type: "sd", prefix: "fox" },
      "/prefill": "", "/createdAt": "2026-01-02T03:04:05.000Z", "/updatedAt": "2026-01-02T03:04:05.000Z", "/favorite": true,
    });
    expect(rec.changes.filter((c) => c.kind === "loss").map((c) => [c.path, c.specRef])).toEqual(
      ["selectiveLogic", "probability", "useProbability", "excludeRecursion"].map((k) => [`/data/character_book/entries/1/extensions/ccedit/original/~1${k}`, "references/app-readers.md, AGNAI step 8"])
        .concat(["culture", "voiceDisabled", "imageSettings", "prefill"].map((k) => [`/data/extensions/ccedit/original/~1${k}`, "references/app-readers.md, AGNAI step 12"])));
    expect(infoAt(rec.changes, "/data/extensions/ccedit/original").map((c) => c.message)).toEqual([
      "Agnai's bookkeeping fields are not part of the card; they are kept in extensions.ccedit.original: _id, userId, createdAt, updatedAt, favorite.",
    ]);
  });
  test("extras off: the reference's card, the avatar and culture kept, no appearance, language or icon", () => {
    const data = dataOf(agnaiCharacterAsV3(fixture("character-wpp.json"), new Recorder(), false));
    expect(["appearance", "language", "assets"].filter((k) => k in data)).toEqual([]);
    expect(keptOf(data)).toMatchObject({ "/avatar": fixture("character-wpp.json").avatar!, "/culture": "en-us" });
  });
  test("the character book (steps 7 and 8): nativeToCharacterBook's mapping, other fields kept; with extras, SillyTavern's settings in extensions", () => {
    const book = dataOf(agnaiCharacterAsV3(fixture("character-wpp.json"), new Recorder())).character_book as JsonObject;
    expect(book).toEqual({
      name: "Lantern Shrine", description: "Places around the shrine.", scan_depth: 50, token_budget: 500, recursive_scanning: false,
      extensions: { ccedit: { original: { "/_id": "mb-ash", "/kind": "memory", "/userId": "u-1" } } },
      entries: [
        { extensions: {}, name: "The Shrine", content: "The shrine sits above the village. <BOT> tends its lantern.", keys: ["shrine", "lantern"], priority: 10, insertion_order: 5, enabled: true, use_regex: false },
        {
          extensions: {
            selectiveLogic: 2, probability: 40, useProbability: true, exclude_recursion: true,
            ccedit: { original: { "/selectiveLogic": 2, "/probability": 40, "/useProbability": true, "/excludeRecursion": true } },
          },
          name: "Village", comment: "The village below", content: "The village trades in lamp oil.", keys: ["village"], priority: 0, insertion_order: 3,
          enabled: true, id: 7, secondary_keys: ["market"], selective: true, constant: false, position: "after_char", use_regex: false,
        },
        { extensions: {}, name: "Old Road", content: "Nobody walks the old road after dark.", keys: ["road"], priority: 0, insertion_order: 1, enabled: false, use_regex: false },
      ],
    });
  });
  test("the lifted card: valid V4, depth_prompt in its field, the picture an embedded main icon", () => {
    const lifted = liftFile(bytesOf("character-wpp.json"), "character-wpp.json");
    expect(lifted.report.form).toBe("agnai-character");
    expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
    const data = dataOf(lifted.doc);
    expect(data.depth_prompt).toEqual({ depth: 4, prompt: "{{char}} speaks softly." });
    expect(data.talkativeness).toBe(0.5);
    expect(data.assets).toEqual([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
    expect([...lifted.binaries.assets.keys()]).toEqual(["embeded://assets/icon/images/main.png"]);
    expect(lifted.binaries.assets.get("embeded://assets/icon/images/main.png")).toEqual(PNG);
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
  const AVATAR = "/data/extensions/ccedit/original/~1avatar";
  const notFetched = (avatar: string) =>
    `The character's picture (${avatar}) was not downloaded (ccedit makes no network requests); its address is kept in extensions.ccedit.original.`;
  test.each([
    ["character-boostyle.json", "https://example.invalid/ash.png"],
    ["character-attributes.json", "http://example.invalid/ash.webp"],
    ["character-sbf.json", "/assets/ch-sbf.png"],
  ])("%s: an info change, the address kept, no asset", (name, avatar) => {
    const { doc, report } = liftJson(fixture(name));
    expect(dataOf(doc).assets).toBeUndefined();
    expect(keptOf(dataOf(doc))["/avatar"]).toBe(avatar);
    expect(infoAt(report.changes, AVATAR)).toMatchObject([{ step: "agnai-character", message: notFetched(avatar) }]);
  });
  test.each([
    ["data:image/png;base64,***", /isn't valid base64/],
    ["data:text/plain;base64,aGVsbG8=", /isn't a picture \(text\/plain\)/],
    ["data:image/svg+xml,%3Csvg%3E", /non-base64 data: URI/],
  ])("a data: URI %s that can't be the icon is kept, with an info change", (avatar, message) => {
    const { doc, report } = liftJson({ kind: "character", name: "A", avatar });
    expect(dataOf(doc).assets).toBeUndefined();
    expect(keptOf(dataOf(doc))["/avatar"]).toBe(avatar);
    expect(infoAt(report.changes, AVATAR).map((c) => c.message)).toEqual([expect.stringMatching(message)]);
    const lifted = liftFile(new TextEncoder().encode(JSON.stringify({ kind: "character", name: "A", avatar })), "a.json");
    expect([...lifted.binaries.assets.keys()]).toEqual([]);
  });
  test("a JPEG data: picture is a jpg icon; an empty avatar is kept with no change", () => {
    const jpeg = liftFile(new TextEncoder().encode(JSON.stringify({ kind: "character", name: "A", avatar: "data:image/jpeg;base64,AAEC" })), "a.json");
    expect([...jpeg.binaries.assets.keys()]).toEqual(["embeded://assets/icon/images/main.jpg"]);
    const empty = liftJson({ kind: "character", name: "A", avatar: "" });
    expect(keptOf(dataOf(empty.doc))["/avatar"]).toBe("");
    expect(empty.report.changes.some((c) => c.path.includes("avatar"))).toBe(false);
  });
});

describe("the character book's SillyTavern settings (extras)", () => {
  const village = (doc: JsonObject, book: (d: JsonObject) => JsonObject) => (book(dataOf(doc)).entries as JsonObject[])[1]!;
  const inCard = (d: JsonObject) => d.character_book as JsonObject;
  test("extras on: they reach the entry's extensions, so Appendix F reads them as in a memory book file", () => {
    const { doc, report } = liftJson(fixture("character-wpp.json"));
    const fromFile = liftJson(fixture("memory-book.json")).doc;
    const e = village(doc, inCard);
    expect(e.content).toBe("@@position after_char\n@@exclude_keys market\n@@probability 40\n@@no_recursive_search\nThe village trades in lamp oil.");
    expect(e.content).toBe(village(fromFile, (d) => d).content);
    expect(report.changes.filter((c) => c.kind === "judgement").map((c) => [c.step, c.path])).toEqual([["appendix-f.sillytavern-entry", "/data/character_book/entries/1"]]);
    // The originals and losses stay as the reference reports them.
    expect(keptOf(e)).toMatchObject({ "/selectiveLogic": 2, "/probability": 40, "/useProbability": true, "/excludeRecursion": true });
    expect(report.changes.filter((c) => c.kind === "loss" && c.path.startsWith("/data/character_book/entries/1/"))).toHaveLength(4);
  });
  test("extras off: the reference's entry, with no settings in extensions", () => {
    const { doc } = liftJson(fixture("character-wpp.json"), { extras: false });
    const e = village(doc, inCard);
    expect(e.content).toBe("@@position after_char\n@@additional_keys market\nThe village trades in lamp oil.");
    expect(Object.keys(extOf(e)).filter((k) => k !== "ccedit")).toEqual([]);
  });
});

describe("native character: other cases", () => {
  test("no persona, or one with no kind: Agnai's placeholder, an info change", () => {
    for (const raw of [{ kind: "character", name: "A" }, { kind: "character", name: "A", persona: null }, { kind: "character", name: "A", persona: { attributes: {} } }]) {
      const { doc, report } = liftJson(raw);
      expect(dataOf(doc).description).toBe(NOT_LOADED);
      expect(infoAt(report.changes, "/data/description").map((c) => c.message)).toEqual([
        `The character's persona has no kind, so the description is Agnai's placeholder ${NOT_LOADED}, as its export writes it; the persona is kept in extensions.agnai.persona.`,
      ]);
    }
  });
  test("a persona kind Agnai doesn't render: description empty, persona kept", () => {
    const persona = { kind: "plist", attributes: ATTRS };
    const { doc } = liftJson({ kind: "character", name: "A", persona });
    expect(dataOf(doc).description).toBe("");
    expect(agnaiOf(dataOf(doc)).persona).toEqual(persona);
  });
  test("culture (extras): a language tag becomes the language; it is kept either way", () => {
    expect(dataOf(liftJson({ kind: "character", name: "A", culture: "fr-ca" }).doc).language).toBe("fr-CA");
    const bad = liftJson({ kind: "character", name: "A", culture: "not a tag" });
    expect(dataOf(bad.doc).language).toBeUndefined();
    expect(keptOf(dataOf(bad.doc))["/culture"]).toBe("not a tag");
  });
  test("step 9: the character's own extensions are copied, as Agnai's Tavern export writes them", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", extensions: { chub: { id: 9 }, risuai: { x: 1 } } }, rec));
    expect(extOf(data)).toEqual({ chub: { id: 9 }, risuai: { x: 1 }, agnai: {} });
    expect(rec.changes.some((c) => c.kind === "loss")).toBe(false);
  });
  test("step 9: depth_prompt is the insert, and an own one is replaced or removed; agnai is replaced; each kept and reported", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", insert: { depth: 4, prompt: "mine" },
      extensions: { depth_prompt: { depth: 2, prompt: "theirs" }, agnai: { old: true }, chub: 1 } }, rec));
    expect(extOf(data)).toMatchObject({ depth_prompt: { depth: 4, prompt: "mine" }, agnai: {}, chub: 1 });
    expect(keptOf(data)).toEqual({ "/extensions/depth_prompt": { depth: 2, prompt: "theirs" }, "/extensions/agnai": { old: true } });
    expect(rec.changes.filter((c) => c.kind === "loss").map((c) => c.specRef)).toEqual(["references/app-readers.md, AGNAI step 9", "references/app-readers.md, AGNAI step 9"]);
    const removed = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", extensions: { depth_prompt: { depth: 2, prompt: "p" } } }, new Recorder()));
    expect("depth_prompt" in extOf(removed)).toBe(false);
    expect(keptOf(removed)).toEqual({ "/extensions/depth_prompt": { depth: 2, prompt: "p" } });
  });
  test("an own extension equal to the step's value is not reported", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", insert: { depth: 4, prompt: "p" }, extensions: { depth_prompt: { depth: 4, prompt: "p" } } }, rec));
    expect(extOf(data).depth_prompt).toEqual({ depth: 4, prompt: "p" });
    expect(rec.changes.some((c) => c.kind === "loss")).toBe(false);
  });
  test("extensions that aren't an object are kept and reported", () => {
    const data = dataOf(liftJson({ kind: "character", name: "A", extensions: 5 }).doc);
    expect(keptOf(data)["/extensions"]).toBe(5);
  });
  test("an insert that isn't an object is copied as Agnai copies it; the lift keeps it aside", () => {
    const { doc } = liftJson({ kind: "character", name: "A", insert: "x" });
    expect(dataOf(doc).depth_prompt).toBeUndefined();
    expect(keptOf(dataOf(doc))["/data/extensions/depth_prompt"]).toBe("x");
    expect(validate(doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  });
  test("wrong-typed fields get the step's default; kept in extensions.ccedit.original under their pointer (Convention 1)", () => {
    const { doc, report } = liftJson({ kind: "character", name: 7, greeting: ["x"], tags: ["a", 1, null], characterBook: "b" });
    const data = dataOf(doc);
    expect([data.name, data.first_mes, data.tags, data.character_book]).toEqual(["", "", ["a"], undefined]);
    expect(keptOf(data)).toEqual({ "/name": 7, "/greeting": ["x"], "/tags/1": 1, "/characterBook": "b" });
    expect(report.changes.filter((c) => c.kind === "loss").map((c) => c.specRef.replace(/.*step /, ""))).toEqual(["2", "4", "6", "7"]);
  });
  test("a falsy characterBook is no book; false, 0 and \"\" are kept with a loss (phase 11 final review), null is not reported", () => {
    for (const characterBook of [false, 0, ""]) {
      const { doc, report } = liftJson({ kind: "character", name: "A", characterBook });
      expect(dataOf(doc).character_book).toBeUndefined();
      expect(keptOf(dataOf(doc))["/characterBook"]).toBe(characterBook);
      expect(report.changes.filter((c) => c.kind === "loss").map((c) => c.before)).toStrictEqual([characterBook]);
    }
    const { doc, report } = liftJson({ kind: "character", name: "A", characterBook: null });
    expect(dataOf(doc).character_book).toBeUndefined();
    expect(report.changes.some((c) => c.kind === "loss")).toBe(false);
  });
  test("a character book whose entries aren't a list has none; they are kept", () => {
    const { doc } = liftJson({ kind: "character", name: "A", characterBook: { name: "B", entries: "x" } });
    const book = dataOf(doc).character_book as JsonObject;
    expect(book.entries).toEqual([]);
    expect(keptOf(book)["/entries"]).toBe("x");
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
  test("entries that aren't a list: an info change", () => {
    const rec = new Recorder();
    const book = agnaiMemoryAsV2({ kind: "memory", entries: "x" }, rec);
    expect(book.entries).toEqual([]);
    expect(infoAt(rec.changes, "/data/extensions/agnai/entries").map((c) => c.message)).toEqual(["The memory book's entries weren't a list, so the book has none; they are kept in extensions.agnai.entries."]);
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

  /** Native character fields with a V3 card field of their own (AGNAI steps 2, 4, 5 and 6). */
  const CHARACTER: Record<string, string> = {
    name: "name", description: "creator_notes", greeting: "first_mes", alternateGreetings: "alternate_greetings", scenario: "scenario",
    sampleChat: "mes_example", tags: "tags", creator: "creator", characterVersion: "character_version",
    systemPrompt: "system_prompt", postHistoryInstructions: "post_history_instructions",
  };
  const AGNAI = ["voice", "persona", "appearance", "json", "sprite"];
  const SPECIAL = ["kind", "insert", "characterBook", "culture", "avatar", "extensions", ...AGNAI];
  const character = fc.record({
    ...Object.fromEntries(Object.keys(CHARACTER).map((k) => [k, value])),
    persona: fc.oneof(value, fc.constant({ kind: "wpp", attributes: { a: ["b"] } })),
    appearance: value,
    voice: value,
    insert: fc.oneof(value, fc.record({ depth: fc.integer({ min: 0, max: 9 }), prompt: word })),
    characterBook: fc.oneof(value, fc.constant({ name: "B", entries: [{ name: "E", entry: "x", keywords: ["k"] }] })),
    culture: fc.oneof(value, fc.constant("en-us")),
    avatar: fc.oneof(value, fc.constant("data:image/png;base64,AAEC"), fc.constant("https://example.invalid/a.png")),
    extensions: fc.oneof(value, fc.dictionary(fc.stringMatching(/^x_[a-z]{1,4}$/), value, { maxKeys: 3 }), fc.constant({ depth_prompt: { depth: 1, prompt: "theirs" } })),
  }, { requiredKeys: [] });

  test("every key of a native character reaches the V4 card, extensions.agnai or extensions.ccedit.original", () => {
    fc.assert(fc.property(character, fc.dictionary(unknownKey([...Object.keys(CHARACTER), ...SPECIAL]), value, { maxKeys: 3 }), (k, u) => {
      const raw = withUnknown({ kind: "character", ...(k as JsonObject) }, u);
      const data = dataOf(agnaiCharacterAsV3(raw, new Recorder()));
      const agnai = agnaiOf(data);
      const kept = keptOf(data);
      for (const [name, v] of Object.entries(raw)) {
        if (v === null && !AGNAI.includes(name) && name !== "insert") continue; // null is absent (Convention 1)
        const reached = ((): boolean => {
          if (Object.hasOwn(CHARACTER, name)) {
            const field = data[CHARACTER[name]!];
            return deepEqual(field, v) || deepEqual(kept[`/${name}`], v) || (Array.isArray(v) && Array.isArray(field) && v.every((x, i) => field.includes(x) || deepEqual(kept[`/${name}/${i}`], x) || x === null));
          }
          if (AGNAI.includes(name)) return deepEqual(agnai[name], v);
          switch (name) {
            case "kind": return true; // read only to recognise the input
            case "insert": return deepEqual(extOf(data).depth_prompt, v);
            case "characterBook": return v === false || v === 0 || v === "" || typeof data.character_book === "object" || deepEqual(kept["/characterBook"], v);
            case "avatar": return deepEqual(kept["/avatar"], v) || Array.isArray(data.assets);
            case "extensions": {
              if (!isObjectJson(v)) return deepEqual(kept["/extensions"], v);
              return Object.entries(v).every(([key, x]) => deepEqual(extOf(data)[key], x) || deepEqual(kept[`/extensions/${key}`], x));
            }
            default: return deepEqual(kept[`/${name}`], v);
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
            // A value V4 refuses is dropped and kept (CHOICES "Step 3, schema").
            case "name": return v === null || deepEqual(Object.hasOwn(raw, "comment") ? e.name : e.comment, v) ||
              deepEqual(kept[Object.hasOwn(raw, "comment") ? "/name" : "/comment"], v);
            case "comment": return v === null || deepEqual(e.comment, v) || deepEqual(kept["/comment"], v);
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

describe("a __proto__ key stays an own property", () => {
  const proto = (o: unknown) => Object.getOwnPropertyDescriptor(o as JsonObject, "__proto__")?.value;
  test("a memory book file's book and entry (own())", () => {
    const raw = JSON.parse(`{"kind": "memory", "__proto__": {"book": 2}, "entries": [{"name": "E", "entry": "x", "keywords": [], "__proto__": {"entry": 3}}]}`);
    const data = dataOf(liftJson(raw, { extras: false }).doc);
    expect(proto(agnaiOf(data))).toEqual({ book: 2 });
    expect(proto(agnaiOf((data.entries as JsonObject[])[0]!))).toEqual({ entry: 3 });
    expect(({} as Record<string, unknown>).book).toBeUndefined();
  });
  test("a character's, its book's and its entry's: kept in extensions.ccedit.original", () => {
    const raw = JSON.parse(`{"kind": "character", "name": "A", "__proto__": {"top": 1},
      "characterBook": {"__proto__": {"book": 2}, "entries": [{"name": "E", "entry": "x", "keywords": [], "__proto__": {"entry": 3}}]}}`);
    const data = dataOf(liftJson(raw, { extras: false }).doc);
    expect(keptOf(data)["/__proto__"]).toEqual({ top: 1 });
    const book = data.character_book as JsonObject;
    expect(keptOf(book)["/__proto__"]).toEqual({ book: 2 });
    expect(keptOf((book.entries as JsonObject[])[0]!)["/__proto__"]).toEqual({ entry: 3 });
    expect(({} as Record<string, unknown>).top).toBeUndefined();
  });
});
