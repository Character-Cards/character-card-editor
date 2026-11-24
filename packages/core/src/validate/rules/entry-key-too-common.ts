import { listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "entry-key-too-common";
/** English words nearly every message holds (phase 9 §3.2). */
const COMMON = new Set([
  "i", "me", "my", "mine", "you", "your", "yours", "he", "him", "his", "she", "her", "hers", "it", "its", "we", "us",
  "our", "they", "them", "their", "a", "an", "the", "is", "are", "was", "were", "be", "been", "am", "do", "does", "did",
  "have", "has", "had", "and", "or", "but", "if", "so", "of", "to", "in", "on", "at", "for", "with", "as", "by",
  "from", "not", "no", "go", "up", "yes", "ok", "oh", "this", "that", "there", "here", "what", "who", "how", "why",
  "when", "where",
]);
/** One character that is no letter outside Latin, Greek and Cyrillic (so 城 is never short), and no emoji (💟). */
const SHORT = /^(?!\p{Extended_Pictographic})[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{S}]$/u;

/** A key that matches almost every message (phase 9 §3.2): one diagnostic per key, no fix. */
export const entryKeyTooCommon: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (entry.enabled === false || entry.constant === true || entry.use_regex === true) continue;
      listed(entry.keys).forEach((k, i) => {
        if (typeof k !== "string") return;
        const key = k.trim();
        if (key === "" || !(COMMON.has(key.toLowerCase()) || SHORT.test(key))) return;
        out.push({ rule: ID, severity: "warning", path: `${path}/keys/${i}`,
          message: `The key ${JSON.stringify(key)} matches almost every message, so this entry comes in nearly all the time.` });
      });
    }
    return out;
  },
};
