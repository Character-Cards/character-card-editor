import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { detect } from "../src/detect.ts";

const fixtures = new URL("../../../fixtures/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, fixtures), "utf8"));

describe("phase 7 forms (§2.1)", () => {
  test.each([
    [{ kind: "character", name: "Ash" }, "card", "agnai-character"],
    [{ kind: "character" }, "card", "agnai-character"],
    [{ name: "Ash", persona: {}, greeting: "", scenario: "", sampleChat: "" }, "card", "agnai-character"],
    [{ char_name: "Ash", char_greeting: "Hi" }, "card", "agnai-textgen"],
    [{ char_name: "Ash", world_scenario: "" }, "card", "agnai-textgen"],
    [{ char_name: "Ash", char_persona: "" }, "card", "agnai-textgen"],
    [{ char_name: "Ash", example_dialogue: "" }, "card", "agnai-textgen"],
    [{ kind: "memory", name: "Book", entries: [] }, "lorebook", "agnai-memory"],
    [{ type: "risu", ver: 1, data: [] }, "lorebook", "risu-lorebook"],
    [{ type: "risuModule", name: "M", lorebook: [] }, "lorebook", "risu-module"],
    [{ type: "risuModule", module: { name: "M" } }, "lorebook", "risu-module"],
    [{ $type: "character", Id: "x", Name: "Ash" }, "card", "voxta-character"],
    [{ $type: "book", Id: "y", Name: "Lore" }, "lorebook", "voxta-book"],
  ])("%j", (json, kind, form) => {
    expect(detect(json)).toEqual({ kind, form, specVersion: null });
  });
});

describe("every form detected before phase 7 detects as before", () => {
  // The forms master a736487 gave each golden input (recorded before this change).
  const GOLDEN: Record<string, string> = {
    "v2-card.json": "v2", "v2-labelled-31.json": "v2-labelled+3.1", "v3-assets.json": "v3+3.1", "v3-book-fields.json": "v3",
    "v3-lorebook-decorators.json": "v3", "v3-lorebook-ids.json": "v3", "v3-lorebook-locales.json": "v3",
    "v3-lorebook-position.json": "v3", "v3-lorebook-secondary.json": "v3", "v3-minimal.json": "v3",
    "v3-notes-multilingual.json": "v3+3.1", "v3-notes-with-locales.json": "v3+3.1", "v3-nulls-and-types.json": "v3",
    "v3-placeholders.json": "v3", "v3-st-risu-extensions.json": "v3", "v3-tags-no-key.json": "v3", "v3-tags.json": "v3+3.1", "v3-talkativeness-bad.json": "v3",
    "v31-keys.json": "v3+3.1",
  };
  test("golden inputs", () => {
    const files = readdirSync(new URL("golden/inputs/", fixtures)).sort();
    expect(Object.fromEntries(files.map((f) => [f, detect(read(`golden/inputs/${f}`)).form]))).toEqual(GOLDEN);
  });
  test("phase 6's World Info fixture", () => {
    expect(detect(read("world-info/saltmarsh.json"))).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
  });
  test.each([
    // A spec decides first, whatever else the file carries; so does a data object beside a top-level name (a V1 card
    // with data, Appendix D). Phase 11 (packages/CHOICES.md, "Versions"): a data object with no name and no spec
    // makes no card, so another application's marker decides.
    [{ spec: "chara_card_v2", data: {}, kind: "character" }, "v2"],
    [{ spec: "chara_card_v3", data: {}, char_name: "A", char_greeting: "" }, "v3"],
    [{ spec: "lorebook_v3", data: { entries: [] }, kind: "memory", entries: [] }, "lorebook-v3"],
    [{ name: "A", data: { name: "A" }, kind: "character" }, "v2"],
    [{ data: { name: "A" }, kind: "character" }, "agnai-character"],
    [{ data: { name: "A" }, type: "risuModule" }, "risu-module"],
    [{ data: { name: "A" }, $type: "character" }, "voxta-character"],
    // The new rules need their own markers; near misses keep today's form.
    [{ name: "Old", description: "d" }, "v1"],
    [{ name: "Old", kind: "memory" }, "v1"],
    [{ name: "Old", kind: "persona" }, "v1"],
    [{ name: "Old", persona: {}, greeting: "", scenario: "" }, "v1"],
    [{ name: "Old", char_name: "A" }, "v1"],
    // Both V1 fields and textgen keys: V1, as on master.
    [{ name: "Old", description: "d", personality: "p", first_mes: "f", mes_example: "m", char_name: "A", char_greeting: "Hi" }, "v1"],
    [{ name: "Old", scenario: "s", char_name: "A", world_scenario: "w" }, "v1"],
    // A pure textgen file is still textgen.
    [{ char_name: "A", char_greeting: "Hi", char_persona: "p" }, "agnai-textgen"],
    // A V1 card with kind: "character" is Agnai's (no V1 writer emits `kind`).
    [{ name: "Old", description: "d", kind: "character" }, "agnai-character"],
    [{ name: "Old", type: "risu", data: "x" }, "v1"],
    [{ name: "Old", type: "risu" }, "v1"],
    [{ name: "Old", $type: "scenario" }, "v1"],
    [{ entries: [] }, "lorebook-v2"],
    [{ entries: [], kind: "lorebook" }, "lorebook-v2"],
    [{ entries: {}, kind: "memory" }, "st-world-info"],
    [{ entries: { 0: { uid: 0 } } }, "st-world-info"],
  ])("%j", (json, form) => {
    expect(detect(json).form).toBe(form);
  });
  test("still not a card", () => {
    expect(() => detect({ char_name: "A" })).toThrow(/not a character card/);
    expect(() => detect({ kind: "memory" })).toThrow(/not a character card/);
    // phase 11: no name, no spec; a data object is named in the message (final review).
    expect(() => detect({ type: "risu", data: {} })).toThrow(/a card's data with no spec and no top-level name/);
    expect(() => detect({ $type: "package" })).toThrow(/not a character card/);
  });
});
