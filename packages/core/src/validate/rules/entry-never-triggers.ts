import { decoratorName, splitV4 } from "../../decorators.ts";
import { isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "entry-never-triggers";

/** The decorators of an entry's leading run. */
const decoratorsOf = (content: unknown): string[] =>
  typeof content === "string" ? splitV4(content).run.map(decoratorName).filter((n): n is string => n !== null) : [];

/** An enabled entry with no non-blank key, no @@additional_keys, not constant, no @@activate and not vectorized can
 * never come into the chat (phase 9 §3.1). The fix makes its name (else its comment) its key. */
export const entryNeverTriggers: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (entry.enabled === false || entry.constant === true) continue;
      if (listed(entry.keys).some((k) => typeof k === "string" && k.trim() !== "")) continue;
      const decorators = decoratorsOf(entry.content);
      if (decorators.includes("activate") || decorators.includes("additional_keys")) continue;
      if (isObject(entry.extensions) && entry.extensions.vectorized === true) continue;
      out.push({ rule: ID, severity: "warning", path, message: "This entry has no keys and isn't constant, so it never comes into the chat." });
    }
    return out;
  },
  fix(doc, _kind, d) {
    const entry = getAt(doc, d.path);
    if (!isObject(entry)) return undefined;
    const label = [entry.name, entry.comment].find((v): v is string => typeof v === "string" && v.trim() !== "");
    return label === undefined ? undefined : [{ op: "replace", path: `${d.path}/keys`, value: [label.trim()] }];
  },
};
