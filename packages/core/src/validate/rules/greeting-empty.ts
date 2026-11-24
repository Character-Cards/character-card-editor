import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "greeting-empty";
const filled = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";

/** No first message and no alternate greeting: the chat starts empty (phase 9 §3.4). Advice: some cards mean it. */
export const greetingEmpty: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data || filled(data.first_mes)) return [];
    if (Array.isArray(data.alternate_greetings) && data.alternate_greetings.some(filled)) return [];
    return [{ rule: ID, severity: "info", path: "/data/first_mes", message: "The chat starts with no message from the character." }];
  },
};
