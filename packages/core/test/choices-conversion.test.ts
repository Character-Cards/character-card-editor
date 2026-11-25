// Phase 11 Task 1: the reading and conversion rows of packages/CHOICES.md (character-card-specs 7344f8e). Each test is
// titled with the row's Area title; the expected card (and, where the row is about a loss, the losses) come from the
// vendored reference library's toV4 on the same input. ccedit runs as the cross-check runs it: extras off, its own
// `ccedit` keys removed. Each also checks that what changed or was dropped is kept under extensions.ccedit.original.
import { describe, expect, test } from "vitest";
import { liftFile, liftJson, readChunks, readText, splitList, textChunk, writeCard, type Json, type JsonObject } from "../src/index.ts";
import { read as refRead, toV4 } from "./helpers/reference.ts";
import { cardChunk, makePng } from "./helpers/png.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const V3_DATA = {
  name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
  system_prompt: "", post_history_instructions: "", tags: [], creator: "", character_version: "",
  alternate_greetings: [], group_only_greetings: [],
};
const v3 = (data: JsonObject = {}, extensions: JsonObject = {}): JsonObject =>
  ({ spec: "chara_card_v3", spec_version: "3.0", data: { ...V3_DATA, extensions, ...data } });
const entry = (fields: JsonObject = {}): JsonObject =>
  ({ keys: ["k"], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: {}, ...fields });
const book = (...entries: Json[]): JsonObject => v3({ character_book: { extensions: {}, entries } });

const lift = (input: JsonObject) => liftJson(structuredClone(input), { extras: false });
/** ccedit's card (own keys removed) and spec losses, and the reference's. */
function both(input: JsonObject) {
  const ours = lift(input);
  const ref = toV4(structuredClone(input));
  return { card: withoutOwn(ours.doc), losses: ours.report.specLosses, refCard: ref.card as Json, refLosses: ref.losses, doc: ours.doc };
}
const at = (v: Json, ...path: (string | number)[]): Json =>
  path.reduce<Json>((o, k) => (o as Record<string | number, Json>)[k as never]!, v);
const originalOf = (holder: Json): JsonObject => at(holder, "extensions", "ccedit", "original") as JsonObject;
const entriesOf = (doc: Json): Json[] => at(doc, "data", "character_book", "entries") as Json[];

describe("CHOICES rows: reading and conversion (phase 11 Task 1)", () => {
  test("Step 4, form", () => {
    for (const key of ["/usr/bin", "//", "/a/x", "/a/i"]) {
      const r = both(book(entry({ keys: [key], use_regex: true })));
      expect(r.card, key).toStrictEqual(r.refCard);
      expect(r.losses, key).toStrictEqual(r.refLosses);
      expect(at(entriesOf(r.card)[0]!, "use_regex"), key).toBe(key === "/a/i");
    }
  });

  test("3.1 keys of the wrong type", () => {
    const ext = {
      narration: 7, rating: "xxx", license: 7, user_pov: { genders: "male", role: "second" }, talkativeness: "abc",
      depth_prompt: 7, localizations: { language: 7, locales: 7 },
    };
    const r = both(v3({}, ext));
    expect(r.card).toStrictEqual(r.refCard);
    expect(r.losses).toStrictEqual(r.refLosses);
    expect(r.losses.map((l) => [l.kind, l.rule])).toStrictEqual(r.losses.map(() => ["dropped", "§13.3"]));
    const kept = originalOf(at(r.doc, "data"));
    expect(kept).toMatchObject({
      "/data/extensions/narration": 7, "/data/extensions/rating": "xxx", "/data/extensions/license": 7,
      "/data/extensions/user_pov/genders": "male", "/data/extensions/talkativeness": "abc",
      "/data/extensions/depth_prompt": 7, "/data/extensions/localizations/language": 7,
      "/data/extensions/localizations/locales": 7,
    });
    // Rating 7 and user_pov 7 too.
    const s = both(v3({}, { rating: 7, user_pov: 7, talkativeness: true }));
    expect(s.card).toStrictEqual(s.refCard);
    expect(s.losses).toStrictEqual(s.refLosses);
  });

  test("`extensions.localizations`", () => {
    for (const lz of [{ language: "en", foo: 1 }, { foo: 1 }, { locales: { de: { name: "D" } }, other: { x: null } }, 5, {}]) {
      const r = both(v3({}, { localizations: lz as Json }));
      expect(r.card, JSON.stringify(lz)).toStrictEqual(r.refCard);
      expect(r.losses, JSON.stringify(lz)).toStrictEqual(r.refLosses);
    }
  });

  test("Step 7, second keys", () => {
    const r = both(book(entry({ extensions: { localizations: {
      de: { content: "x", additional_keys: ["a"], secondary_keys: ["s"] },
      fr: { content: "y", secondary_keys: "s1, s2" },
      it: { content: "z", secondary_keys: [] },
    } } })));
    expect(r.card).toStrictEqual(r.refCard);
    expect(r.losses).toStrictEqual(r.refLosses);
    expect(at(entriesOf(r.card)[0]!, "localizations")).toStrictEqual({
      de: { content: "x", additional_keys: ["a", "s"] }, fr: { content: "y", additional_keys: ["s1", "s2"] }, it: { content: "z", additional_keys: [] },
    });
    // Under selectiveLogic 1-3 they are dropped, reported only when the keys read are not empty, and kept.
    const s = both(book(entry({ extensions: { selectiveLogic: 1, localizations: { de: { secondary_keys: [] }, fr: { secondary_keys: ["x"] } } } })));
    expect(s.card).toStrictEqual(s.refCard);
    expect(s.losses).toStrictEqual(s.refLosses);
    expect(originalOf(entriesOf(s.doc)[0]!)).toMatchObject({ "/extensions/localizations/fr/secondary_keys": ["x"] });
  });

  test("Step 7, a locale", () => {
    const r = both(book(entry({ extensions: { localizations: {
      de: "bad", fr: null, it: { content: "@@depth 2\n\nText <BOT>", name: null, keys: ["a", null], n: { z: null } },
    } } })));
    expect(r.card).toStrictEqual(r.refCard);
    expect(r.losses).toStrictEqual(r.refLosses);
    expect(at(entriesOf(r.card)[0]!, "localizations")).toStrictEqual({
      de: "bad", it: { content: "@@depth 2\n\nText {{char}}", keys: ["a"], n: { z: null } },
    });
    // An empty map becomes an empty localizations.
    const e = both(book(entry({ extensions: { localizations: {} } })));
    expect(e.card).toStrictEqual(e.refCard);
  });

  test("Step 7, an existing `localizations`", () => {
    const old = { fr: { content: "f" }, de: { content: "old", name: "N" } };
    const r = both(book(entry({ localizations: old, extensions: { localizations: { de: { content: "new" } } } })));
    expect(r.card).toStrictEqual(r.refCard);
    expect(r.losses).toStrictEqual(r.refLosses);
    expect(r.losses).toStrictEqual([{ pointer: "/data/character_book/entries/0/localizations", kind: "dropped", rule: "§13.4 step 7" }]);
    expect(originalOf(entriesOf(r.doc)[0]!)).toMatchObject({ "/localizations": old });
    // The same value: nothing is reported.
    const same = both(book(entry({ localizations: { de: { content: "new" } }, extensions: { localizations: { de: { content: "new" } } } })));
    expect(same.card).toStrictEqual(same.refCard);
    expect(same.losses).toStrictEqual([]);
  });

  test("Content", () => {
    for (const content of [
      "@@depth 3  \n   \n@@role user\nText", "@@depth 3\r\n\r\n@@role user \r\nText", "@@depth 3\n", "@@depth \nText",
      "\n@@depth 3\n\n\nText\n", "plain  \n\ntext\r\n",
    ]) {
      const r = both(book(entry({ content })));
      expect(r.card, JSON.stringify(content)).toStrictEqual(r.refCard);
      expect(r.losses, JSON.stringify(content)).toStrictEqual(r.refLosses);
    }
  });

  test("Step 2, `id`", () => {
    const r = both(book(entry({ id: 5.5 }), entry({ id: 5 })));
    expect(r.card).toStrictEqual(r.refCard);
    expect(r.losses).toStrictEqual(r.refLosses);
    expect(entriesOf(r.card).map((e) => at(e, "id"))).toStrictEqual([5, 1]);
    expect(originalOf(entriesOf(r.doc)[0]!)).toMatchObject({ "/id": 5.5 });
  });

  test("Step 2, place", () => {
    // The place counts the null items and the removed non-object ones, so they don't shift the other entries' ids.
    const r = both(book(null, entry(), 5, entry({ id: 1 }), entry()));
    expect(r.card).toStrictEqual(r.refCard);
    expect(entriesOf(r.card).map((e) => at(e, "id"))).toStrictEqual([2, 1, 4]);
  });

  test("Step 9, `@@priority`", () => {
    for (const [content, priority] of [
      ["@@priority 2.5\nText", undefined], ["@@priority 7\n@@@priority 3\n@@priority 9\nText", undefined],
      ["@@priority \t5\nText", undefined], ["@@priority x\n@@priority 4\nText", undefined],
      ["@@priority -3 \nText", 1], ["@@priority 1\nText", 1],
    ] as const) {
      const r = both(book(entry({ content, ...(priority === undefined ? {} : { priority }) })));
      expect(r.card, content).toStrictEqual(r.refCard);
      expect(r.losses, content).toStrictEqual(r.refLosses);
    }
    const r = both(book(entry({ content: "@@priority 7\n@@@priority 3\n@@priority 9\nText", priority: 2 })));
    expect(r.losses).toStrictEqual(r.refLosses);
    expect(originalOf(entriesOf(r.doc)[0]!)).toMatchObject({ "/priority": 2 });
  });

  test("Step 9, `@@end`", () => {
    for (const content of [
      "@@end\n@@@x\n@@end\nText", "@@end\n@@depth 3\nText", "@@depth 3\n@@end\nText", "@@depth 2\n@@@end\nText",
      "@@end\n@@@end\nText", "@@depth 3\n@@end\n@@@depth 1\nText", "@@end",
    ]) {
      const r = both(book(entry({ content })));
      expect(r.card, content).toStrictEqual(r.refCard);
      expect(r.losses, content).toStrictEqual(r.refLosses);
    }
  });

  test("Lists", () => {
    expect(splitList("a,\tb ,")).toStrictEqual(["a", "\tb", ""]);
    expect(splitList(",")).toStrictEqual(["", ""]);
    expect(splitList("   ")).toStrictEqual([]);
    expect(splitList("a\\,b, c\\\\")).toStrictEqual(["a,b", "c\\"]);
    for (const content of ["@@exclude_keys a,\tb ,", "@@exclude_keys ,", "@@exclude_keys   "]) {
      const r = both(book(entry({ content, selective: true, secondary_keys: ["s"], extensions: { selectiveLogic: 2 } })));
      expect(r.card, content).toStrictEqual(r.refCard);
      expect(r.losses, content).toStrictEqual(r.refLosses);
    }
  });

  test("Wrong types", () => {
    // The output side (the reference adopted ccedit's choice); the spec losses come with Task 3.
    const r = both(v3({ alternate_greetings: ["a", 5, null, "b"], group_only_greetings: [{}, "g"], tags: ["t", 5, null, "u"] }));
    expect(r.card).toStrictEqual(r.refCard);
    expect(at(r.card, "data", "alternate_greetings")).toStrictEqual(["a", "", "", "b"]);
    expect(originalOf(at(r.doc, "data"))).toMatchObject({
      // (A null item is read as absent before, as the `null` row says: "" in the greetings, left out of the tags.)
      "/data/alternate_greetings": ["a", 5, "", "b"], "/data/group_only_greetings": [{}, "g"], "/data/tags": ["t", 5, "u"],
    });
  });

  test("Step 1", () => {
    // The output side: wrong-typed use_regex, enabled, insertion_order and keys take their defaults, keys keep strings.
    const r = both(book(entry({ keys: ["a", 5, null], use_regex: "yes", enabled: 0, insertion_order: "3" }), entry({ keys: "x" })));
    expect(r.card).toStrictEqual(r.refCard);
  });

  test("V2", () => {
    for (const group of [5, "x", { a: 1 }]) {
      const input = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "x", group_only_greetings: group } };
      const r = both(input);
      expect(r.card, JSON.stringify(group)).toStrictEqual(r.refCard);
      expect(r.losses, JSON.stringify(group)).toStrictEqual(r.refLosses);
    }
  });

  test("`data` not an object", () => {
    for (const data of [5, ["x"], null, "s"]) {
      const input = { spec: "chara_card_v2", spec_version: "2.0", data } as JsonObject;
      const r = both(input);
      expect(r.card, JSON.stringify(data)).toStrictEqual(r.refCard);
      expect(r.losses, JSON.stringify(data)).toStrictEqual(r.refLosses);
      expect(originalOf(at(r.doc, "data"))).toMatchObject({ "/data": data });
    }
    const r = both({ spec: "chara_card_v3", spec_version: "3.0", data: 5 });
    expect(r.card).toStrictEqual(r.refCard);
    expect(r.losses).toStrictEqual(r.refLosses);
  });

  test("`creator_notes_multilingual`", () => {
    for (const [data, note] of [
      [{ creator_notes_multilingual: { "bad tag!": "x", en: "E", DE: "D", fr: "  ", es: "", it: 5 } }, "keys as they are"],
      [{ language: "en-US", creator_notes: "old", creator_notes_multilingual: { EN: "E", de: "" } }, "the language subtag"],
      [{ language: "en", creator_notes: "old", creator_notes_multilingual: { en: "" } }, "an empty text for the language"],
    ] as const) {
      const r = both(v3(data as JsonObject));
      expect(r.card, note).toStrictEqual(r.refCard);
      expect(r.losses, note).toStrictEqual(r.refLosses);
    }
  });
});

describe("CHOICES row: Writing, PNG chunk (phase 11 Task 1)", () => {
  const chunks = (png: Uint8Array) => readChunks(png).flatMap((c) => {
    const t = readText(c);
    return t ? [t] : [];
  });
  const card = v3({ assets: [
    { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
    { type: "emotion", uri: "__asset:smile.png", name: "smile", ext: "png" },
    { type: "emotion", uri: "__asset:frown.png", name: "frown", ext: "png" },
  ] });
  const files = { "smile.png": new Uint8Array([1, 2, 3]), "frown.png": new Uint8Array([4, 5]) };
  const png = makePng([cardChunk("ccv3", card), ...Object.entries(files).map(([k, v]) => textChunk(`chara-ext-asset_:${k}`, v.toBase64()))]);
  const lifted = liftFile(png, "c.png");

  test.each(["v4+v31", "v31"] as const)("PNG chunk: the V3 companion's __asset: URIs name chunks written with it (%s)", (target) => {
    const written = writeCard(lifted.doc, lifted.binaries, "png", { target });
    const text = chunks(written.bytes);
    const companion = JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64(text.find((t) => t.keyword === "ccv3")!.text))) as JsonObject;
    const uris = (at(companion, "data", "assets") as JsonObject[]).map((a) => a.uri as string).filter((u) => u.startsWith("__asset:"));
    expect(uris).toHaveLength(2);
    const assetChunks = text.filter((t) => t.keyword.startsWith("chara-ext-asset_:"));
    expect(assetChunks.map((t) => `__asset:${t.keyword.slice("chara-ext-asset_:".length)}`)).toStrictEqual(uris);
    // Each source chunk is found again: its bytes, under the name the companion uses.
    expect(assetChunks.map((t) => [...Uint8Array.fromBase64(t.text)])).toStrictEqual(Object.values(files).map((f) => [...f]));
    // Read back, the files are the companion's assets again, and the reference reads the card chunk it should.
    const back = liftFile(written.bytes, "back.png");
    expect(Object.values(back.binaries.assets).map((f) => [...f])).toStrictEqual(Object.values(files).map((f) => [...f]));
    expect(refRead(written.bytes).source).toBe(target === "v31" ? "ccv3" : "ccv4");
  });

  test("PNG chunk: a V4-only PNG has no chara-ext-asset_ chunk (§4.2)", () => {
    const written = writeCard(lifted.doc, lifted.binaries, "png", { target: "v4" });
    expect(chunks(written.bytes).map((t) => t.keyword)).toStrictEqual(["ccv4"]);
  });
});
