// The spec's app reader cases (fixtures/spec/apps, references/app-readers.md): ccedit's World Info and Agnai importers
// give the V4 card the reference app reader gives followed by toV4, and do not import what the reader refuses.
import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { detect, liftJson, readsDirectly, ReadError, unpack, validate, type Json } from "../src/index.ts";
import { toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const APPS = fileURLToPath(new URL("../../../fixtures/spec/apps/", import.meta.url));
const casesOf = (reader: string): string[] =>
  readdirSync(join(APPS, reader)).filter((c) => statSync(join(APPS, reader, c)).isDirectory()).sort();
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

/** The form ccedit's importer for each reader gives (detect.ts). */
const FORM = { "st-world-info": "st-world-info", agnai: "agnai-character" } as const;

/** A refused case that another of ccedit's importers reads: an Agnai memory book, a format the reference does not read
 * (phase 11 §1.2, ruling (b); cross-check-known.ts lists it as "ccedit-only format"). */
const OTHER_IMPORTER: Readonly<Record<string, string>> = { "agnai/refuse-other-kind": "agnai-memory" };

/** ccedit's lift of an app case's input, with the case's file name. */
function liftCase(dir: string, extras: boolean): ReturnType<typeof liftJson> {
  const bytes = new Uint8Array(readFileSync(join(dir, "input.json")));
  let options: { name?: unknown } = {};
  try { options = readJson(join(dir, "options.json")) as { name?: unknown }; } catch { /* no options */ }
  const fileName = typeof options.name === "string" ? `${options.name}.json` : undefined;
  return liftJson(unpack(bytes).chosen.json, { extras, ...(fileName === undefined ? {} : { fileName }) });
}

/**
 * ccedit's import of an app case: the card, or how it refused. Refused is a ReadError, or the file read by ccedit's
 * core reader as a card or lorebook of the spec's own (as the reference's detectApp hands such a file to the core), or
 * the one named exception in OTHER_IMPORTER.
 */
function importCase(reader: keyof typeof FORM, name: string): { card: Json } | { refused: string } | { otherForm: string } {
  try {
    const lifted = liftCase(join(APPS, reader, name), false);
    const form = lifted.report.form;
    if (form === FORM[reader]) return { card: withoutOwn(lifted.doc) };
    if (readsDirectly(form)) return { refused: `read by the core: ${form}` };
    if (OTHER_IMPORTER[`${reader}/${name}`] === form) return { refused: `ccedit-only format: ${form}` };
    return { otherForm: form };
  } catch (e) {
    if (e instanceof ReadError) return { refused: e.message };
    throw e;
  }
}

for (const reader of ["st-world-info", "agnai"] as const) {
  describe(`app reader cases: ${reader}`, () => {
    test.each(casesOf(reader))("%s", (name) => {
      const expected = readJson(join(APPS, reader, name, "expected.json")) as Record<string, unknown>;
      const got = importCase(reader, name);
      if (Object.hasOwn(expected, "error")) {
        expect(got).toHaveProperty("refused");
        return;
      }
      const v4 = toV4(expected);
      expect(v4.error).toBeUndefined();
      // Compared as JSON values (app-readers.md, Convention 3): -0 equals 0, as the expected file writes it.
      const asJson = (v: unknown): unknown => JSON.parse(JSON.stringify(v));
      expect(asJson(got)).toStrictEqual({ card: asJson(v4.card) });
    });
    // With ccedit's extras on (the default), the output still passes the V4 schema.
    const read = casesOf(reader).filter((name) => !Object.hasOwn(readJson(join(APPS, reader, name, "expected.json")) as object, "error"));
    test.each(read)("%s, extras on: no schema error", (name) => {
      const lifted = liftCase(join(APPS, reader, name), true);
      expect(validate(lifted.doc, lifted.kind).filter((d) => d.rule === "schema" && d.severity === "error")).toEqual([]);
    });
  });
}

test("the named exception is a refused case", () => {
  for (const key of Object.keys(OTHER_IMPORTER)) {
    expect(Object.hasOwn(readJson(join(APPS, key, "expected.json")) as object, "error"), key).toBe(true);
  }
});

/** The Backyard cases at the vendored commit: ccedit has no Backyard importer (phase 11 user decision). */
const BYAF_CASES = [
  "author-not-object", "background", "background-missing", "background-not-picture", "byte-order-mark",
  "character-bad-utf8", "character-keys", "example-messages", "first-messages", "full", "images", "lore-items",
  "lore-none", "loss-order", "manifest-bad-utf8", "manifest-lists", "minimal", "names-display-empty",
  "names-only-display", "names-same", "no-scenario", "placeholders", "refuse-character-missing",
  "refuse-character-path", "refuse-character-unreadable", "refuse-character-version", "refuse-charx",
  "refuse-charx-v4", "refuse-manifest-array", "refuse-manifest-not-json", "refuse-manifest-too-deep",
  "refuse-manifest-two-boms", "refuse-no-characters", "refuse-no-manifest", "refuse-not-zip",
  "refuse-scenario-version", "refuse-too-many-images", "refuse-too-many-lore-items", "refuse-version-2", "refuse-version-missing", "refuse-version-string",
  "refuse-version-true", "scenarios", "scenarios-not-array", "settings-none", "settings-set", "version-float",
  "wrong-types",
];

describe("app reader cases: byaf", () => {
  test("the Backyard cases are skipped by name; a re-vendor that changes them fails here", () => {
    expect(casesOf("byaf")).toStrictEqual(BYAF_CASES);
  });
  test.skip.each(BYAF_CASES)("byaf/%s (no Backyard importer)", () => {});
});

interface DetectRow { file?: string; text?: string; json?: unknown; expect: string | null; why: string }
const ROWS = (readJson(join(APPS, "detect.json")) as { cases: DetectRow[] }).cases;
/** Rows whose input is a Backyard archive: ccedit has no Backyard reader, so they are not run. */
const isByaf = (r: DetectRow): boolean => r.file?.startsWith("byaf/") === true;

/** What ccedit detects, as the reference's detectApp names it: World Info, an Agnai character, or neither. */
function cceditApp(row: DetectRow): string | null {
  let form: string;
  try {
    const json = row.json !== undefined
      ? row.json
      : unpack(row.file !== undefined ? new Uint8Array(readFileSync(join(APPS, row.file))) : new TextEncoder().encode(row.text)).chosen.json;
    form = detect(json).form;
  } catch (e) {
    if (e instanceof ReadError) return null;
    throw e;
  }
  return form === "st-world-info" ? "st-world-info" : form === "agnai-character" ? "agnai" : null;
}

describe("detectApp table (World Info and Agnai)", () => {
  test.each(ROWS.filter((r) => !isByaf(r)).map((r) => [r.why, r] as const))("%s", (_, row) => {
    expect(cceditApp(row)).toBe(row.expect);
  });
  test("the rows not run are exactly the Backyard archives", () => {
    expect(ROWS.filter(isByaf).map((r) => r.file)).toStrictEqual([
      "byaf/full/input.byaf", "byaf/refuse-manifest-not-json/input.byaf", "byaf/refuse-charx/input.byaf",
      "byaf/refuse-charx-v4/input.byaf", "byaf/refuse-no-manifest/input.byaf", "byaf/refuse-not-zip/input.byaf",
    ]);
  });
});
