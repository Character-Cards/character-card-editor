import { dictOf, isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { patternProblem } from "../pattern.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "regex-key-invalid";

/** V4 §8.3: with `use_regex` each key (the entry's and its locales') is a `/pattern/flags`; one that doesn't compile
 * never matches. Compiled here, never run. */
export const regexKeyInvalid: LintRule = {
  id: ID,
  maxSeverity: "error",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (entry.use_regex !== true) continue;
      const lists: [string, unknown][] = [[`${path}/keys`, entry.keys]];
      for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
        if (isObject(loc)) lists.push([`${path}${pointer("localizations", tag, "keys")}`, loc.keys]);
      }
      for (const [at, keys] of lists) {
        listed(keys).forEach((k, i) => {
          const problem = typeof k === "string" ? patternProblem(k) : undefined;
          if (problem !== undefined) {
            out.push({ rule: ID, severity: "error", path: `${at}/${i}`, specRef: "§8.3",
              message: `This key is not a valid regular expression, so it never matches: ${problem}` });
          }
        });
      }
    }
    return out;
  },
};
