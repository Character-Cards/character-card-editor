import { editLine, parseRun, serializeRun, type DecoratorLine } from "../../decorator-run.ts";
import { knownDecorator } from "../../decorator-table.ts";
import { decoratorValue } from "../../decorators.ts";
import { listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { patternProblem, splitPattern } from "../pattern.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf, entryFor } from "../walk.ts";

const ID = "decorator-unescaped-comma";

/** The value's items as written, split at the commas §9.1 counts (not `\,`), escapes still in. */
function segments(value: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === "\\" && (value[i + 1] === "," || value[i + 1] === "\\")) {
      cur += c + value[++i]!;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}
const unescape = (raw: string) => raw.replace(/\\([,\\])/g, "$1").trim();
const isRegexLiteral = (text: string) => splitPattern(text) !== undefined && patternProblem(text) === undefined;

/** The line's items with every run of items the author clearly meant as one key joined back into one item: the
 * joined text is one of the entry's `keys`, or (with `use_regex`) a valid `/pattern/flags` its first piece is not. */
function intended(line: DecoratorLine, keys: ReadonlySet<string>, regex: boolean): { args: string[]; joined: string[] } {
  const own = line.raw.replace(/\r$/, "").replace(/^@(?=@@)/, "");
  const segs = segments(decoratorValue(own) ?? "");
  const text = (i: number, j: number) => unescape(segs.slice(i, j + 1).join(","));
  /** The longest join that is a key; else, with use_regex, the shortest that completes a pattern. */
  const meant = (i: number): [number, string] | undefined => {
    for (let j = segs.length - 1; j > i; j--) if (keys.has(text(i, j))) return [j, text(i, j)];
    if (!regex || isRegexLiteral(unescape(segs[i]!))) return undefined;
    for (let j = i + 1; j < segs.length; j++) if (isRegexLiteral(text(i, j))) return [j, text(i, j)];
    return undefined;
  };
  const args: string[] = [];
  const joined: string[] = [];
  for (let i = 0; i < segs.length; ) {
    const found = meant(i);
    if (found) {
      args.push(found[1]);
      joined.push(found[1]);
      i = found[0] + 1;
    } else {
      const item = unescape(segs[i]!);
      if (item !== "") args.push(item);
      i++;
    }
  }
  return { args, joined };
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
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      const { keys, regex } = context(entry);
      for (const line of allLines(parseRun(entry.content).lines).filter(isList)) {
        for (const key of intended(line, keys, regex).joined) {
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
      const own = isList(line) ? editLine(line, intended(line, keys, regex).args) : line;
      const next = { ...own, fallbacks: own.fallbacks.map(fixLine) } as DecoratorLine;
      if (own !== line) changed = true;
      return next;
    };
    const lines = run.lines.map(fixLine);
    if (!changed) return undefined;
    return [{ op: "replace", path: d.path, value: serializeRun({ lines, body: run.body }) }];
  },
};
