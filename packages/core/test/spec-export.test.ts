// The spec's V4 to V3 export cases (fixtures/spec/export, references/v3-export.md): ccedit's export with extras off is
// the reference export, card, loss report and refusals, except the differences listed below. The lists are strict
// both ways and pin where each case first differs: an unlisted difference fails, a listed case that passes fails, and
// so does a listed one that first differs anywhere else.
import { describe, expect, test } from "vitest";
import { liftJson, v4AsV3, writeCard, WriteError, type DownResult, type Json, type JsonObject } from "../src/index.ts";
import { firstDiff } from "./helpers/first-diff.ts";
import { assetBytes, observeWrite, pictureWith } from "./helpers/export-files.ts";
import { lessLosses } from "./helpers/less-losses.ts";
import { makePng } from "./helpers/png.ts";
import { exportV3, toV4, writeCharxWithV3 } from "./helpers/reference.ts";
import { exportCases, exportFileCases, type ExportCase, type ExportFileCase } from "./helpers/spec-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const cases = exportCases();
const fileCases = exportFileCases();
const byName = new Map(cases.map((c) => [c.name, c]));
const isRefusal = (c: ExportCase): boolean => Object.hasOwn(c.expected as JsonObject, "error");

/** ccedit's refusal (references/v3-export.md Step 1, Convention 9): a WriteError thrown, the input unchanged, and no
 * result, so no loss report. */
interface Refused { refused: string; error: unknown; unchanged: boolean }
/** ccedit's export of a case's input with extras off, or what it threw (a refusal). */
function exportOf(input: unknown): DownResult | Refused {
  const before = structuredClone(input);
  try { return v4AsV3(input as JsonObject, "card", { extras: false }); } catch (e) {
    return { refused: e instanceof Error ? e.message : String(e), error: e, unchanged: firstDiff(input, before) === null };
  }
}
/** A refusal as the case writes it, `{ error }`: the reason when ccedit's message names it, else the whole message;
 * and anything else about it that is not as Convention 9 says. */
const refusal = (r: Refused, expected: unknown): Json => {
  const reason = (expected as { error?: unknown }).error;
  return {
    error: typeof reason === "string" && r.refused.includes(reason) ? reason : r.refused,
    ...(r.error instanceof WriteError ? {} : { notWriteError: String(r.error) }),
    ...(r.unchanged ? {} : { inputChanged: true }),
  };
};
const cardOf = (r: ReturnType<typeof exportOf>, expected: unknown): Json => ("refused" in r ? refusal(r, expected) : withoutOwn(r.doc));
/** A refused input has no loss report: its losses.json is []. */
const lossesOf = (r: ReturnType<typeof exportOf>): Json => ("refused" in r ? [] : (r.specLosses as unknown as Json));
/** ccedit's round trip: its V3 export, without ccedit's own keys, read back by ccedit with extras off. */
const roundTripOf = (r: ReturnType<typeof exportOf>): Json =>
  "refused" in r ? { refused: r.refused } : withoutOwn(liftJson(withoutOwn(r.doc), { extras: false }).doc);
/** The round trip a case expects: its roundtrip.json, or else the input less its losses, labelled 4.0 (the fixtures'
 * README, "Export cases"; references/v3-export.md, "The round trip", rules 1 and 2). */
const roundTripWanted = (c: ExportCase): unknown =>
  c.roundtrip ?? lessLosses(c.input as JsonObject, c.losses as { pointer: string; kind: string }[], c.expected as JsonObject);

/**
 * The differences at character-card-specs 6cabd10 (phase 12 Task 0; Tasks 1 and 2 brought steps 1 to 10 to the reference),
 * by test name, with the pointer where each first differs (sorted keys, as in the cross-check). `<case>` is the card,
 * `<case>: losses` the loss report, `<case>: roundtrip` the round trip (every case Step 1 doesn't refuse: against its
 * roundtrip.json, or else the input less its losses), `files/<case>` a container case. The comment names the V3X step
 * (references/v3-export.md) that decides the first difference; a `losses` entry names the rules of the case's
 * losses.json that ccedit's export doesn't report yet (steps 1 to 10 report). The task that fixes one removes it.
 */
const KNOWN: Record<string, string> = {
  "entry-defaults": "/data/character_book/entries/0/content", // V3X 12
  "entry-extensions-localizations: losses": "/0", // not reported yet: V3X step 12
  "entry-localizations-wrong": "/data/character_book/entries/0/localizations", // V3X 13
  "entry-localizations-wrong: losses": "/0", // not reported yet: V3X step 13
  "entry-localizations-wrong: roundtrip": "/data/character_book/entries/0/localizations", // round trip; V3X 13
  "entry-localizations: losses": "/0", // not reported yet: V3X step 13
  "entry-removed-keys": "/data/character_book/entries/0/position", // V3X 12
  "entry-removed-keys: losses": "/0", // not reported yet: V3X step 12
  "entry-removed-keys: roundtrip": "/data/character_book/entries/0/content", // round trip; V3X 12 (position and secondary_keys copied, read back as decorators)
  "entry-wrong-types": "/data/character_book/entries/0/case_sensitive", // V3X 12
  "entry-wrong-types: losses": "/0", // not reported yet: V3X step 12
  "entry-wrong-types: roundtrip": "/data/character_book/entries/0/case_sensitive", // round trip; V3X 12
  "files/charx-full": "/cards/0/card/data/extensions/regex_scripts", // V3X 14
  "files/png-chunks-removed": "/chunks/3/keyword", // Files, PNG 2 (R13): chara-ext-asset_ chunks kept
  "files/png-full": "/cards/1/card/data/extensions/regex_scripts", // V3X 14
  "full": "/data/extensions/regex_scripts", // V3X 14
  "full: losses": "/0/pointer", // not reported yet: V3X step 11, V3X step 13, V3X step 14 (first /data/appearance)
  "full: roundtrip": "/data/extensions/regex_scripts", // round trip; V3X 14
  "lang-macro-not-counted": "/data/extensions/regex_scripts", // V3X 14, then 15
  "lang-macro-not-counted: losses": "/0", // not reported yet: V3X step 14
  "lang-macro-not-counted: roundtrip": "/data/extensions/regex_scripts", // round trip; V3X 14
  "localizations-empty: roundtrip": "/data/localizations", // round trip; ccedit's lift reads extensions.localizations {"locales": {}} back as no localizations, toV4 as {} (the export is the reference's, V3X 5)
  "lorebook-entries-items": "/data/character_book/entries/0", // V3X 11
  "lorebook-entries-items: losses": "/0", // not reported yet: V3X step 11
  "lorebook-wrong-fields": "/data/character_book/description", // V3X 11
  "lorebook-wrong-fields: losses": "/0", // not reported yet: V3X step 11
  "lorebook-wrong-fields: roundtrip": "/data/character_book/entries", // round trip; V3X 11
  "lorebook-wrong-type": "/data/character_book", // V3X 11
  "lorebook-wrong-type: losses": "/0", // not reported yet: V3X step 11
  "lorebook: losses": "/0", // not reported yet: V3X step 11
  "no-place-appearance: losses": "/0", // not reported yet: V3X step 14
  "no-place-characters-adult: losses": "/0", // not reported yet: V3X step 14
  "no-place-content-warnings: losses": "/0", // not reported yet: V3X step 14
  "no-place-picture-prompt: losses": "/0", // not reported yet: V3X step 14
  "no-place-scripts": "/data/extensions/regex_scripts", // V3X 14
  "no-place-scripts: losses": "/0", // not reported yet: V3X step 14
  "no-place-scripts: roundtrip": "/data/extensions/regex_scripts", // round trip; V3X 14
  "no-place-variables": "/data/extensions/risuai", // V3X 14
  "no-place-variables: losses": "/0", // not reported yet: V3X step 14
  "no-place-variables: roundtrip": "/data/extensions/risuai", // round trip; V3X 14
  "no-place-voice: losses": "/0", // not reported yet: V3X step 14
  "no-place-wrong-types: losses": "/0", // not reported yet: V3X step 14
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

/**
 * The reason a refused container case names (its README.md): Step 1's error when the export refuses the card, else
 * the asset path the core's CHARX rules refuse (the one path the reference's writer refuses on its own).
 */
function refusalReason(c: ExportFileCase): string {
  const refused = exportV3(c.input as never).error;
  if (refused !== undefined) return refused;
  const paths = (c.expect.assets ?? []).filter((path) => {
    try { writeCharxWithV3(c.input as never, [{ path, bytes: assetBytes(path) }]); return false; } catch { return true; }
  });
  if (paths.length !== 1) throw new Error(`files/${c.name}: no single refused asset path (${paths.join(", ")})`);
  return paths[0]!;
}
/** A write's observed value with the message of a refusal as its reason: the case's reason when the message names
 * it, else the whole message. */
function observedFile(c: ExportFileCase, observed: Json): Json {
  if (typeof observed !== "object" || observed === null || Array.isArray(observed) || !Object.hasOwn(observed, "error")) return observed;
  const { message, ...rest } = observed;
  const reason = c.expect.error === undefined ? undefined : refusalReason(c);
  return { ...rest, reason: typeof message === "string" && reason !== undefined && message.includes(reason) ? reason : (message ?? null) };
}

/** What a container case expects a reader to find (fixtures/README.md, "Container cases"), as observeWrite gives it. */
function expectedFile(c: ExportFileCase): Json {
  const e = c.expect;
  if (e.error !== undefined) return { error: ERROR_NAMES[e.error] ?? e.error, reason: refusalReason(c) };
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
      ...cases.flatMap((c) => [c.name, `${c.name}: losses`, ...(isRefusal(c) ? [] : [`${c.name}: roundtrip`])]),
      ...fileCases.map((c) => `files/${c.name}`),
    ]);
    expect(Object.keys(KNOWN).filter((n) => !names.has(n))).toStrictEqual([]);
  });
  test("the round trip without roundtrip.json is the input less its losses: the reference's toV4 of expected.json gives it", () => {
    const without = cases.filter((c) => c.roundtrip === undefined && !isRefusal(c));
    expect(without.length).toBeGreaterThan(0);
    for (const c of without) expect(toV4(c.expected as never).card, c.name).toStrictEqual(roundTripWanted(c));
  });
  for (const c of cases) {
    test(c.name, () => check(c.name, cardOf(exportOf(c.input), c.expected), c.expected));
    test(`${c.name}: losses`, () => check(`${c.name}: losses`, lossesOf(exportOf(c.input)), c.losses));
    if (!isRefusal(c)) test(`${c.name}: roundtrip`, () => check(`${c.name}: roundtrip`, roundTripOf(exportOf(c.input)), roundTripWanted(c)));
  }
  for (const c of fileCases) {
    test(`files/${c.name}`, () => {
      const write = cceditFile(c);
      const observed = observeWrite(c.expect.kind, write);
      if (!Object.hasOwn(observed as JsonObject, "error")) expect(write(), "the same bytes each time").toStrictEqual(write());
      check(`files/${c.name}`, observedFile(c, observed), expectedFile(c));
    });
  }
});
