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

/** A content split at its run of decorators: `body` is the text after the separator that ends the run's last line,
 * exactly as it was, or null when nothing follows (no line break after the run, or an empty content). */
export interface RunParts {
  run: string[];
  body: string | null;
}

/** §13.4 step 8 (V3 reading): the lines starting with `@@` before the first other line that isn't empty, each with
 * trailing whitespace removed; empty lines before and between them are dropped, and what follows the last of them is
 * kept as it was. Without such lines the whole content is the body. */
export function gatherV3(content: string): RunParts {
  const lines = content.split("\n");
  const first = lines.findIndex((l) => l.trim() !== "" && !l.startsWith("@@"));
  const end = first < 0 ? lines.length : first;
  let last = -1;
  for (let i = 0; i < end; i++) if (lines[i]!.startsWith("@@")) last = i;
  if (last < 0) return { run: [], body: content === "" ? null : content };
  const run = lines.slice(0, end).filter((l) => l.startsWith("@@")).map((l) => l.replace(/\s+$/u, ""));
  return { run, body: last + 1 < lines.length ? lines.slice(last + 1).join("\n") : null };
}

/** The unbroken run of `@@` lines at the very start of a V4 content, and exactly what follows it (as gatherV3). */
export function leadingRun(content: string): RunParts {
  const lines = content.split("\n");
  let i = 0;
  while (i < lines.length && lines[i]!.startsWith("@@")) i++;
  if (i === 0) return { run: [], body: content === "" ? null : content };
  return { run: lines.slice(0, i), body: i < lines.length ? lines.slice(i).join("\n") : null };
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

/** §13.4 step 8: the run at the start, then what followed it, unchanged (no blank line is added). */
export function joinContent(run: readonly string[], body: string | null): string {
  if (run.length === 0) return body ?? "";
  return run.join("\n") + (body === null ? "" : `\n${body}`);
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
