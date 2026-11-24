import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { getAt, isObject, liftJson, v4AsV3, type Json, type JsonObject, pointer, listed } from "../src/index.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const root = new URL("../../../fixtures/golden/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const inputs = readdirSync(new URL("inputs/", root)).filter((f) => f.endsWith(".json")).sort();
const UPDATE = process.env["CCEDIT_UPDATE_DOWN"] === "1";

const CARD_V4_ONLY = ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice"];
const ASSET_V4_ONLY = ["alt", "rating", "credit", "license", "localizations"];

/** The V4 pointers of the values V3 has no place for, read off the lifted V4 card. */
function unplaced(v4: JsonObject): string[] {
  const out: string[] = [];
  const data = v4.data as JsonObject;
  for (const k of CARD_V4_ONLY) if (Object.hasOwn(data, k)) out.push(pointer("data", k));
  listed(data.assets).forEach((a, i) => {
    if (isObject(a)) for (const k of ASSET_V4_ONLY) if (Object.hasOwn(a, k)) out.push(pointer("data", "assets", i, k));
  });
  const book = data.character_book;
  if (isObject(book)) {
    if (Object.hasOwn(book, "localizations")) out.push(pointer("data", "character_book", "localizations"));
    listed(book.entries).forEach((e, i) => {
      const locs = isObject(e) && isObject(e.localizations) ? e.localizations : undefined;
      for (const [tag, loc] of Object.entries(locs ?? {})) {
        if (isObject(loc) && Object.hasOwn(loc, "additional_keys")) out.push(pointer("data", "character_book", "entries", i, "localizations", tag, "additional_keys"));
      }
    });
  }
  return out;
}

describe("golden: v4AsV3 of the lifted corpus equals the frozen V3.1 output (CCEDIT_UPDATE_DOWN=1 rewrites it)", () => {
  for (const file of inputs) {
    const name = file.replace(/\.json$/, "");
    test(file, () => {
      const v4 = liftJson(read(`inputs/${file}`), { appendixF: false }).doc;
      const { doc, changes } = v4AsV3(v4, "card");
      const actual = withoutOwn(doc);
      if (UPDATE) {
        writeFileSync(new URL(`expected/${name}.v31.json`, root), JSON.stringify(actual, null, 2) + "\n");
        return;
      }
      expect(actual).toStrictEqual(read(`expected/${name}.v31.json`));
      expect(changes.every((c) => c.kind === "info")).toBe(true);
      // What was kept is exactly the V4 value at its pointer.
      const kept = (((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject | undefined)?.v4;
      for (const [at, value] of Object.entries(isObject(kept) ? kept : {})) expect(getAt(v4, at)).toStrictEqual(value as Json);
      // And the other way: every value V3 has no place for was kept, so a silent drop fails here.
      const have = new Set(Object.keys(isObject(kept) ? kept : {}));
      for (const at of unplaced(v4)) expect(have, at).toContain(at);
    });
  }
});
