import { describe, expect, test } from "vitest";
import { applyGuesses } from "../src/lift/file.ts";
import { liftJson } from "../src/lift/lift.ts";
import type { JsonObject } from "../src/json.ts";
import { expectDisjointJudgements } from "./helpers/judgements.ts";

const v3 = (data: JsonObject) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Brenda", ...data } });
const steps = <T extends { step: string }>(changes: T[]) => changes.filter((c) => c.step.startsWith("macro-tidy"));

describe("upgrade tidies macros", () => {
  test("case fixes are mechanical, broken ones a judgement; the text is tidied", () => {
    const { doc, report } = liftJson(v3({ first_mes: "Hi {{User}}!", description: "{char} and {{Brenda}} and {{USER}}" }));
    const data = doc.data as JsonObject;
    expect(data.first_mes).toBe("Hi {{user}}!");
    expect(data.description).toBe("{{char}} and {{char}} and {{user}}");
    expect(steps(report.changes).map((c) => [c.step, c.kind, c.path, c.message])).toEqual([
      ["macro-tidy.case", "mechanical", "/data/description", "Macros were written in their usual form: {{USER}} → {{user}}."],
      ["macro-tidy.case", "mechanical", "/data/first_mes", "Macros were written in their usual form: {{User}} → {{user}}."],
      ["macro-tidy.broken", "judgement", "/data/description", "These look like misspelt macros and were changed: {char} → {{char}}, {{Brenda}} → {{char}}."],
    ]);
  });

  test("rejecting the judgement restores the broken spelling and keeps the case fix", () => {
    const { doc, report } = liftJson(v3({ description: "{char} {{USER}}" }));
    const rejected = applyGuesses(doc, report, "reject");
    expect((rejected.data as JsonObject).description).toBe("{char} {{user}}");
  });

  test("lorebook entries are tidied, in a card's book and in a standalone V3 lorebook", () => {
    const entry = { keys: ["k"], content: "{{User}} meets {user}", enabled: true, insertion_order: 0, use_regex: false, extensions: {} };
    const card = liftJson(v3({ character_book: { entries: [entry], extensions: {} } }));
    expect(((((card.doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!).content).toBe("{{user}} meets {{user}}");
    const book = liftJson({ spec: "lorebook_v3", data: { name: "B", entries: [entry], extensions: {} } });
    expect((((book.doc.data as JsonObject).entries as JsonObject[])[0]!).content).toBe("{{user}} meets {{user}}");
    expect(steps(book.report.changes).map((c) => c.path)).toEqual(["/data/entries/0/content", "/data/entries/0/content"]);
  });

  test("V4 inputs are not rewritten", () => {
    const four = liftJson(v3({ first_mes: "x" })).doc;
    (four.data as JsonObject).first_mes = "Hi {{User}} {user}";
    const again = liftJson(four);
    expect((again.doc.data as JsonObject).first_mes).toBe("Hi {{User}} {user}");
    expect(steps(again.report.changes)).toEqual([]);
  });

  test("greeting-list items are tidied", () => {
    const { doc, report } = liftJson(v3({ alternate_greetings: ["Hi {{User}}"] }));
    expect((doc.data as JsonObject).alternate_greetings).toEqual(["Hi {{user}}"]);
    expect(steps(report.changes).map((c) => [c.step, c.path])).toEqual([["macro-tidy.case", "/data/alternate_greetings/0"]]);
  });

  test("a V2 entry that Appendix F changes gets case fixes only; no two judgements overlap", () => {
    // position 4 is §13.4 step 6's (mechanical); exclude_recursion is what Appendix F still judges.
    const stEntry = { keys: ["k"], content: "Hi {{User}} and {user}", enabled: true, insertion_order: 0,
      extensions: { position: 4, depth: 2, role: 1, exclude_recursion: true } };
    const v2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "Brenda", character_book: { entries: [stEntry], extensions: {} } } };
    const { doc, report } = liftJson(v2);
    const content = (((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!.content as string;
    expect(content).toBe("@@depth 2\n@@role user\n@@no_recursive_search\nHi {{user}} and {user}");
    expect(report.changes.filter((c) => c.step === "macro-tidy.broken")).toEqual([]);
    expect(report.changes.some((c) => c.step === "appendix-f.sillytavern-entry" && c.kind === "judgement")).toBe(true);
    expectDisjointJudgements(report);
    const rejected = applyGuesses(doc, report, "reject");
    expect((((rejected.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!.content).toBe("@@depth 2\n@@role user\nHi {{user}} and {user}");
  });

  test("a lorebook-v4 input is not rewritten", () => {
    const entry = { keys: ["k"], content: "x", enabled: true, insertion_order: 0, use_regex: false, extensions: {} };
    const four = liftJson({ spec: "lorebook_v3", data: { name: "B", entries: [entry], extensions: {} } }).doc;
    ((four.data as JsonObject).entries as JsonObject[])[0]!.content = "{{User}} meets {user}";
    const again = liftJson(four);
    expect(((again.doc.data as JsonObject).entries as JsonObject[])[0]!.content).toBe("{{User}} meets {user}");
    expect(steps(again.report.changes)).toEqual([]);
  });

  test("system_prompt and post_history_instructions get case fixes only", () => {
    const v2 = (data: JsonObject) => ({ spec: "chara_card_v2", spec_version: "2.0", data: { name: "Brenda", ...data } });
    const plain = liftJson(v2({ system_prompt: "Refer to the user as {user} in replies.", post_history_instructions: "Say {char}." }));
    expect((plain.doc.data as JsonObject).system_prompt).toBe("Refer to the user as {user} in replies.");
    expect((plain.doc.data as JsonObject).post_history_instructions).toBe("Say {char}.");
    expect(plain.report.changes.filter((c) => c.kind === "judgement")).toEqual([]);
    const cased = liftJson(v2({ system_prompt: "Talk to {{User}} about {user}." }));
    expect((cased.doc.data as JsonObject).system_prompt).toBe("Talk to {{user}} about {user}.");
    expect(steps(cased.report.changes).map((c) => [c.step, c.path])).toEqual([["macro-tidy.case", "/data/system_prompt"]]);
  });
});

test("a V2 card with 20,000 SillyTavern entries Appendix F converts lifts under 6,000 ms", () => {
  const entries = Array.from({ length: 20_000 }, (_, i) => ({ keys: [`key ${i}`], content: `{{User}} {user} ${i}`,
    enabled: true, insertion_order: i, extensions: { position: 4, depth: 2, role: 1, exclude_recursion: true } }));
  const v2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "Brenda", character_book: { entries, extensions: {} } } };
  const start = performance.now();
  const { doc, report } = liftJson(v2);
  const took = performance.now() - start;
  const first = (((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!;
  expect(first.content).toBe("@@depth 2\n@@role user\n@@no_recursive_search\n{{user}} {user} 0");
  expect(report.changes.filter((c) => c.step === "macro-tidy.broken")).toEqual([]);
  // About 0.65–0.85 s on a quiet machine; full runs on a loaded machine exceeded 3 s; quadratic regressions took 34 s.
  expect(took).toBeLessThan(6000);
}, 20_000);
