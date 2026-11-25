import { parseRun, serializeRun, type DecoratorLine } from "../../decorator-run.ts";
import { knownDecorator } from "../../decorator-table.ts";
import { decoratorValue, splitList } from "../../decorators.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf, entryFor } from "../walk.ts";

const ID = "decorator-empty-list-item";

/** The value's items as written (escapes still in), split at the commas §9.1 counts. */
function segments(value: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === "\\" && (value[i + 1] === "," || value[i + 1] === "\\")) cur += c + value[++i]!;
    else if (c === ",") (out.push(cur), (cur = ""));
    else cur += c;
  }
  out.push(cur);
  return out;
}
const blank = (item: string) => item.trim() === "";
/** The line's text without its `\r` and with a fallback's extra `@`, as decoratorValue reads it. */
const ownText = (line: DecoratorLine) => line.raw.replace(/\r$/, "").replace(/^@(?=@@)/, "");
const isList = (line: DecoratorLine) => line.kind === "known" && knownDecorator(line.name)?.shape === "list";
/** A list line with an empty item beside at least one that has text (only empty items is decorator-bad-value). */
const hasEmptyItems = (line: DecoratorLine) => isList(line) && line.args.some((a) => a.trim() === "") && line.args.some((a) => a.trim() !== "");
const allLines = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l) => [l, ...allLines(l.fallbacks)]);

/** The line with its empty items removed; every other character of the line (spacing, escapes, a `\r`) is kept. */
function withoutEmptyItems(line: DecoratorLine): DecoratorLine {
  const own = ownText(line);
  const value = decoratorValue(own) ?? "";
  const start = (line.raw.startsWith("@@@") ? 1 : 0) + own.length - value.length;
  const kept = segments(value).filter((s) => !blank(s)).join(",").replace(/^ +/, "");
  const raw = `${line.raw.slice(0, start)}${kept}${line.raw.endsWith("\r") ? "\r" : ""}`;
  return { ...line, raw, args: splitList(kept) };
}

/** V4 §9.1 and packages/CHOICES.md, "Lists": an empty item in a list value is kept as an item, though it can match
 * nothing; most often a trailing or doubled comma. */
export const decoratorEmptyListItem: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      for (const line of allLines(parseRun(entry.content).lines).filter(hasEmptyItems)) {
        out.push({ rule: ID, severity: "warning", path: `${path}/content`, specRef: "§9.1",
          message: `@@${line.name} has an empty item (a trailing or doubled comma); it matches nothing.` });
      }
    }
    return out;
  },
  /** Removes the empty items of every list decorator of the entry. */
  fix(doc, kind, d) {
    const at = entryFor(doc, kind, d.path);
    if (!at || d.path !== `${at.path}/content` || typeof at.entry.content !== "string") return undefined;
    const run = parseRun(at.entry.content);
    let changed = false;
    const fixLine = (line: DecoratorLine): DecoratorLine => {
      const own = hasEmptyItems(line) ? withoutEmptyItems(line) : line;
      if (own !== line) changed = true;
      return { ...own, fallbacks: own.fallbacks.map(fixLine) } as DecoratorLine;
    };
    const lines = run.lines.map(fixLine);
    if (!changed) return undefined;
    return [{ op: "replace", path: d.path, value: serializeRun({ lines, body: run.body }) }];
  },
};
