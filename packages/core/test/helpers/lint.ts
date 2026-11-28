import { liftJson } from "../../src/lift/lift.ts";
import { applyPatch } from "../../src/patch.ts";
import { expect } from "vitest";
import { quickFix, RULES, validate, type ValidateOptions } from "../../src/validate/index.ts";
import type { JsonObject } from "../../src/json.ts";
import type { Diagnostic, Severity } from "../../src/model.ts";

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

const RANK: Record<Severity, number> = { info: 0, warning: 1, error: 2 };

/** Phase 8 §3, checked on every lint fixture: no rule reports above its maxSeverity, and `only: "errors"` (the
 * autosave summary's run) finds exactly the errors a full run finds. Returns the full run. */
export function checkedValidate(doc: JsonObject, kind: "card" | "lorebook", options: ValidateOptions = {}): Diagnostic[] {
  const all = validate(doc, kind, options);
  for (const d of all) {
    const rule = RULES.find((r) => r.id === d.rule);
    if (rule) expect(RANK[d.severity], `${d.rule} reported ${d.severity} above its maxSeverity`).toBeLessThanOrEqual(RANK[rule.maxSeverity]);
  }
  expect(validate(doc, kind, { ...options, only: "errors" })).toEqual(all.filter((d) => d.severity === "error"));
  return all;
}

/** The diagnostics of one rule. */
export const found = (doc: JsonObject, rule: string, kind: "card" | "lorebook" = "card", options: ValidateOptions = {}): Diagnostic[] =>
  checkedValidate(doc, kind, options).filter((d) => d.rule === rule);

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

/** The text rules' scan cap: remote-image-link, repeated-text and greeting-holds-definitions skip a longer text (each
 * rule's "not checked" test pins it). */
export const TEXT_CAP = 200_000;

/** A lint cost test's input, checked to be within TEXT_CAP: past it the rule skips the text, and the test would time
 * the skip instead of the scan (phase 19 final re-review R2). The check is a length compare, so it costs nothing. */
export function scanned(text: string): string {
  expect(text.length, "a cost test's input is within the scan cap").toBeLessThanOrEqual(TEXT_CAP);
  return text;
}
