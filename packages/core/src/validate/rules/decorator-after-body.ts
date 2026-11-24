import { bodyText, parseRun, serializeRun, withBodyText, withLines, type DecoratorLine } from "../../decorator-run.ts";
import { decoratorName } from "../../decorators.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf, entryFor } from "../walk.ts";

const ID = "decorator-after-body";
const noCr = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line);
const isDecoratorLine = (line: string) => decoratorName(noCr(line)) !== null;

/** The `@@name` lines of the entry's text (after its leading run), each with the `@@@` lines right after it. */
function lateLines(content: string): { groups: string[][]; kept: string[] } {
  const lines = parseRun(content).body.split("\n");
  const groups: string[][] = [];
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!isDecoratorLine(line)) {
      kept.push(line);
      continue;
    }
    const group = [line];
    while (i + 1 < lines.length && lines[i + 1]!.startsWith("@@@")) group.push(lines[++i]!);
    groups.push(group);
  }
  return { groups, kept };
}

/** V4 §9.1: only the unbroken run of `@@` lines at the very start of `content` are decorators; an `@@name` line after
 * the text has begun is text. */
export const decoratorAfterBody: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      const { groups } = lateLines(entry.content);
      if (groups.length === 0) continue;
      const first = JSON.stringify(noCr(groups[0]![0]!));
      const message = groups.length === 1
        ? `${first} comes after the entry's text, so it is text and not a decorator.`
        : `${groups.length} lines starting with @@ come after the entry's text (${first}, …), so they are text and not decorators.`;
      out.push({ rule: ID, severity: "warning", path: `${path}/content`, specRef: "§9.1", message });
    }
    return out;
  },
  /** Moves every such line (with its `@@@` fallbacks) to the end of the leading run. */
  fix(doc, kind, d) {
    const at = entryFor(doc, kind, d.path);
    if (!at || d.path !== `${at.path}/content` || typeof at.entry.content !== "string") return undefined;
    const run = parseRun(at.entry.content);
    const { groups, kept } = lateLines(at.entry.content);
    if (groups.length === 0) return undefined;
    const moved: DecoratorLine[] = groups.flatMap((g) => parseRun(g.join("\n")).lines);
    const rest = kept.join("\n");
    const text = run.lines.length > 0 ? bodyText({ lines: run.lines, body: rest }) : rest.replace(/^(?:[ \t]*\r?\n)+/, "");
    const lines = run.lines.length > 0 ? withLines(run, [...run.lines, ...moved]) : { lines: moved, body: "" };
    const value = serializeRun(withBodyText(lines, text));
    return [{ op: "replace", path: d.path, value }];
  },
};
