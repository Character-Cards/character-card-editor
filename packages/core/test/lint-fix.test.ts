import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { applyPatch } from "../src/patch.ts";
import { quickFix, RULES, validate } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";
import type { Diagnostic } from "../src/model.ts";

const RULE = "entry-id-missing-or-duplicate";
const entry = (fields: JsonObject = {}): JsonObject => ({ keys: ["castle"], use_regex: false, enabled: true, content: "x", insertion_order: 0, extensions: {}, ...fields });
const card = (entries: JsonObject[]): JsonObject => {
  const doc = liftJson({ spec: "chara_card_v3", data: { name: "M", first_mes: "Hi." } }).doc;
  (doc.data as JsonObject).character_book = { extensions: {}, entries };
  return doc;
};
const book = (entries: JsonObject[]): JsonObject => ({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries } });
const idProblems = (doc: JsonObject, kind: "card" | "lorebook") => validate(doc, kind).filter((d) => d.rule === RULE);

describe("quick fix: entry ids", () => {
  test("the rule offers a fix", () => {
    expect(RULES.find((r) => r.id === RULE)?.fix).toBeTypeOf("function");
  });
  test("a missing id gets entry-<n>, or one from the comment", () => {
    const doc = card([entry({ id: "a" }), entry(), entry({ comment: "The Old Tower" })]);
    const [missing, fromComment] = idProblems(doc, "card");
    expect(quickFix(doc, "card", missing!)).toEqual([{ op: "add", path: "/data/character_book/entries/1/id", value: "entry-2" }]);
    expect(quickFix(doc, "card", fromComment!)).toEqual([{ op: "add", path: "/data/character_book/entries/2/id", value: "the-old-tower" }]);
  });
  test("a duplicate gets an id no other entry has", () => {
    const doc = book([entry({ id: "entry-1" }), entry({ id: "entry-1" }), entry({ id: "entry-1-2" })]);
    const d = idProblems(doc, "lorebook");
    expect(d.map((x) => x.path)).toEqual(["/data/entries/0/id", "/data/entries/1/id"]);
    expect(quickFix(doc, "lorebook", d[1]!)).toEqual([{ op: "add", path: "/data/entries/1/id", value: "entry-2" }]);
    expect(quickFix(doc, "lorebook", d[0]!)).toEqual([{ op: "add", path: "/data/entries/0/id", value: "entry-1-3" }]);
  });
  test("fixing one problem at a time ends with none", () => {
    let doc = card([entry({ id: "a" }), entry({ id: "a", comment: "Castle" }), entry({ comment: "Castle" }), entry(), entry({ id: 7 }), entry({ id: "7" })]);
    for (let round = 0; round < 10; round++) {
      const first = idProblems(doc, "card")[0];
      if (!first) break;
      doc = applyPatch(doc, quickFix(doc, "card", first)!);
    }
    expect(idProblems(doc, "card")).toEqual([]);
    expect(validate(doc, "card")).toEqual([]);
  });
  test("an id that is present but invalid is replaced and kept under extensions.ccedit.original", () => {
    const doc = card([entry({ id: 1.5, extensions: { keep: true } })]);
    const [d] = idProblems(doc, "card");
    expect(d!.message).toBe("This lorebook entry has an invalid id (1.5).");
    const fixed = applyPatch(doc, quickFix(doc, "card", d!)!);
    const e = ((fixed.data as JsonObject).character_book as JsonObject).entries as JsonObject[];
    expect(e[0]!.id).toBe("entry-1");
    expect(e[0]!.extensions).toEqual({ keep: true, ccedit: { original: { "/id": 1.5 } } });
    expect(validate(fixed, "card")).toEqual([]);
  });
  test("message wording: no id vs invalid id", () => {
    const doc = card([entry(), entry({ id: {} }), entry({ id: true })]);
    expect(idProblems(doc, "card").map((x) => x.message)).toEqual([
      "This lorebook entry has no id.",
      "This lorebook entry has an invalid id ({}).",
      "This lorebook entry has an invalid id (true).",
    ]);
  });
  test("no fix for a diagnostic without one", () => {
    const doc = card([]);
    const schema: Diagnostic = { rule: "schema", severity: "error", path: "/data/name", message: "x" };
    expect(quickFix(doc, "card", schema)).toBeUndefined();
    const elsewhere: Diagnostic = { rule: RULE, severity: "error", path: "/data/entries/0/id", message: "x" };
    expect(quickFix(doc, "card", elsewhere)).toBeUndefined();
  });
});
