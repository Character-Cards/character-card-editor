import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { applyPatch } from "../src/patch.ts";
import type { JsonObject } from "../src/json.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const sample = {
  spec: "chara_card_v3", spec_version: "3.0",
  data: {
    name: "A", tags: ["NSFW", "male pov"], description: "<BOT> meets <user>",
    character_book: {
      entries: [
        { keys: ["k"], content: "x\n@@depth 2", secondary_keys: "a,b\\\\,c", selective: true, position: "before_char", comment: "The Keep" },
        { id: "the-keep", keys: [], content: "@@end\nhi" },
      ],
    },
  },
};

describe("v3 → v4 (§13)", () => {
  const { doc, report } = liftJson(sample);
  test("document", () => {
    expect(withoutOwn(doc)).toEqual({
      spec: "chara_card_v4", spec_version: "4.0",
      data: {
        name: "A", tags: ["NSFW", "male pov"], description: "{{char}} meets {{user}}",
        character_book: {
          entries: [
            // §13.4: the lines of steps 3 and 5 in that order (step 8), no blank line added; a new id from step 2.
            { keys: ["k"], content: "@@position before_char\n@@additional_keys a,b\\\\\\\\,c\nx\n@@depth 2", comment: "The Keep",
              use_regex: false, enabled: true, insertion_order: 0, extensions: {}, id: 0 },
            { id: "the-keep", keys: [], content: "@@depth 0\nhi", use_regex: false, enabled: true, insertion_order: 0, extensions: {} },
          ],
          extensions: {},
        },
        extensions: {}, creator: "", character_version: "", personality: "", scenario: "", mes_example: "",
        system_prompt: "", post_history_instructions: "", first_mes: "", creator_notes: "",
        alternate_greetings: [], group_only_greetings: [], rating: "adult", user_pov: { genders: ["male"] },
      },
    });
  });
  test("report", () => {
    expect(report.form).toBe("v3");
    const steps = report.changes.map((c) => `${c.kind}:${c.step}`);
    for (const s of ["mechanical:label", "mechanical:defaults", "judgement:tags-rating", "judgement:tags-pov", "mechanical:placeholders", "mechanical:lorebook.secondary-keys", "mechanical:lorebook.risu-decorators"]) {
      expect(steps).toContain(s);
    }
  });
  test("rejecting the judgements restores the earlier values", () => {
    let rejected = doc;
    for (const c of report.changes.filter((c) => c.kind === "judgement")) rejected = applyPatch(rejected, c.alternatives![0]!.apply);
    const data = rejected.data as JsonObject;
    expect("rating" in data).toBe(false);
    expect("user_pov" in data).toBe(false);
  });
});

describe("losses", () => {
  test("bad talkativeness", () => {
    const { doc, report } = liftJson({ spec: "chara_card_v3", data: { name: "Q", extensions: { talkativeness: "lots" } } });
    const data = doc.data as JsonObject;
    expect("talkativeness" in data).toBe(false);
    expect((data.extensions as JsonObject).ccedit).toEqual({ original: { "/data/extensions/talkativeness": "lots" } });
    expect(report.changes.some((c) => c.kind === "loss" && c.step === "v31-keys")).toBe(true);
  });
  test("bad talkativeness from data's own field is kept under that field's pointer", () => {
    const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "Q", talkativeness: "lots" } });
    const data = doc.data as JsonObject;
    expect("talkativeness" in data).toBe(false);
    expect((data.extensions as JsonObject).ccedit).toEqual({ original: { "/data/talkativeness": "lots" } });
  });
  test("notes map on a card with locales", () => {
    const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "N", creator_notes_multilingual: { en: "Hi" }, extensions: { localizations: { locales: { es: { name: "Hola" } } } } } });
    const data = doc.data as JsonObject;
    expect(data.localizations).toEqual({ es: { name: "Hola" } });
    expect((data.extensions as JsonObject).ccedit).toEqual({ original: { "/data/creator_notes_multilingual": { en: "Hi" } } });
  });
  test("notes map on a card without locales", () => {
    const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "N", creator_notes: "Hallo (alt)", creator_notes_multilingual: { en: "Hi", de: "Hallo" }, extensions: { localizations: { language: "de-AT" } } } });
    const data = doc.data as JsonObject;
    expect(data.creator_notes).toBe("Hallo");
    expect(data.language).toBe("de-AT");
    expect(data.localizations).toEqual({ en: { creator_notes: "Hi" } });
  });
});

describe("v1", () => {
  test("six fields, defaults, the rest kept", () => {
    const { doc, report } = liftJson({ name: "Old", description: "<BOT>", first_mes: "Hi <USER>", avatar: "none" });
    const data = doc.data as JsonObject;
    expect(report.form).toBe("v1");
    expect(data.description).toBe("{{char}}");
    expect(data.first_mes).toBe("Hi {{user}}");
    expect(data.group_only_greetings).toEqual([]);
    expect((data.extensions as JsonObject).ccedit).toEqual({ original: { "/avatar": "none" } });
  });
});

describe("v4 reader duties", () => {
  const { doc, report } = liftJson({
    spec: "chara_card_v4", spec_version: "4.1",
    data: {
      name: "N", tags: null, alternate_greetings: ["a", null],
      localizations: { fr: { alternate_greetings: [null, "b"] } },
      creator_notes_multilingual: { fr: "Salut" },
      assets: [{ type: "x-risu-asset", uri: "embeded://a.png", name: "a", ext: "png" }],
      extensions: { rating: "adult", myapp: { v: null } },
      character_book: { entries: [{ keys: [], content: "@@end\n<BOT>" }] },
    },
  });
  const data = doc.data as JsonObject;
  test("extensions untouched, greetings keep their indexes", () => {
    expect(doc.spec_version).toBe("4.0");
    expect((data.extensions as JsonObject).rating).toBe("adult");
    expect((data.extensions as JsonObject).myapp).toEqual({ v: null });
    expect(data.alternate_greetings).toEqual(["a", ""]);
    expect(data.localizations).toEqual({ fr: { alternate_greetings: ["", "b"] } });
    expect(data.tags).toEqual([]);
    expect("rating" in data).toBe(false);
  });
  test("decorators and placeholders left as written; removed forms converted", () => {
    const entry = ((data.character_book as JsonObject).entries as JsonObject[])[0]!;
    expect(entry.content).toBe("@@end\n<BOT>");
    expect(entry.id).toBe(0);
    expect((data.assets as JsonObject[])[0]!.type).toBe("inline");
    expect("creator_notes_multilingual" in data).toBe(false);
    expect(report.changes.some((c) => c.kind === "info" && c.step === "version")).toBe(true);
  });
});

describe("lorebook files", () => {
  const entry = { keys: ["a"], content: "<BOT>", secondary_keys: ["b"], selective: true };
  const expected = { keys: ["a"], content: "@@additional_keys b\n{{char}}", use_regex: false, enabled: true, insertion_order: 0, extensions: {}, id: 0 };
  test.each([
    [{ spec: "lorebook_v3", data: { entries: [entry] } }, {}],
    [{ entries: [entry], name: "Book" }, { name: "Book" }],
  ])("%j", (input, extra) => {
    const { doc, kind } = liftJson(input);
    expect(kind).toBe("lorebook");
    expect(withoutOwn(doc)).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: { entries: [expected], extensions: {}, ...extra } });
  });
});

describe("unknown data survives (F10)", () => {
  test("top-level keys of a V3 file", () => {
    const { doc, report } = liftJson({ spec: "chara_card_v3", spec_version: "3.0", foo: { a: 1 }, data: { name: "N" } });
    expect((doc.data as JsonObject).extensions).toEqual({ ccedit: { original: { "/foo": { a: 1 } } } });
    expect(report.changes.some((c) => c.kind === "loss" && c.step === "unknown-keys")).toBe(true);
  });
  test("top-level keys of a V4 file", () => {
    const { doc, report } = liftJson({ spec: "chara_card_v4", spec_version: "4.0", "x/y": 1, data: { name: "N" } });
    expect((doc.data as JsonObject).extensions).toEqual({ ccedit: { original: { "/x~1y": 1 } } });
    expect(report.changes.some((c) => c.kind === "loss" && c.step === "unknown-keys")).toBe(true);
  });
  test("unreadable localizations values", () => {
    const { doc, report } = liftJson({
      spec: "chara_card_v3",
      data: { name: "N", extensions: { localizations: { language: 5, locales: { xx: "bad", fr: { name: "Nom" } }, other: [1] } } },
    });
    const data = doc.data as JsonObject;
    expect(data.localizations).toEqual({ fr: { name: "Nom" } });
    expect(((data.extensions as JsonObject).ccedit as JsonObject).original).toEqual({
      "/data/extensions/localizations/language": 5,
      "/data/extensions/localizations/locales/xx": "bad",
    });
    // Phase 11 (packages/CHOICES.md, "`extensions.localizations`"): its other keys stay in it.
    expect((data.extensions as JsonObject).localizations).toEqual({ other: [1] });
    expect(report.changes.some((c) => c.kind === "loss" && c.step === "v31-keys")).toBe(true);
  });
  test("localizations that is not an object", () => {
    // Phase 11 (packages/CHOICES.md, "`extensions.localizations`"): §13.3 reads only an object; another value stays.
    const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "N", extensions: { localizations: "x" } } });
    expect((doc.data as JsonObject).extensions).toEqual({ localizations: "x" });
  });
  test("a V4 card's non-object localizations replaced by notes is kept", () => {
    const { doc } = liftJson({ spec: "chara_card_v4", data: { name: "N", localizations: "x", creator_notes_multilingual: { en: "Hi" } } });
    const data = doc.data as JsonObject;
    expect(data.localizations).toEqual({ en: { creator_notes: "Hi" } });
    expect(((data.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/data/localizations": "x" });
  });
});

describe("fix round 1", () => {
  const originals = (doc: JsonObject) => ((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject;
  test("mistyped data fields and top-level duplicates do not collide", () => {
    const { doc, report } = liftJson({ spec: "chara_card_v2", name: "Top", tags: ["t"], data: { name: 42, tags: ["a", 7] } });
    expect(originals(doc)).toEqual({ original: { "/data/name": 42, "/data/tags": ["a", 7], "/name": "Top", "/tags": ["t"] } });
    expect(report.changes.filter((c) => c.step === "unknown-keys" && c.kind === "loss").map((c) => c.path)).toEqual(["/name", "/tags"]);
  });
  test("a V1 field repeating data's own is only noted", () => {
    const { doc, report } = liftJson({ spec: "chara_card_v2", name: "N", description: "other", data: { name: "N", description: "d" } });
    expect(originals(doc)).toEqual({ original: { "/description": "other" } });
    expect(report.changes.some((c) => c.kind === "info" && c.step === "unknown-keys")).toBe(true);
  });
  test("an extension value replacing a data value keeps the data value", () => {
    const { doc, report } = liftJson({ spec: "chara_card_v3", data: { name: "N", rating: "adult", extensions: { rating: "mature" } } });
    expect((doc.data as JsonObject).rating).toBe("mature");
    expect(originals(doc)).toEqual({ original: { "/data/rating": "adult" } });
    expect(report.changes.some((c) => c.kind === "loss" && c.path === "/data/rating")).toBe(true);
  });
  test("a version of another major is judged by the major", () => {
    const old = liftJson({ spec: "chara_card_v4", spec_version: "3.5", data: { name: "N" } });
    expect(old.report.changes.some((c) => c.step === "version")).toBe(false);
    const newer = liftJson({ spec: "chara_card_v4", spec_version: "5.0", data: { name: "N" } });
    expect(newer.report.changes.some((c) => c.step === "version")).toBe(true);
  });
  test("a null creator_notes_multilingual is not a loss", () => {
    const { doc, report } = liftJson({ spec: "chara_card_v3", data: { name: "N", creator_notes_multilingual: null } });
    expect("creator_notes_multilingual" in (doc.data as JsonObject)).toBe(false);
    expect(((doc.data as JsonObject).extensions as JsonObject).ccedit).toBeUndefined();
    expect(report.changes.some((c) => c.kind === "loss")).toBe(false);
  });
  test("a lorebook_v4 wrapper is read as V4", () => {
    const { doc, kind, report } = liftJson({ spec: "lorebook_v4", spec_version: "4.0", extra: 1, data: { entries: [{ keys: [], content: "@@end\n<BOT>" }] } });
    expect(kind).toBe("lorebook");
    expect(doc.spec).toBe("lorebook_v4");
    const e = ((doc.data as JsonObject).entries as JsonObject[])[0]!;
    expect(e.content).toBe("@@end\n<BOT>");
    expect(report.changes.some((c) => c.step === "label")).toBe(false);
    expect(report.changes.some((c) => c.kind === "loss" && c.path === "/extra")).toBe(true);
  });
});
