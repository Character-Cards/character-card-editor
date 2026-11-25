import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson } from "../src/lift/lift.ts";
import { validate } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const minimal = () => liftJson({ spec: "chara_card_v3", data: { name: "M", first_mes: "Hi." } }).doc;

const corpus = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
const lifted = (file: string) => liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));

/** Phase 11: where §13 is silent, the lift makes the reference libraries' choice (packages/CHOICES.md), which can copy
 * what the source has into a V4 card that is not valid: these, and no other errors. */
const COPIED: Record<string, string[]> = {
  // "Step 7, a locale": a translation's content (its decorators included) and a locale that isn't an object are copied.
  "v3-lorebook-locales.json": [
    "/data/character_book/entries/0/localizations/fr/content", "/data/character_book/entries/0/localizations/de",
  ],
  // "`creator_notes_multilingual`": each key becomes a locale as it is, `bad tag!` too.
  "v3-notes-multilingual.json": ["/data/localizations", "/data/localizations"],
};
test.each(corpus)("lifted %s has no errors", (file) => {
  const { doc, kind } = lifted(file);
  const errors = validate(doc, kind).filter((d) => d.severity === "error");
  expect(errors.map((d) => d.path)).toEqual(COPIED[file] ?? []);
  expect(errors.every((d) => d.rule === "schema")).toBe(true);
});

// Warnings and notes are allowed on lifted cards: they point at what the source card itself says. (The phase 9 layout
// rules add: no greeting, entries with no key, and keys of one or two characters, which the golden inputs often have.)
test("the lifted corpus's warnings and notes", () => {
  const notes = corpus.flatMap((file) => {
    const { doc, kind } = lifted(file);
    return validate(doc, kind).filter((d) => d.severity !== "error").map((d) => `${file} ${d.severity} ${d.rule} ${d.path}`);
  });
  expect(notes).toEqual([
    "v2-card.json warning entry-key-too-common /data/character_book/entries/0/keys/0",
    "v2-labelled-31.json info greeting-empty /data/first_mes",
    "v3-assets.json info inline-missing-alt /data/assets/0/alt", // x-risu-asset "smile" has no alt
    "v3-assets.json info greeting-empty /data/first_mes",
    "v3-book-fields.json warning entry-key-too-common /data/character_book/entries/0/keys/0",
    "v3-book-fields.json info greeting-empty /data/first_mes",
    "v3-lorebook-decorators.json warning decorator-after-body /data/character_book/entries/0/content", // "@@scan_depth 3" after the text
    // "@@priority 2.5" and "@@priority high" are not whole numbers, so they stay (CHOICES "Step 9, `@@priority`").
    "v3-lorebook-decorators.json info decorator-unknown-no-fallback /data/character_book/entries/4/content",
    "v3-lorebook-decorators.json info decorator-unknown-no-fallback /data/character_book/entries/5/content",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/0",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/1",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/2",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/3",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/4",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/5",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/7",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/8",
    "v3-lorebook-decorators.json info greeting-empty /data/first_mes",
    "v3-lorebook-decorators.json info entry-empty /data/character_book/entries/8/content",
    "v3-lorebook-ids.json warning entry-never-triggers /data/character_book/entries/2",
    "v3-lorebook-ids.json warning entry-never-triggers /data/character_book/entries/3",
    "v3-lorebook-ids.json warning entry-never-triggers /data/character_book/entries/4",
    "v3-lorebook-ids.json warning entry-never-triggers /data/character_book/entries/5",
    "v3-lorebook-ids.json warning entry-key-too-common /data/character_book/entries/0/keys/0",
    "v3-lorebook-ids.json warning entry-key-too-common /data/character_book/entries/1/keys/0",
    "v3-lorebook-ids.json info greeting-empty /data/first_mes",
    "v3-lorebook-locales.json warning decorator-in-translation /data/character_book/entries/0/localizations/fr/content",
    "v3-lorebook-locales.json info greeting-empty /data/first_mes",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/0",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/1",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/2",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/3",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/4",
    "v3-lorebook-position.json info greeting-empty /data/first_mes",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/0/keys/0",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/1/keys/0",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/2/keys/0",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/4/keys/0",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/5/keys/0",
    "v3-lorebook-secondary.json info greeting-empty /data/first_mes",
    "v3-minimal.json info greeting-empty /data/first_mes",
    "v3-notes-multilingual.json info greeting-empty /data/first_mes",
    "v3-notes-with-locales.json info greeting-empty /data/first_mes",
    "v3-st-risu-extensions.json info greeting-empty /data/first_mes",
    "v3-tags-no-key.json info greeting-empty /data/first_mes",
    "v3-tags.json info greeting-empty /data/first_mes",
    "v3-talkativeness-bad.json info greeting-empty /data/first_mes",
    "v31-keys.json warning stale-translation /data/localizations/fr/alternate_greetings/1", // a made-up base hash
  ]);
});

describe("schema errors", () => {
  test("enum", () => {
    const doc = minimal();
    (doc.data as JsonObject).rating = "spicy";
    const d = validate(doc, "card");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ rule: "schema", severity: "error", path: "/data/rating" });
    expect(d[0]!.message).toMatch(/general, mature, adult/);
  });
  test("required", () => {
    const doc = minimal();
    delete (doc.data as JsonObject).name;
    expect(validate(doc, "card")).toMatchObject([{ rule: "schema", path: "/data", message: expect.stringMatching(/name/) }]);
  });
});

describe("lint: entry ids", () => {
  const withEntries = (entries: JsonObject[]) => {
    const doc = minimal();
    (doc.data as JsonObject).character_book = { extensions: {}, entries };
    return doc;
  };
  const entry = (id?: string): JsonObject => ({ ...(id === undefined ? {} : { id }), keys: [], use_regex: false, enabled: true, content: "", insertion_order: 0, extensions: {} });
  test("duplicates", () => {
    const d = validate(withEntries([entry("a"), entry("a")]), "card").filter((x) => x.rule === "entry-id-missing-or-duplicate");
    expect(d.map((x) => x.path)).toEqual(["/data/character_book/entries/0/id", "/data/character_book/entries/1/id"]);
  });
  test("missing", () => {
    const d = validate(withEntries([entry()]), "card").filter((x) => x.rule === "entry-id-missing-or-duplicate");
    expect(d).toHaveLength(1);
  });
});

test("lorebook schema", () => {
  expect(validate({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: [] } }, "lorebook")).toEqual([]);
});
