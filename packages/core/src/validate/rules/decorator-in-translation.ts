import { bodyText, parseRun } from "../../decorator-run.ts";
import { dictOf, isObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { entryFor, entriesOf } from "../walk.ts";

const ID = "decorator-in-translation";

/** The entry's translated contents that begin with decorators: [tag, pointer, content]. */
function found(entryPath: string, locales: unknown): [string, string, string][] {
  return Object.entries(dictOf(locales)).flatMap(([tag, loc]) => {
    const content = isObject(loc) ? loc.content : undefined;
    return typeof content === "string" && parseRun(content).lines.length > 0
      ? [[tag, `${entryPath}${pointer("localizations", tag, "content")}`, content] as [string, string, string]] : [];
  });
}

/** V4 §8.6: decorators are written in the entry's own content only; a translated content MUST NOT begin with them. */
export const decoratorInTranslation: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      for (const [tag, at] of found(path, entry.localizations)) {
        out.push({ rule: ID, severity: "warning", path: at, specRef: "§8.6",
          message: `The ${tag} translation begins with decorators; they are written in the entry's own content only, and readers ignore them here.` });
      }
    }
    return out;
  },
  /** Removes the leading run and the empty lines after it from that translation. None when the text left would
   * start with `@@`: only a blank line before it keeps it text, and a fixed translation never starts with one. */
  fix(doc, kind, d) {
    const at = entryFor(doc, kind, d.path);
    const hit = at && found(at.path, at.entry.localizations).find(([, p]) => p === d.path);
    if (!hit) return undefined;
    const text = bodyText(parseRun(hit[2]));
    return text.startsWith("@@") ? undefined : [{ op: "replace", path: d.path, value: text }];
  },
};
