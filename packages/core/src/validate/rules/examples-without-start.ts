import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "examples-without-start";
const START = /^[ \t]*<start>[ \t]*$/im;

/** Example dialogue with no <START> line is read as one block (phase 9 §3.3); the fix puts one on top. */
export const examplesWithoutStart: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const text = cardData(doc, kind)?.mes_example;
    if (typeof text !== "string" || text.trim() === "" || START.test(text)) return [];
    return [{ rule: ID, severity: "info", path: "/data/mes_example",
      message: "SillyTavern reads example dialogue as blocks that each begin with <START>; this has none, so it's read as one block." }];
  },
  fix(doc, kind, d) {
    const text = cardData(doc, kind)?.mes_example;
    if (d.path !== "/data/mes_example" || typeof text !== "string" || START.test(text)) return undefined;
    return [{ op: "replace", path: d.path, value: `<START>\n${text}` }];
  },
};
