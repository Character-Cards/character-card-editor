// The spec's V4 to V3 export cases (fixtures/spec/export, references/v3-export.md): ccedit's export with extras off is
// the reference export, card, loss report and refusals, except the differences listed below. The lists are strict
// both ways and pin where each case first differs: an unlisted difference fails, a listed case that passes fails, and
// so does a listed one that first differs anywhere else.
import { describe, expect, test } from "vitest";
import { liftJson, v4AsV3, writeCard, type DownResult, type Json, type JsonObject } from "../src/index.ts";
import { firstDiff } from "./helpers/first-diff.ts";
import { assetBytes, observeWrite, pictureWith } from "./helpers/export-files.ts";
import { makePng } from "./helpers/png.ts";
import { exportCases, exportFileCases, type ExportFileCase } from "./helpers/spec-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const cases = exportCases();
const fileCases = exportFileCases();
const byName = new Map(cases.map((c) => [c.name, c]));

/** ccedit's export of a case's input, or the message of what it threw (a refusal). */
function exportOf(input: unknown): DownResult | { refused: string } {
  // Phase 12 Task 1 adds the extras option: this becomes v4AsV3(input, "card", { extras: false }).
  try { return v4AsV3(input as JsonObject, "card"); } catch (e) { return { refused: e instanceof Error ? e.message : String(e) }; }
}
/** A refusal as the case writes it, `{ error }`: the reason when ccedit's message names it, else the whole message. */
const refusal = (message: string, expected: unknown): Json => {
  const reason = (expected as { error?: unknown }).error;
  return { error: typeof reason === "string" && message.includes(reason) ? reason : message };
};
const cardOf = (r: ReturnType<typeof exportOf>, expected: unknown): Json => ("refused" in r ? refusal(r.refused, expected) : withoutOwn(r.doc));
/** A refused input has no loss report: its losses.json is []. */
const lossesOf = (r: ReturnType<typeof exportOf>): Json => ("refused" in r ? [] : (r.specLosses as unknown as Json));
/** ccedit's round trip: its V3 export, without ccedit's own keys, read back by ccedit with extras off. */
const roundTripOf = (r: ReturnType<typeof exportOf>): Json =>
  "refused" in r ? { refused: r.refused } : withoutOwn(liftJson(withoutOwn(r.doc), { extras: false }).doc);

/**
 * The differences at character-card-specs 6cabd10 (phase 12 Task 0), by test name, with the pointer where each first
 * differs (sorted keys, as in the cross-check). `<case>` is the card, `<case>: losses` the loss report, `<case>:
 * roundtrip` the round trip, `files/<case>` a container case. The comment names the V3X step (references/v3-export.md)
 * that decides the first difference; a `losses` entry names the rules of the case's losses.json (ccedit's export has
 * no spec losses yet). The task that fixes one removes it.
 */
const KNOWN: Record<string, string> = {
  "asset-info": "/data/extensions/asset_info/2/name", // V3X 10
  "asset-info-legacy-pair": "/data/extensions/asset_info/1", // V3X 10
  "asset-info-legacy-pair: losses": "/0", // no export spec losses yet: V3X step 10
  "asset-info-legacy-pair: roundtrip": "/data/assets/0/lang", // round trip; V3X 10
  "asset-info-wrong-types": "/data/assets/0/lang", // V3X 10
  "asset-info-wrong-types: losses": "/0", // no export spec losses yet: V3X step 10
  "asset-info: losses": "/0", // no export spec losses yet: V3X step 10
  "assets-all-skipped": "/data/assets/0", // V3X 10
  "assets-all-skipped: losses": "/0", // no export spec losses yet: V3X step 10
  "assets-all-skipped: roundtrip": "/data/assets/0", // round trip; V3X 10
  "assets-bad-items": "/data/assets/0", // V3X 10
  "assets-bad-items: losses": "/0", // no export spec losses yet: V3X step 10
  "assets-bad-items: roundtrip": "/data/assets/0", // round trip; V3X 10
  "assets-dropped-keys": "/data/assets/0/zzz", // V3X 10
  "assets-dropped-keys: losses": "/0", // no export spec losses yet: V3X step 8, V3X step 10
  "assets-not-list": "/data/assets", // V3X 10
  "assets-not-list: losses": "/0", // no export spec losses yet: V3X step 10
  "creator-notes-multilingual": "/data/creator_notes_multilingual", // V3X 2
  "creator-notes-multilingual: losses": "/0", // no export spec losses yet: V3X step 2
  "depth-prompt-bad-depth": "/data/extensions/depth_prompt/depth", // V3X 7
  "depth-prompt-bad-depth: losses": "/0", // no export spec losses yet: V3X step 7
  "depth-prompt-bad-depth: roundtrip": "/data/depth_prompt/depth", // round trip; V3X 7
  "depth-prompt-bad-prompt": "/data/extensions/depth_prompt/prompt", // V3X 7
  "depth-prompt-bad-prompt: losses": "/0", // no export spec losses yet: V3X step 7
  "depth-prompt-bad-prompt: roundtrip": "/data/depth_prompt/prompt", // round trip; V3X 7
  "depth-prompt-defaults": "/data/extensions/depth_prompt/depth", // V3X 7
  "depth-prompt-defaults: roundtrip": "/data/depth_prompt/depth", // round trip; V3X 7
  "depth-prompt-fraction": "/data/extensions/depth_prompt/depth", // V3X 7
  "depth-prompt-no-prompt": "/data/extensions/depth_prompt/prompt", // V3X 7
  "depth-prompt-no-prompt: roundtrip": "/data/depth_prompt/role", // round trip; V3X 7
  "depth-prompt-odd": "/data/extensions/depth_prompt/depth", // V3X 7
  "depth-prompt-odd: losses": "/0", // no export spec losses yet: V3X step 7
  "depth-prompt-odd: roundtrip": "/data/depth_prompt/extra", // round trip; V3X 7
  "depth-prompt-wrong-type": "/data/extensions/depth_prompt", // V3X 7
  "depth-prompt-wrong-type: losses": "/0", // no export spec losses yet: V3X step 7
  "entry-defaults": "/data/character_book/entries/0/content", // V3X 12
  "entry-extensions-localizations: losses": "/0", // no export spec losses yet: V3X step 12
  "entry-localizations-wrong": "/data/character_book/entries/0/localizations", // V3X 13
  "entry-localizations-wrong: losses": "/0", // no export spec losses yet: V3X step 13
  "entry-localizations: losses": "/0", // no export spec losses yet: V3X step 13
  "entry-removed-keys": "/data/character_book/entries/0/position", // V3X 12
  "entry-removed-keys: losses": "/0", // no export spec losses yet: V3X step 12
  "entry-wrong-types": "/data/character_book/entries/0/case_sensitive", // V3X 12
  "entry-wrong-types: losses": "/0", // no export spec losses yet: V3X step 12
  "entry-wrong-types: roundtrip": "/data/character_book/entries/0/case_sensitive", // round trip; V3X 12
  "extensions-not-object: losses": "/0", // no export spec losses yet: V3X step 4
  "extensions-reserved: losses": "/0", // no export spec losses yet: V3X step 4
  "files/charx-full": "/cards/0/card/data/extensions/regex_scripts", // V3X 14
  "files/charx-refused-card": "/assets", // V3X 1 / Files: a V3 card is not refused
  "files/png-chunks-removed": "/chunks/3/keyword", // Files, PNG 2 (R13): chara-ext-asset_ chunks kept
  "files/png-full": "/cards/1/card/data/extensions/regex_scripts", // V3X 14
  "files/png-refused": "/cards", // V3X 1 / Files: a V3 card is not refused
  "full": "/data/extensions/regex_scripts", // V3X 14
  "full: losses": "/0", // no export spec losses yet: V3X step 5, V3X step 10, V3X step 11, V3X step 13, V3X step 14
  "icon-main-rename": "/data/assets/0/name", // V3X 10
  "icon-main-rename: losses": "/0", // no export spec losses yet: V3X step 10
  "icon-two-variants-rename": "/data/assets/0/name", // V3X 10
  "icon-two-variants-rename: losses": "/0", // no export spec losses yet: V3X step 10
  "lang-macro-not-counted": "/data/extensions/regex_scripts", // V3X 14, then 15
  "lang-macro-not-counted: losses": "/0", // no export spec losses yet: V3X step 14
  "license": "/data/extensions/license/extra", // V3X 6
  "license-no-id": "/data/extensions/license", // V3X 6
  "license-no-id: losses": "/0", // no export spec losses yet: V3X step 6
  "license-wrong-id": "/data/extensions/license", // V3X 6
  "license-wrong-id: losses": "/0", // no export spec losses yet: V3X step 6
  "license-wrong-type": "/data/extensions/license", // V3X 6
  "license-wrong-type: losses": "/0", // no export spec losses yet: V3X step 6
  "license-wrong-url": "/data/extensions/license/url", // V3X 6
  "license-wrong-url: losses": "/0", // no export spec losses yet: V3X step 6
  "license: losses": "/0", // no export spec losses yet: V3X step 6
  "list-items": "/data/alternate_greetings/1", // V3X 3
  "list-items: losses": "/0", // no export spec losses yet: V3X step 3
  "list-items: roundtrip": "/data/source/0", // round trip; V3X 3
  "locale-depth-prompt-wrong-type": "/data/extensions/localizations/locales/es/depth_prompt", // V3X 5
  "locale-depth-prompt-wrong-type: losses": "/0", // no export spec losses yet: V3X step 5
  "locale-wrong-types": "/data/extensions/localizations/locales/de/appearance", // V3X 5
  "locale-wrong-types: losses": "/0", // no export spec losses yet: V3X step 5
  "locale-wrong-types: roundtrip": "/data/localizations/de/appearance", // round trip; V3X 5
  "localizations": "/data/extensions/localizations/locales/es/appearance", // V3X 5
  "localizations-wrong-types": "/data/language", // V3X 5
  "localizations-wrong-types: losses": "/0", // no export spec losses yet: V3X step 5
  "localizations: losses": "/0", // no export spec losses yet: V3X step 5
  "lorebook-entries-items": "/data/character_book/entries/0", // V3X 11
  "lorebook-entries-items: losses": "/0", // no export spec losses yet: V3X step 11
  "lorebook-wrong-fields": "/data/character_book/description", // V3X 11
  "lorebook-wrong-fields: losses": "/0", // no export spec losses yet: V3X step 11
  "lorebook-wrong-fields: roundtrip": "/data/character_book/entries", // round trip; V3X 11
  "lorebook-wrong-type": "/data/character_book", // V3X 11
  "lorebook-wrong-type: losses": "/0", // no export spec losses yet: V3X step 11
  "lorebook: losses": "/0", // no export spec losses yet: V3X step 11
  "missing-required": "/data/alternate_greetings", // V3X 3
  "narration": "/data/extensions/narration/x", // V3X 6
  "narration-wrong-field": "/data/extensions/narration/person", // V3X 6
  "narration-wrong-field: losses": "/0", // no export spec losses yet: V3X step 6
  "narration-wrong-type": "/data/extensions/narration", // V3X 6
  "narration-wrong-type: losses": "/0", // no export spec losses yet: V3X step 6
  "narration: losses": "/0", // no export spec losses yet: V3X step 6
  "no-place-appearance: losses": "/0", // no export spec losses yet: V3X step 14
  "no-place-characters-adult: losses": "/0", // no export spec losses yet: V3X step 14
  "no-place-content-warnings: losses": "/0", // no export spec losses yet: V3X step 14
  "no-place-picture-prompt: losses": "/0", // no export spec losses yet: V3X step 14
  "no-place-scripts": "/data/extensions/regex_scripts", // V3X 14
  "no-place-scripts: losses": "/0", // no export spec losses yet: V3X step 14
  "no-place-variables": "/data/extensions/risuai", // V3X 14
  "no-place-variables: losses": "/0", // no export spec losses yet: V3X step 14
  "no-place-voice: losses": "/0", // no export spec losses yet: V3X step 14
  "no-place-wrong-types: losses": "/0", // no export spec losses yet: V3X step 14
  "nsfw-asset-adult-keeps": "/data/extensions/rating", // V3X 8
  "nsfw-asset-adult-keeps: losses": "/0", // no export spec losses yet: V3X step 8, V3X step 10
  "nsfw-asset-adult-skipped": "/data/assets/0", // V3X 10, then 8
  "nsfw-asset-adult-skipped: losses": "/0", // no export spec losses yet: V3X step 8, V3X step 10
  "nsfw-general-removes": "/data/tags/0", // V3X 9a
  "nsfw-general-removes: losses": "/0", // no export spec losses yet: V3X step 9
  "nsfw-mature-removes": "/data/tags/0", // V3X 9a
  "nsfw-mature-removes: losses": "/0", // no export spec losses yet: V3X step 9
  "pov-empty-genders": "/data/tags/0", // V3X 9b
  "pov-empty-genders: losses": "/0", // no export spec losses yet: V3X step 9
  "pov-empty-genders: roundtrip": "/data/tags/0", // round trip; V3X 9b
  "pov-no-genders": "/data/tags/0", // V3X 9b
  "pov-no-genders: losses": "/0", // no export spec losses yet: V3X step 9
  "pov-nonbinary": "/data/tags/0", // V3X 9b
  "pov-nonbinary: losses": "/0", // no export spec losses yet: V3X step 9
  "pov-remove": "/data/tags/0", // V3X 9b
  "pov-remove: losses": "/0", // no export spec losses yet: V3X step 9
  "rating-invalid": "/data/extensions/rating", // V3X 8
  "rating-invalid: losses": "/0", // no export spec losses yet: V3X step 8
  "rating-raised-absent-adult-asset": "/data/extensions/rating", // V3X 8
  "rating-raised-absent-adult-asset: losses": "/0", // no export spec losses yet: V3X step 8, V3X step 10
  "rating-raised-absent-adult-asset: roundtrip": "/data/rating", // round trip; V3X 8
  "rating-raised-general-adult-asset": "/data/extensions/rating", // V3X 8
  "rating-raised-general-adult-asset: losses": "/0", // no export spec losses yet: V3X step 8, V3X step 10
  "rating-raised-general-adult-asset: roundtrip": "/data/rating", // round trip; V3X 8
  "rating-raised-general-mature-asset": "/data/extensions/rating", // V3X 8
  "rating-raised-general-mature-asset: losses": "/0", // no export spec losses yet: V3X step 8, V3X step 10
  "rating-raised-mature-adult-asset": "/data/extensions/rating", // V3X 8
  "rating-raised-mature-adult-asset: losses": "/0", // no export spec losses yet: V3X step 8, V3X step 10
  "rating-raised-mature-adult-asset: roundtrip": "/data/rating", // round trip; V3X 8
  "refuse-data": "/data", // V3X 1
  "refuse-deep": "/data", // V3X 1
  "refuse-deep-wrong-spec": "/data", // V3X 1
  "refuse-spec": "/data", // V3X 1
  "talkativeness-high": "/data/extensions/talkativeness", // V3X 6
  "talkativeness-high: losses": "/0", // no export spec losses yet: V3X step 6
  "talkativeness-low": "/data/extensions/talkativeness", // V3X 6
  "talkativeness-low: losses": "/0", // no export spec losses yet: V3X step 6
  "talkativeness-string": "/data/extensions/talkativeness", // V3X 6
  "talkativeness-string: losses": "/0", // no export spec losses yet: V3X step 6
  "top-level-keys: losses": "/0", // no export spec losses yet: V3X step 2
  "user-pov-genders-not-list": "/data/extensions/user_pov/genders", // V3X 6
  "user-pov-genders-not-list: losses": "/0", // no export spec losses yet: V3X step 6, V3X step 9
  "user-pov-wrong-fields": "/data/extensions/user_pov/genders/1", // V3X 6
  "user-pov-wrong-fields: losses": "/0", // no export spec losses yet: V3X step 6
  "user-pov-wrong-fields: roundtrip": "/data/user_pov/genders/1", // round trip; V3X 6
  "user-pov-wrong-type": "/data/extensions/user_pov", // V3X 6
  "user-pov-wrong-type: losses": "/0", // no export spec losses yet: V3X step 6
  "wrong-types-fields": "/data/alternate_greetings", // V3X 3
  "wrong-types-fields: losses": "/0", // no export spec losses yet: V3X step 3
  "wrong-types-fields: roundtrip": "/data/creation_date", // round trip; V3X 3
};

function check(name: string, actual: Json, expected: unknown): void {
  const pinned = Object.hasOwn(KNOWN, name) ? KNOWN[name] : undefined;
  if (pinned === undefined) {
    expect(actual).toStrictEqual(expected);
    return;
  }
  const d = firstDiff(actual, expected);
  if (d === null) throw new Error(`${name} is listed as a known difference at ${pinned} but passes; remove the entry`);
  expect(d.pointer, `${name} first differs at ${d.pointer}: ccedit ${JSON.stringify(d.ccedit)}, reference ${JSON.stringify(d.reference)}`).toBe(pinned);
}

/** ccedit's refusal of a write is a WriteError, its counterpart of the reference's CardError. */
const ERROR_NAMES: Record<string, string> = { CardError: "WriteError" };

/** What a container case expects a reader to find (fixtures/README.md, "Container cases"), as observeWrite gives it. */
function expectedFile(c: ExportFileCase): Json {
  const e = c.expect;
  if (e.error !== undefined) return { error: ERROR_NAMES[e.error] ?? e.error };
  const exported = byName.get(e.exported!)!.expected as Json;
  const want = (card: "input" | "exported"): Json => (card === "input" ? (c.input as Json) : exported);
  const version = (card: "input" | "exported"): Json => (card === "input" ? "v4" : (exported as JsonObject).spec_version === "3.1" ? "v3.1" : "v3");
  if (e.kind === "png") {
    const chunks = e.chunks!;
    return {
      chunks: [...(e.kept ?? []), ...chunks.map((k) => ({ type: "tEXt", keyword: k.keyword }))] as unknown as Json,
      endsWithIend: true,
      cards: chunks.map((k) => ({ source: k.keyword, version: version(k.card), card: want(k.card) })),
      version: "v4", v3Errors: [],
    };
  }
  const cardFiles = e.files!.filter((f) => f.card !== undefined).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    files: e.files!.map((f) => f.name), storedAndDated: true,
    cards: cardFiles.map((f) => ({ source: f.name, version: version(f.card!), card: want(f.card!) })),
    version: "v4", assets: (e.assets ?? []).map((path) => ({ path, bytes: new TextDecoder().decode(assetBytes(path)) })), v3Errors: [],
  };
}

/** ccedit's file for a container case: writeCard with the target v4+v31, given the case's picture or asset files. */
function cceditFile(c: ExportFileCase): () => Uint8Array {
  const e = c.expect;
  const input = c.input as JsonObject;
  if (e.kind === "png") {
    const image = e.picture === undefined ? makePng() : pictureWith(e.picture);
    return () => writeCard(input, { image, assets: {} }, "png", { target: "v4+v31" }).bytes;
  }
  const assets = Object.fromEntries((e.assets ?? []).map((path) => [`embeded://${path}`, assetBytes(path)]));
  return () => writeCard(input, { assets }, "charx", { target: "v4+v31" }).bytes;
}

describe("spec export fixtures (fixtures/spec/export)", () => {
  test("every case directory is covered", () => {
    expect(cases).toHaveLength(113);
    expect(fileCases).toHaveLength(9);
  });
  test("every known difference names a test", () => {
    const names = new Set([
      ...cases.flatMap((c) => [c.name, `${c.name}: losses`, ...(c.roundtrip === undefined ? [] : [`${c.name}: roundtrip`])]),
      ...fileCases.map((c) => `files/${c.name}`),
    ]);
    expect(Object.keys(KNOWN).filter((n) => !names.has(n))).toStrictEqual([]);
  });
  for (const c of cases) {
    test(c.name, () => check(c.name, cardOf(exportOf(c.input), c.expected), c.expected));
    test(`${c.name}: losses`, () => check(`${c.name}: losses`, lossesOf(exportOf(c.input)), c.losses));
    if (c.roundtrip !== undefined) test(`${c.name}: roundtrip`, () => check(`${c.name}: roundtrip`, roundTripOf(exportOf(c.input)), c.roundtrip));
  }
  for (const c of fileCases) {
    test(`files/${c.name}`, () => {
      const write = cceditFile(c);
      const observed = observeWrite(c.expect.kind, write);
      if (!Object.hasOwn(observed as JsonObject, "error")) expect(write(), "the same bytes each time").toStrictEqual(write());
      check(`files/${c.name}`, observed, expectedFile(c));
    });
  }
});
