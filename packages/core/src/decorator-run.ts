import { decoratorName, decoratorValue, joinList, splitList } from "./decorators.ts";
import { knownDecorator, type KnownDecoratorName } from "./decorator-table.ts";

/** One line of an entry's leading `@@` run (V4 §9.1), with the `@@@` fallback lines that follow it (§9.2).
 * `raw` is the line exactly as read (a CRLF file's `\r` included); it is what serializeRun writes. */
export type DecoratorLine =
  | { kind: "known"; name: KnownDecoratorName; args: string[]; fallbacks: DecoratorLine[]; raw: string }
  | { kind: "unknown"; name: string; args: string[]; fallbacks: DecoratorLine[]; raw: string };

/** `body` is everything after the run, starting with the line break that ends its last line ("" when the content
 * is only the run); with no run it is the whole content. That keeps serializeRun exact: see bodyText for the text. */
export interface DecoratorRun {
  lines: DecoratorLine[];
  body: string;
}

const isFallback = (text: string) => text.startsWith("@@@");

/** Reads one run line. A line that starts with `@@` but has no valid name (`@@Bad`, `@@`) is an "unknown" line named
 * by what follows the `@@` up to the first space, so it is kept and shown, never dropped. */
function readLine(raw: string): DecoratorLine {
  const text = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
  const own = isFallback(text) ? text.slice(1) : text; // "@@@x 1" reads as "@@x 1"
  const name = decoratorName(own);
  if (name === null) {
    const rest = own.slice(2);
    const space = rest.indexOf(" ");
    return { kind: "unknown", name: space < 0 ? rest : rest.slice(0, space), args: space < 0 ? [] : [rest.slice(space + 1)], fallbacks: [], raw };
  }
  const value = decoratorValue(own);
  const known = knownDecorator(name);
  if (!known) return { kind: "unknown", name, args: value === undefined ? [] : [value], fallbacks: [], raw };
  const args = known.shape === "list" ? splitList(value ?? "") : value === undefined ? [] : [value];
  return { kind: "known", name: known.name as KnownDecoratorName, args, fallbacks: [], raw };
}

/** The leading run of `content` (§9.1): the unbroken lines at the very start that begin with `@@`. Each `@@@` line
 * becomes a fallback of the decorator before it (§9.2); a `@@@` line with none before it stays a line of its own. */
export function parseRun(content: string): DecoratorRun {
  const all = content.split("\n");
  let n = 0;
  while (n < all.length && all[n]!.startsWith("@@")) n++;
  if (n === 0) return { lines: [], body: content };
  const lines: DecoratorLine[] = [];
  for (const raw of all.slice(0, n)) {
    const line = readLine(raw);
    const owner = lines.at(-1);
    if (isFallback(raw) && owner) owner.fallbacks.push(line);
    else lines.push(line);
  }
  const runLength = all.slice(0, n).join("\n").length;
  return { lines, body: content.slice(runLength) };
}

const flat = (line: DecoratorLine): string[] => [line.raw, ...line.fallbacks.flatMap(flat)];

/** The content again. Lines keep their `raw` text, so serializeRun(parseRun(c)) === c for every c. A body that does
 * not start with a line break (one written by an editor, not by parseRun) is put after an empty line. */
export function serializeRun(run: DecoratorRun): string {
  if (run.lines.length === 0) return run.body;
  const head = run.lines.flatMap(flat).join("\n");
  if (run.body === "" || run.body.startsWith("\n")) return head + run.body;
  return `${head}\n\n${run.body}`;
}

/** The canonical text of a decorator line (without the extra `@` of a fallback): `@@name`, then a space and the
 * value; a known list decorator's items are joined with the §9.1 escapes. */
export function formatLine(line: Omit<DecoratorLine, "raw">): string {
  if (line.args.length === 0) return `@@${line.name}`;
  const list = line.kind === "known" && knownDecorator(line.name)?.shape === "list";
  return `@@${line.name} ${list ? joinList(line.args) : line.args.join(" ")}`;
}

const sameArgs = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The line with new arguments. Unchanged arguments give the line back as it is (its raw text kept); otherwise
 * `raw` becomes formatLine(...), with the extra `@` when the line is a fallback and the `\r` of a CRLF line kept. */
export function editLine(line: DecoratorLine, args: string[]): DecoratorLine {
  if (sameArgs(line.args, args)) return line;
  const next = { ...line, args: [...args] };
  return { ...next, raw: (isFallback(line.raw) ? "@" : "") + formatLine(next) + (line.raw.endsWith("\r") ? "\r" : "") };
}

/** The entry's text as an application uses it (§9.1): the body without the empty lines directly after the run. */
export function bodyText(run: DecoratorRun): string {
  if (run.lines.length === 0) return run.body;
  return run.body.replace(/^\n(?:[ \t]*\r?\n)*/, "").replace(/^[ \t]*\r?$/, "");
}

const GAP = /^\n(?:[ \t]*\r?\n)*/;
const flatLines = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l) => [l, ...flatLines(l.fallbacks)]);
const usesCrlf = (run: DecoratorRun) => flatLines(run.lines).some((l) => l.raw.endsWith("\r")) || run.body.includes("\r\n");

/** The run with `text` as the entry's text, keeping the empty lines that separated the old text from the run.
 * Text that starts with `@@` always gets an empty line before it, so it stays text (§9.1). */
export function withBodyText(run: DecoratorRun, text: string): DecoratorRun {
  if (run.lines.length === 0) return { lines: run.lines, body: text.startsWith("@@") ? `\n${text}` : text };
  if (text === "") return { lines: run.lines, body: "" };
  const crlf = usesCrlf(run);
  const own = GAP.exec(run.body)?.[0];
  let gap = own !== undefined && (own.indexOf("\n", 1) >= 0 || bodyText(run) !== "") ? own : crlf ? "\n\r\n" : "\n\n";
  if (text.startsWith("@@") && gap.indexOf("\n", 1) < 0) gap += crlf ? "\r\n" : "\n";
  return { lines: run.lines, body: gap + text };
}

const withCr = (line: DecoratorLine): DecoratorLine => ({
  ...line, raw: line.raw.endsWith("\r") ? line.raw : `${line.raw}\r`,
});

/** The run with other decorator lines. Removing the last one also drops the empty lines that followed the run;
 * text that then starts with `@@` keeps an empty line before it. In CRLF content, lines new to the run get `\r\n`. */
export function withLines(run: DecoratorRun, lines: DecoratorLine[]): DecoratorRun {
  if (lines.length === 0) {
    const text = bodyText(run);
    return { lines, body: text.startsWith("@@") ? `\n${text}` : text };
  }
  const crlf = usesCrlf(run);
  const body = run.lines.length > 0 || run.body === "" ? run.body : `${crlf ? "\n\r\n" : "\n\n"}${run.body}`;
  if (!crlf) return { lines, body };
  const old = new Set(flatLines(run.lines).map((l) => l.raw));
  const fix = (l: DecoratorLine): DecoratorLine => ({ ...(old.has(l.raw) ? l : withCr(l)), fallbacks: l.fallbacks.map(fix) });
  return { lines: lines.map(fix), body };
}
