import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { unzipSync } from "fflate";
import { readFileSync, readdirSync } from "node:fs";
import {
  liftFile, liftJson, parseRun, readChunks, readText, serializeRun, v4AsV3, validate, withBodyText, withLines, writeCard, type Json, type JsonObject,
  type OutputFormat,
} from "../src/index.ts";
import { ST_SETTINGS } from "../src/lift/appendix-f-entries.ts";
import { makePng } from "./helpers/png.ts";

// Texts without <BOT>/<CHAR>/<USER> (the lift rewrites those), tags without nsfw and point-of-view tags (a 3.1
// reader reads those as a rating and a user_pov), and no fingerprints (V3 has no place for them; dropped by design).
const text = fc.stringMatching(/^[a-z ]{0,6}$/);
// A V3 entry's leading blank lines are not content (card_v4.py v4_entry), so entry texts start with a letter.
const content = fc.stringMatching(/^(?:[a-z][a-z ]{0,5})?$/);
const word = fc.stringMatching(/^[a-z]{1,5}$/).filter((w) => w !== "nsfw");
const maybe = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined });
const defined = (o: Record<string, unknown>): JsonObject =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as JsonObject;

const script = fc.record({
  name: maybe(text),
  find: fc.constantFrom("/a/g", "/b(c)/", "/x/i"),
  replace: fc.constantFrom("y", "[$&]", "$1", "$$", "$`", "$&1"),
  targets: fc.constantFrom(["user_input"], ["ai_output", "lorebook"], ["translation"], ["reasoning"]),
  mode: fc.constantFrom("save", "display", "prompt"),
  enabled: maybe(fc.constant(false)),
  lang: maybe(fc.constant("fr")),
}).map(defined);
const asset = fc.record({
  type: fc.constantFrom("icon", "inline", "emotion"),
  uri: fc.constant("ccdefault:"),
  name: word,
  ext: fc.constant("png"),
  lang: maybe(fc.constant("fr")),
  variant_of: maybe(word),
  alt: maybe(text),
  rating: maybe(fc.constantFrom("general", "adult")),
  credit: maybe(text),
  license: maybe(fc.constant({ id: "CC0-1.0" })),
}).map(defined);
const entry = (i: number) => fc.record({
  id: fc.constant(`e${i}`),
  keys: fc.array(word, { maxLength: 2 }),
  content,
  localizations: maybe(fc.record({ fr: fc.record({ content, additional_keys: maybe(fc.array(word, { maxLength: 2 })) }).map(defined) })),
}).map(defined);
const cardArb = fc.record({
  name: text,
  description: text,
  tags: fc.uniqueArray(word, { maxLength: 3 }),
  alternate_greetings: fc.array(text, { maxLength: 2 }),
  rating: maybe(fc.constantFrom("general", "mature", "adult")),
  user_pov: maybe(fc.record({ genders: fc.subarray(["female", "male", "nonbinary"]) })),
  narration: maybe(fc.record({ person: fc.constantFrom("second", "third") })),
  license: maybe(fc.constant({ id: "CC-BY-4.0" })),
  depth_prompt: maybe(fc.record({ prompt: text, depth: fc.oneof(fc.nat(5), fc.integer({ min: -3, max: -1 }), fc.double({ min: -3, max: 6, noNaN: true, noDefaultInfinity: true }).map((d) => d + 0)), role: maybe(fc.constantFrom("system", "user", "assistant")) }).map(defined)),
  talkativeness: maybe(fc.double({ min: 0, max: 1, noNaN: true })),
  content_warnings: maybe(fc.uniqueArray(fc.constantFrom("violence", "x_custom"), { maxLength: 2 })),
  characters_adult: maybe(fc.boolean()),
  appearance: maybe(text),
  picture_prompt: maybe(fc.record({ positive: text })),
  voice: maybe(fc.record({ gender: fc.constantFrom("female", "male") })),
  language: maybe(fc.constantFrom("en", "de-AT")),
  localizations: maybe(fc.record({ fr: fc.record({ description: text, alternate_greetings: maybe(fc.array(text, { maxLength: 2 })) }).map(defined) })),
  assets: maybe(fc.uniqueArray(asset, { maxLength: 3, selector: (a) => `${String(a.type)}/${String(a.name)}` })),
  scripts: maybe(fc.array(script, { maxLength: 4 })),
  variables: maybe(fc.dictionary(fc.stringMatching(/^[a-z]{1,3}=?$/), fc.stringMatching(/^[a-z]{0,3}$/), { maxKeys: 3 })),
  book: maybe(fc.record({
    name: maybe(text),
    localizations: maybe(fc.constant({ fr: { name: "livre" } })),
    entries: fc.integer({ min: 0, max: 3 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => entry(i)))),
  }).map(defined)),
  extensions: fc.record({ other: maybe(fc.integer()), rating: maybe(fc.constant("their own")) }).map(defined),
}).map(({ book, ...data }) => liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: defined({ ...data, character_book: book }) }).doc);

const POV = new Set(["female pov", "male pov", "any pov", "nsfw"]);
/** An entry's SillyTavern settings that Appendix F.1 reads as decorators, and v4AsV3 writes back from them. */
const ST_KEYS = new Set(ST_SETTINGS.flatMap((s) => s.keys));
/** The V4 card as the round trip must give it back: what V3 makes of extensions (regex_scripts, risuai, an entry's
 * SillyTavern settings and its derived record) and the tags 3.1 needs (nsfw, point-of-view) aside. */
function comparable(doc: JsonObject): JsonObject {
  const data = { ...(doc.data as JsonObject) };
  const { regex_scripts: _r, risuai: _x, ccedit: _c, ...ext } = data.extensions as JsonObject;
  data.extensions = ext;
  data.tags = (data.tags as string[]).filter((t) => !POV.has(t));
  // V3X step 7 writes depth_prompt's defaults out, so a depth or role the card lacked comes back as 4 or system
  // (references/v3-export.md, "Documented differences" 3).
  const dp = data.depth_prompt;
  if (typeof dp === "object" && dp !== null && !Array.isArray(dp)) data.depth_prompt = { prompt: "", depth: 4, role: "system", ...dp };
  // V3X step 8 writes the highest rating of the card and its assets, so a card with none, or a lower one, comes back
  // with it (references/v3-export.md, "Documented differences" 2; reported `changed` at /data/rating).
  const RATINGS = ["general", "mature", "adult"];
  const rated = [data.rating, ...(Array.isArray(data.assets) ? data.assets.map((a) => (a as JsonObject).rating) : [])]
    .filter((r): r is string => typeof r === "string" && RATINGS.includes(r));
  if (rated.length) data.rating = rated.reduce((a, b) => (RATINGS.indexOf(b) > RATINGS.indexOf(a) ? b : a));
  // V3X step 10's main names (difference 10; packages/CHOICES.md, "V3 export, main names"; reported `changed`): of 2+
  // icons exactly one is `main` (the one non-variant, else the first non-variant, else the first; the variants that
  // named it follow, and a variant_of `main` that named no icon is dropped first), and of 2+ backgrounds named `main`
  // the others take the first free `main2`, `main3`, …. The renames are not undone.
  if (Array.isArray(data.assets)) {
    const assets = (data.assets as JsonObject[]).map((a) => ({ ...a }));
    const icons = assets.filter((a) => a.type === "icon");
    const variant = (a: JsonObject) => typeof a.lang === "string" && typeof a.variant_of === "string";
    const rename = (pick: JsonObject) => {
      const old = pick.name;
      for (const a of icons) if (a.variant_of === "main") delete a.variant_of;
      pick.name = "main";
      // Every icon's `variant_of` that was the old name follows, a variant's or not, the renamed icon's own too
      // (RESULT.audit7 E5).
      for (const a of icons) if (a.variant_of === old) a.variant_of = "main";
    };
    const oneMain = (group: JsonObject[]) => {
      const named = group.filter((a) => a.name === "main");
      if (named.length < 2) return;
      const keep = named.find((a) => !variant(a)) ?? named[0]!;
      const used = new Set([...group.map((a) => a.name), ...assets.map((a) => a.variant_of)]);
      let k = 2;
      for (const a of named) {
        if (a === keep) continue;
        while (used.has(`main${k}`)) k++;
        a.name = `main${k}`;
        used.add(a.name);
      }
    };
    if (icons.length >= 2) {
      const mains = icons.filter((a) => !variant(a));
      const main = mains[0];
      if (mains.length === 1 && main && main.name !== "main" && !icons.some((a) => a !== main && a.name === "main")) rename(main);
      if (!icons.some((a) => a.name === "main")) rename(icons.find((a) => !variant(a)) ?? icons[0]!);
      else oneMain(icons);
    }
    oneMain(assets.filter((a) => a.type === "background"));
    data.assets = assets;
  }
  const book = data.character_book as JsonObject | undefined;
  if (book && Array.isArray(book.entries)) {
    data.character_book = { ...book, entries: book.entries.map((e) => {
      const entry = e as JsonObject;
      const own = Object.fromEntries(Object.entries((entry.extensions ?? {}) as JsonObject).filter(([k]) => !ST_KEYS.has(k)));
      if (own.ccedit) {
        const { derived: _d, ...rest } = own.ccedit as JsonObject;
        if (Object.keys(rest).length) own.ccedit = rest;
        else delete own.ccedit;
      }
      return { ...entry, extensions: own };
    }) };
  }
  return { ...doc, data };
}
const json = (bytes: Uint8Array): Json => JSON.parse(new TextDecoder().decode(bytes));

describe("V4 → V3.1 (keep) → upgrade → V4", () => {
  test("restores every V4 field", () => {
    fc.assert(fc.property(cardArb, (v4) => {
      const v3 = json(writeCard(v4, { assets: new Map() }, "json", { target: "v31" }).bytes);
      const back = liftJson(v3);
      expect(comparable(back.doc)).toEqual(comparable(v4));
      expect(back.report.changes.filter((c) => c.kind === "loss")).toEqual([]);
      // the tags put in for 3.1 readers are only ones the card's rating and user_pov give
      const added = ((back.doc.data as JsonObject).tags as string[]).filter((t) => !((v4.data as JsonObject).tags as string[]).includes(t));
      expect(added.every((t) => POV.has(t))).toBe(true);
    }), { numRuns: 300 });
  }, 20_000);

  test("validating a v31 output read as V4 finds no error the V4 card didn't have", () => {
    fc.assert(fc.property(cardArb, fc.constantFrom<"keep" | "drop">("keep", "drop"), (v4, v4Only) => {
      const v3 = json(writeCard(v4, { assets: new Map() }, "json", { target: "v31", v4Only }).bytes);
      const errors = (doc: JsonObject) => validate(doc, "card").filter((d) => d.severity === "error").map((d) => `${d.rule} ${d.path}`);
      const back = liftJson(v3).doc;
      expect(errors(back).filter((e) => !errors(v4).includes(e))).toEqual([]);
    }), { numRuns: 100 });
  });
});

/** The card without translation fingerprints (V3 has no place for them; dropped by design, as for cardArb). */
function withoutFingerprints(doc: JsonObject): JsonObject {
  const locales = (holder: unknown) => Object.values(((holder as JsonObject | undefined)?.localizations ?? {}) as JsonObject);
  const data = doc.data as JsonObject;
  for (const loc of locales(data)) delete ((loc as JsonObject).meta as JsonObject | undefined)?.base_hashes;
  const book = data.character_book as JsonObject | undefined;
  for (const e of (book?.entries ?? []) as JsonObject[]) for (const loc of locales(e)) delete (loc as JsonObject).base_hash;
  return doc;
}

/** The golden corpus lifted to V4 (cards only: every golden input is a card). */
const goldenRoot = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const golden: JsonObject[] = readdirSync(goldenRoot).filter((f) => f.endsWith(".json")).sort()
  .map((f) => liftJson(JSON.parse(readFileSync(new URL(f, goldenRoot), "utf8"))).doc);
/** Optional data fields a mutation may drop from a golden card (required ones stay, so the card stays valid).
 * Dropping `variables` the lift built from RisuAI's defaultVariables must not bring them back (phase 8 §2). */
const OPTIONAL = ["nickname", "source", "creation_date", "modification_date", "depth_prompt", "rating", "license", "content_warnings",
  "characters_adult", "narration", "user_pov", "talkativeness", "appearance", "picture_prompt", "voice", "language",
  "localizations", "assets", "character_book", "scripts", "variables"];
/** A golden card with some fields replaced by generated ones (cardArb's), some optional fields dropped, some
 * lorebook entries' text rewritten and some entries' decorators removed: realistic shapes the arbitrary cards alone
 * don't reach. */
const mutatedGolden = fc.record({
  base: fc.constantFrom(...golden),
  donor: cardArb,
  replace: fc.subarray(["name", "description", "tags", "alternate_greetings", ...OPTIONAL, "extensions"]),
  drop: fc.subarray(OPTIONAL),
  contents: fc.array(content, { maxLength: 4 }),
  bare: fc.array(fc.boolean(), { maxLength: 4 }),
}).map(({ base, donor, replace, drop, contents, bare }) => {
  const doc = structuredClone(base);
  const data = doc.data as JsonObject;
  const from = donor.data as JsonObject;
  for (const key of replace) {
    if (Object.hasOwn(from, key)) data[key] = structuredClone(from[key]!);
    else if (OPTIONAL.includes(key)) delete data[key];
  }
  for (const key of drop) delete data[key];
  // As for cardArb: no nsfw or point-of-view tags (a 3.1 reader reads those as a rating and a user_pov).
  data.tags = (data.tags as string[]).filter((t) => !POV.has(t.trim().toLowerCase()));
  const entries = (data.character_book as JsonObject | undefined)?.entries;
  // Rewritten text keeps the entry's decorators; a bare entry loses them, and a lifted SillyTavern entry's settings
  // must then not bring them back (phase 8 §2).
  const rewrite = (e: JsonObject, text: string) => { e.content = serializeRun(withBodyText(parseRun(String(e.content ?? "")), text)); };
  const strip = (e: JsonObject) => { e.content = serializeRun(withLines(parseRun(String(e.content ?? "")), [])); };
  if (Array.isArray(entries)) contents.forEach((c, i) => { if (i < entries.length) rewrite(entries[i] as JsonObject, c); });
  if (Array.isArray(entries)) bare.forEach((b, i) => { if (b && i < entries.length) strip(entries[i] as JsonObject); });
  return withoutFingerprints(doc);
});

describe("mutations of the golden corpus: V4 → V3.1 (keep) → upgrade → V4", () => {
  test("the corpus is there", () => expect(golden).toHaveLength(19));
  test("restores every V4 field, with no loss", () => {
    fc.assert(fc.property(mutatedGolden, (v4) => {
      const v3 = json(writeCard(v4, { assets: new Map() }, "json", { target: "v31" }).bytes);
      const back = liftJson(v3);
      expect(comparable(back.doc)).toEqual(comparable(v4));
      expect(back.report.changes.filter((c) => c.kind === "loss")).toEqual([]);
    }), { numRuns: 300 });
  });
});

describe("v4+v31 reads back as V4 with no loss; the companion is v4AsV3 of the card", () => {
  const FORMATS: OutputFormat[] = ["png", "charx"];
  for (const format of FORMATS) {
    test(format, () => {
      fc.assert(fc.property(cardArb, (v4) => {
        const written = writeCard(v4, { image: makePng(), assets: new Map() }, format, { target: "v4+v31" });
        const again = liftFile(written.bytes, `x.${format}`);
        expect(again.report.form).toBe("v4");
        expect(again.doc).toEqual(written.doc);
        expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
        const companion = format === "png"
          ? json(Uint8Array.fromBase64(readChunks(written.bytes).map(readText).find((t) => t?.keyword === "ccv3")!.text))
          : json(unzipSync(written.bytes)["card.json"]!);
        expect(companion).toEqual(v4AsV3(written.doc, "card").doc);
      }), { numRuns: 50 });
    });
  }
});

describe("round trips keep edits and order", () => {
  const v31 = (doc: JsonObject) => json(writeCard(doc, { assets: new Map() }, "json", { target: "v31" }).bytes) as JsonObject;
  const variablesOf = (doc: JsonObject) => (doc.data as JsonObject).variables as JsonObject;
  const risuOf = (doc: JsonObject) => ((doc.data as JsonObject).extensions as JsonObject).risuai as JsonObject;

  test("an edited variable is not reverted by the next V3.1 export or the re-upgrade", () => {
    const v4 = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "R", variables: { a: "1" } } }).doc;
    const first = v31(v4);
    expect(risuOf(first).defaultVariables).toBe("a=1");
    const upgraded = liftJson(first).doc;
    expect(variablesOf(upgraded)).toEqual({ a: "1" });
    const edited = structuredClone(upgraded) as JsonObject;
    variablesOf(edited).a = "2";
    const second = v31(edited);
    expect(risuOf(second).defaultVariables).toBe("a=2");
    expect(variablesOf(liftJson(second).doc)).toEqual({ a: "2" });
  });

  test("scripts keep their order when the card has regex_scripts of its own", () => {
    const fits = { find: "/a/g", replace: "y", targets: ["user_input"], mode: "save" };
    const lang = { find: "/b/", replace: "z", targets: ["ai_output"], mode: "save", lang: "fr" };
    const own = { scriptName: "theirs", findRegex: "/q/", replaceString: "w", placement: [1] };
    const v4 = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "R", scripts: [fits, lang, { ...fits, find: "/c/g" }], extensions: { regex_scripts: [own] } } }).doc;
    const back = liftJson(v31(v4)).doc;
    const scripts = (back.data as JsonObject).scripts as JsonObject[];
    expect(scripts.slice(0, 3).map((s) => s.find)).toEqual(["/a/g", "/b/", "/c/g"]);
  });

  test("a deleted variable doesn't come back from defaultVariables", () => {
    const v4 = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "R", variables: { a: "1", b: "2" } } }).doc;
    const upgraded = liftJson(v31(v4)).doc;
    const edited = structuredClone(upgraded) as JsonObject;
    delete variablesOf(edited).b;
    const second = v31(edited);
    expect(risuOf(second).defaultVariables).toBe("a=1");
    expect(variablesOf(liftJson(second).doc)).toEqual({ a: "1" });
  });

  test("with every variable deleted defaultVariables goes too", () => {
    const v4 = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "R", variables: { a: "1" } } }).doc;
    const upgraded = liftJson(v31(v4)).doc;
    const edited = structuredClone(upgraded) as JsonObject;
    (edited.data as JsonObject).variables = {};
    const second = v31(edited);
    expect(((second.data as JsonObject).extensions as JsonObject).risuai).toBeUndefined();
    expect((liftJson(second).doc.data as JsonObject).variables ?? {}).toEqual({});
  });
});
