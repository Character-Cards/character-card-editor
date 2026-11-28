// Phase 18 Task 2: a language tag longer than 255 characters is no language tag (packages/CHOICES.md, "Validation,
// patterns"; character-card-specs cbab27a): in validate, and so in the lift, which drops it as any value that is no tag.
// The pattern is not run on it, so a tag of megabytes costs nothing and overflows nothing.
import { describe, expect, test } from "vitest";
import { liftJson, validate, type Json, type JsonObject } from "../src/index.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isLanguageTag, LANGUAGE_TAG_PATTERN, MAX_LANGUAGE_TAG } from "../src/validate/pattern.ts";
import { cardSchema, lorebookSchema } from "../src/validate/schemas.generated.ts";
import { SCHEMAS } from "./helpers/spec-fixtures.ts";
import { languageTag } from "../src/text.ts";
import { refValidate, toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const long = `en${"-a".repeat(127)}`;
const ok = `en${"-a".repeat(126)}b`;

const v4 = (data: JsonObject): JsonObject => ({
  spec: "chara_card_v4", spec_version: "4.0",
  data: {
    name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
    system_prompt: "", post_history_instructions: "", alternate_greetings: [], group_only_greetings: [], tags: [],
    creator: "", character_version: "", extensions: {}, ...data,
  },
});
const v31 = (data: JsonObject): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.1", data: { name: "n", ...data } });
const schemaErrors = (doc: Json) => validate(doc, "card").filter((d) => d.rule === "schema" && d.severity === "error");

describe("the runtime's tag pattern is the vendored schema's (fix round 1)", () => {
  // schemaRegExp caps the pattern by identity: if a re-vendor changed the schema's pattern, the cap would stop applying.
  const load = (name: string) => JSON.parse(readFileSync(join(SCHEMAS, "v4", name), "utf8")) as Record<string, unknown>;
  /** Every `pattern` under a `LanguageTag` definition of a schema. */
  const tagPatterns = (schema: Record<string, unknown>): unknown[] => {
    const defs = (schema.$defs ?? {}) as Record<string, { pattern?: unknown }>;
    return Object.entries(defs).filter(([k]) => k === "LanguageTag").map(([, d]) => d.pattern);
  };
  test("LANGUAGE_TAG_PATTERN equals the card schema's LanguageTag pattern, vendored and generated", () => {
    expect(tagPatterns(load("card.schema.json"))).toStrictEqual([LANGUAGE_TAG_PATTERN]);
    expect(tagPatterns(cardSchema)).toStrictEqual([LANGUAGE_TAG_PATTERN]);
  });
  test("the lorebook schema has no tag pattern of its own, or the same one", () => {
    for (const p of [...tagPatterns(load("lorebook.schema.json")), ...tagPatterns(lorebookSchema)]) expect(p).toBe(LANGUAGE_TAG_PATTERN);
  });
});

describe("a language tag longer than 255 characters", () => {
  test("the lengths are as meant, and both match the pattern's shape", () => {
    expect(ok.length).toBe(255);
    expect(long.length).toBe(256);
    expect(/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(long)).toBe(true);
  });
  test("isLanguageTag and text.ts's languageTag refuse it", () => {
    expect(isLanguageTag(ok)).toBe(true);
    expect(isLanguageTag(long)).toBe(false);
    expect(languageTag(`x${long}`)).toBeNull();
  });
  test("validate refuses it as a card's language, as the reference does; 255 is accepted", () => {
    expect(schemaErrors(v4({ language: ok }))).toStrictEqual([]);
    expect(schemaErrors(v4({ language: long })).length).toBeGreaterThan(0);
    expect(refValidate(v4({ language: long }) as never, "v4").valid).toBe(false);
    expect(refValidate(v4({ language: ok }) as never, "v4").valid).toBe(true);
  });
  test("validate refuses it as a locale key and an asset's lang", () => {
    expect(schemaErrors(v4({ localizations: { [long]: { name: "x" } } })).length).toBeGreaterThan(0);
    expect(schemaErrors(v4({ assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png", lang: long }] })).length).toBeGreaterThan(0);
  });
  test("a tag of 5.6 MB is refused at once, with no stack overflow", () => {
    const huge = "en" + "-a".repeat(2_800_000);
    const t = performance.now();
    expect(schemaErrors(v4({ language: huge })).length).toBeGreaterThan(0);
    expect(isLanguageTag(huge)).toBe(false);
    expect(performance.now() - t).toBeLessThan(1000);
  });
  test("the lift drops it as the reference's toV4 does: a language, a locale, a creator_notes_multilingual key, an asset_info lang", () => {
    for (const input of [
      v31({ extensions: { localizations: { language: long } } }),
      v31({ extensions: { localizations: { locales: { [long]: { name: "x" }, fr: { name: "y" } } } } }),
      v31({ creator_notes_multilingual: { [long]: "notes", fr: "notes" } }),
      v31({ assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }], extensions: { asset_info: [{ type: "icon", name: "main", lang: long }] } }),
    ]) {
      const ours = liftJson(structuredClone(input), { extras: false });
      const ref = toV4(structuredClone(input));
      expect(ref.error).toBeUndefined();
      expect(ours.report.specLosses).toStrictEqual(ref.losses);
      expect(ours.report.specLosses.length).toBeGreaterThan(0);
      expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
      expect(schemaErrors(liftJson(structuredClone(input)).doc)).toStrictEqual([]);
    }
  });
});
