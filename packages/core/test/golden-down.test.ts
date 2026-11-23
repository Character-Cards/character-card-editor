import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { getAt, isObject, listed, liftJson, pointer, v4AsV3, type Json, type JsonObject } from "../src/index.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const root = new URL("../../../fixtures/golden/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const inputs = readdirSync(new URL("inputs/", root)).filter((f) => f.endsWith(".json")).sort();

/** The corpus cards with none of 3.1's keys and no {{lang}}: "3.0" by CHANGES_V4 §12 (DIFFERENCES.md item 5). */
const V30 = new Set([
  "v2-card", "v3-book-fields", "v3-lorebook-decorators", "v3-lorebook-ids", "v3-lorebook-position", "v3-lorebook-secondary",
  "v3-minimal", "v3-nulls-and-types", "v3-placeholders", "v3-st-risu-extensions", "v3-talkativeness-bad",
]);
const CARD_V4_ONLY = ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice"];
const ASSET_V4_ONLY = ["alt", "rating", "credit", "license", "localizations"];

/** card_v4.py's v4_as_v3 output with the divergences fixtures/golden/DIFFERENCES.md lists (items 5-8) applied. */
function asTs(name: string, expected: JsonObject): JsonObject {
  const out = structuredClone(expected);
  const data = out.data as JsonObject;
  const ext = data.extensions as JsonObject;
  out.spec_version = V30.has(name) ? "3.0" : "3.1"; // 5
  for (const a of [...listed(data.assets), ...listed(ext.asset_info)]) if (isObject(a) && a.type === "inline") a.type = "x-risu-asset"; // 6
  for (const k of CARD_V4_ONLY) delete data[k]; // 7
  for (const a of listed(data.assets)) if (isObject(a)) for (const k of ASSET_V4_ONLY) delete a[k];
  const book = data.character_book;
  if (isObject(book)) {
    delete book.localizations;
    for (const e of listed(book.entries)) {
      const locs = isObject(e) && isObject(e.extensions) ? e.extensions.localizations : undefined;
      for (const loc of isObject(locs) ? Object.values(locs) : []) {
        if (!isObject(loc)) continue;
        delete loc.secondary_keys; // 7: V4's additional_keys, which card_v4.py renames
        delete loc.base_hash; // 8
      }
    }
  }
  const home = ext.localizations;
  for (const loc of isObject(home) && isObject(home.locales) ? Object.values(home.locales) : []) {
    if (!isObject(loc) || !isObject(loc.meta)) continue;
    delete loc.meta.base_hashes; // 8
    if (!Object.keys(loc.meta).length) delete loc.meta;
  }
  return out;
}

/** The V4 pointers of the values asTs deletes as "no place in V3" (items 7), read off Python's output. */
function deleted(expected: JsonObject): string[] {
  const out: string[] = [];
  const data = expected.data as JsonObject;
  for (const k of CARD_V4_ONLY) if (Object.hasOwn(data, k)) out.push(pointer("data", k));
  listed(data.assets).forEach((a, i) => {
    if (isObject(a)) for (const k of ASSET_V4_ONLY) if (Object.hasOwn(a, k)) out.push(pointer("data", "assets", i, k));
  });
  const book = data.character_book;
  if (isObject(book)) {
    if (Object.hasOwn(book, "localizations")) out.push(pointer("data", "character_book", "localizations"));
    listed(book.entries).forEach((e, i) => {
      const locs = isObject(e) && isObject(e.extensions) ? e.extensions.localizations : undefined;
      for (const [tag, loc] of Object.entries(isObject(locs) ? locs : {})) {
        if (isObject(loc) && Object.hasOwn(loc, "secondary_keys")) out.push(pointer("data", "character_book", "entries", i, "localizations", tag, "additional_keys"));
      }
    });
  }
  return out;
}

describe("golden: TS v4AsV3 equals card_v4.py v4_as_v3, with DIFFERENCES.md applied", () => {
  for (const file of inputs) {
    const name = file.replace(/\.json$/, "");
    test(file, () => {
      const v4 = liftJson(read(`inputs/${file}`), { appendixF: false }).doc;
      const { doc, changes } = v4AsV3(v4, "card");
      expect(withoutOwn(doc)).toStrictEqual(asTs(name, read(`expected/${name}.v31.json`) as JsonObject));
      expect(changes.every((c) => c.kind === "info")).toBe(true);
      // What was kept is exactly the V4 value at its pointer.
      const kept = (((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject | undefined)?.v4;
      for (const [at, value] of Object.entries(isObject(kept) ? kept : {})) expect(getAt(v4, at)).toStrictEqual(value as Json);
      // And the other way: every value asTs deletes from Python's output was kept, so a silent drop fails here.
      const have = new Set(Object.keys(isObject(kept) ? kept : {}));
      const gone = deleted(read(`expected/${name}.v31.json`) as JsonObject);
      for (const at of gone) expect(have, at).toContain(at);
    });
  }
});
