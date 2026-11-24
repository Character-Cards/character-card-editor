/** Decorator lines of a lorebook entry's content (§9). */
export interface ContentParts {
  run: string[];
  body: string;
}

const DECORATOR = /^@@([a-z0-9_]+)(?: ([^\n]*))?$/;

/** The name of a decorator line, or null for a fallback (`@@@`) or a line that isn't one. */
export function decoratorName(line: string): string | null {
  return DECORATOR.exec(line)?.[1] ?? null;
}
export function decoratorValue(line: string): string | undefined {
  return DECORATOR.exec(line)?.[2];
}

/** §13.4 step 6 (V3 reading, as card_v4.py v4_entry): the `@@` lines before the first other non-empty line,
 * each with trailing whitespace removed; the body is everything from that line on. */
export function gatherV3(content: string): ContentParts {
  const lines = content.split("\n");
  let first = lines.findIndex((l) => l.trim() !== "" && !l.startsWith("@@"));
  // Whitespace-only content with no decorators is kept as it is: there is no text to find, and nothing is dropped.
  if (first < 0 && !lines.some((l) => l.startsWith("@@"))) return { run: [], body: content };
  if (first < 0) first = lines.length;
  const run = lines.slice(0, first).filter((l) => l.startsWith("@@")).map((l) => l.replace(/\s+$/u, ""));
  return { run, body: lines.slice(first).join("\n") };
}

/** §9.1 (V4 reading): the unbroken run of `@@` lines at the very start, then any empty lines after it. */
export function splitV4(content: string): ContentParts {
  const lines = content.split("\n");
  let i = 0;
  while (i < lines.length && lines[i]!.startsWith("@@")) i++;
  let j = i;
  if (i > 0) while (j < lines.length && lines[j]!.trim() === "") j++;
  return { run: lines.slice(0, i), body: lines.slice(j).join("\n") };
}

/** The content card_v4.py writes: the run, a blank line when there is body text, then the body. */
export function joinContent(run: readonly string[], body: string): string {
  if (run.length === 0) return body;
  return run.join("\n") + (body.trim() !== "" ? "\n\n" : "") + body.replace(/^\n+/, "");
}

/** without_decorators: a translated content without its leading run and the empty lines after it (§8.6). */
export function withoutDecorators(text: string): string {
  const lines = text.split("\n");
  if (!lines[0]?.startsWith("@@")) return text;
  while (lines.length && lines[0]!.startsWith("@@")) lines.shift();
  while (lines.length && lines[0]!.trim() === "") lines.shift();
  return lines.join("\n");
}

/** A list value (§9.1): `\,` is a comma inside an item, `\\` a backslash; spaces around items are not part of them. */
export function splitList(value: string): string[] {
  const items: string[] = [];
  let cur = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    const next = value[i + 1];
    if (c === "\\" && (next === "," || next === "\\")) {
      cur += next;
      i++;
    } else if (c === ",") {
      items.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  items.push(cur.trim());
  return items.filter((s) => s !== "");
}

export const escapeItem = (item: string): string => item.replace(/\\/g, "\\\\").replace(/,/g, "\\,");
export const joinList = (items: readonly string[]): string => items.map(escapeItem).join(",");
