import { parseRun, serializeRun, type DecoratorLine } from "../../decorator-run.ts";
import { knownDecorator } from "../../decorator-table.ts";
import { decoratorValue, splitList } from "../../decorators.ts";
import { listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { patternProblem, splitPattern } from "../pattern.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf, entryFor } from "../walk.ts";

const ID = "decorator-unescaped-comma";

/** The value's items as written, split at the commas §9.1 counts (not `\,`), escapes still in. `end` is where the
 * item stops in the value: the index of the comma after it (or the value's length for the last). */
function segments(value: string): { text: string; end: number }[] {
  const out: { text: string; end: number }[] = [];
  let cur = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === "\\" && (value[i + 1] === "," || value[i + 1] === "\\")) {
      cur += c + value[++i]!;
    } else if (c === ",") {
      out.push({ text: cur, end: i });
      cur = "";
    } else cur += c;
  }
  out.push({ text: cur, end: value.length });
  return out;
}
const unescape = (raw: string) => raw.replace(/\\([,\\])/g, "$1").trim();
const isRegexLiteral = (text: string) => splitPattern(text) !== undefined && patternProblem(text) === undefined;
/** The line's text without its `\r` and with a fallback's extra `@`, as decoratorValue reads it. */
const ownText = (line: DecoratorLine) => line.raw.replace(/\r$/, "").replace(/^@(?=@@)/, "");

/** The runs of items the author clearly meant as one key, each as [first item, last item, the joined key]: the
 * joined text is one of the entry's `keys`, or (with `use_regex`) a valid `/pattern/flags` its first piece is not. */
function intended(line: DecoratorLine, keys: ReadonlySet<string>, regex: boolean): [number, number, string][] {
  const segs = segments(decoratorValue(ownText(line)) ?? "").map((s) => s.text);
  const text = (i: number, j: number) => unescape(segs.slice(i, j + 1).join(","));
  /** The longest join that is a key; else, with use_regex, the shortest that completes a pattern. */
  const meant = (i: number): number | undefined => {
    for (let j = segs.length - 1; j > i; j--) if (keys.has(text(i, j))) return j;
    if (!regex || isRegexLiteral(unescape(segs[i]!))) return undefined;
    for (let j = i + 1; j < segs.length; j++) if (isRegexLiteral(text(i, j))) return j;
    return undefined;
  };
  const runs: [number, number, string][] = [];
  for (let i = 0; i < segs.length; ) {
    const j = meant(i);
    if (j === undefined) i++;
    else {
      runs.push([i, j, text(i, j)]);
      i = j + 1;
    }
  }
  return runs;
}

/** The line with `\,` written for the commas inside each meant run; every other character of the line, empty items,
 * spacing and escapes included, stays as it was. The same line back when there is nothing to escape. */
function escapeRuns(line: DecoratorLine, runs: [number, number, string][]): DecoratorLine {
  if (runs.length === 0) return line;
  const own = ownText(line);
  const value = decoratorValue(own) ?? "";
  // The value ends the line's own text; a fallback's raw text has one more "@" in front.
  const start = (line.raw.startsWith("@@@") ? 1 : 0) + own.length - value.length;
  const segs = segments(value);
  const commas = new Set(runs.flatMap(([i, j]) => segs.slice(i, j).map((s) => start + s.end)));
  const raw = line.raw.split("").map((c, at) => (commas.has(at) ? "\\," : c)).join("");
  return { ...line, raw, args: splitList(decoratorValue(ownText({ ...line, raw })) ?? "") };
}

const isList = (line: DecoratorLine) => line.kind === "known" && knownDecorator(line.name)?.shape === "list";
const allLines = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l) => [l, ...allLines(l.fallbacks)]);
const context = (entry: JsonObject) => ({
  keys: new Set(listed(entry.keys).flatMap((k) => (typeof k === "string" && k.trim() !== "" ? [k.trim()] : []))),
  regex: entry.use_regex === true,
});

/** V4 §9.1: in a list value a comma separates items unless written `\,`. Flags an item split at a comma the author
 * plainly meant inside one key. */
export const decoratorUnescapedComma: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      const { keys, regex } = context(entry);
      for (const line of allLines(parseRun(entry.content).lines).filter(isList)) {
        for (const [, , key] of intended(line, keys, regex)) {
          out.push({ rule: ID, severity: "warning", path: `${path}/content`, specRef: "§9.1",
            message: `@@${line.name} splits ${JSON.stringify(key)} at a comma; write the comma as \\, to keep it one key.` });
        }
      }
    }
    return out;
  },
  /** Escapes those commas in every list decorator of the entry. */
  fix(doc, kind, d) {
    const at = entryFor(doc, kind, d.path);
    if (!at || d.path !== `${at.path}/content` || typeof at.entry.content !== "string") return undefined;
    const { keys, regex } = context(at.entry);
    const run = parseRun(at.entry.content);
    let changed = false;
    const fixLine = (line: DecoratorLine): DecoratorLine => {
      const own = isList(line) ? escapeRuns(line, intended(line, keys, regex)) : line;
      const next = { ...own, fallbacks: own.fallbacks.map(fixLine) } as DecoratorLine;
      if (own !== line) changed = true;
      return next;
    };
    const lines = run.lines.map(fixLine);
    if (!changed) return undefined;
    return [{ op: "replace", path: d.path, value: serializeRun({ lines, body: run.body }) }];
  },
};
