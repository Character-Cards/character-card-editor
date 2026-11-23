import { liftJson } from "../../src/lift/lift.ts";
import { applyPatch } from "../../src/patch.ts";
import { quickFix, validate, type ValidateOptions } from "../../src/validate/index.ts";
import type { JsonObject } from "../../src/json.ts";
import type { Diagnostic } from "../../src/model.ts";

/** A lorebook entry with every required field; `fields` override them. */
export const entry = (fields: JsonObject = {}): JsonObject => ({
  id: "e", keys: [], use_regex: false, enabled: true, content: "", insertion_order: 0, extensions: {}, ...fields,
});

/** A valid V4 card (lifted from a minimal V3 one) with `data` fields set on top. */
export function card(data: JsonObject = {}): JsonObject {
  const doc = liftJson({ spec: "chara_card_v3", data: { name: "M" } }).doc;
  Object.assign(doc.data as JsonObject, data);
  return doc;
}

/** A card whose lorebook holds `entries`. */
export const withEntries = (...entries: JsonObject[]): JsonObject => card({ character_book: { extensions: {}, entries } });

/** A standalone V4 lorebook holding `entries`. */
export const book = (...entries: JsonObject[]): JsonObject => ({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries } });

/** The diagnostics of one rule. */
export const found = (doc: JsonObject, rule: string, kind: "card" | "lorebook" = "card", options: ValidateOptions = {}): Diagnostic[] =>
  validate(doc, kind, options).filter((d) => d.rule === rule);

/** Applies the quick fix of each diagnostic of `rule`, one at a time, until none is left (at most 10 rounds). */
export function fixAll(doc: JsonObject, rule: string, kind: "card" | "lorebook" = "card"): JsonObject {
  for (let round = 0; round < 10; round++) {
    const first = found(doc, rule, kind)[0];
    if (!first) return doc;
    const ops = quickFix(doc, kind, first);
    if (!ops) throw new Error(`no quick fix for ${JSON.stringify(first)}`);
    doc = applyPatch(doc, ops);
  }
  throw new Error(`${rule} still reported after 10 fixes`);
}

/** The content of entry `i` of a card's lorebook. */
export const contentOf = (doc: JsonObject, i = 0): unknown =>
  (((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[i]!.content;
