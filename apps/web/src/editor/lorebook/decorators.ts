import {
  argProblem, editLine, EXCLUSIVE_PAIRS, FORCING_ORDER, formatLine, knownDecorator, parseRun, PLACEMENT_ORDER, REPEATABLE, withLines,
  type DecoratorLine, type DecoratorRun, type KnownDecoratorName,
} from "@ccedit/core";

/** Decorators the form edits (main §6.1). Every other line (rare or unknown ones, repeats, values that aren't
 * valid, §9.2) stays an editable raw line. */
export const FORM_DECORATORS: ReadonlySet<KnownDecoratorName> = new Set<KnownDecoratorName>([
  ...PLACEMENT_ORDER.flat(), "role",
  "additional_keys", "exclude_keys", "exclude_keys_all", "probability",
  ...EXCLUSIVE_PAIRS.flat(), "no_recursive_search",
  ...FORCING_ORDER,
]);

const repeatable = (name: string): boolean => (REPEATABLE as readonly string[]).includes(name);

/** Whether a line is one the form has a control for, with a valid value (core argProblem). */
function fitsForm(line: DecoratorLine): boolean {
  if (line.kind !== "known" || !FORM_DECORATORS.has(line.name)) return false;
  const k = knownDecorator(line.name);
  return k !== undefined && argProblem(k, line.args) === undefined;
}

/** For each line, whether the form shows it: the first line of each name when it fits; every line of a
 * repeatable decorator (@@additional_keys: each line is a condition of its own, V4 §9.3) that fits. A first
 * line that doesn't fit makes the later lines of its name raw too: the first is the one an application uses. */
export function formLines(run: DecoratorRun): boolean[] {
  const seen = new Set<string>();
  return run.lines.map((line) => {
    if (repeatable(line.name)) return fitsForm(line);
    if (seen.has(line.name)) return false;
    seen.add(line.name);
    return fitsForm(line);
  });
}

const indexOf = (run: DecoratorRun, name: string): number => {
  const shown = formLines(run);
  return run.lines.findIndex((l, i) => shown[i] && l.name === name);
};

/** The form's line for `name`, if the run has one. */
export const formLine = (run: DecoratorRun, name: string): DecoratorLine | undefined => run.lines[indexOf(run, name)];
export const argOf = (run: DecoratorRun, name: string): string | undefined => formLine(run, name)?.args[0];
export const hasFlag = (run: DecoratorRun, name: string): boolean => formLine(run, name) !== undefined;
/** The run has a line of `name` that the form can't show, so the form must not add a second one. */
export const hasRawLine = (run: DecoratorRun, name: string): boolean => {
  const shown = formLines(run);
  return run.lines.some((l, i) => !shown[i] && l.name === name);
};

export function newLine(name: KnownDecoratorName, args: string[]): DecoratorLine {
  const line = { kind: "known" as const, name, args, fallbacks: [] };
  return { ...line, raw: formatLine(line) };
}

/** Set the value of `name` (undefined removes its line). Other lines keep their raw text; an unchanged value keeps this one's. */
export function setDecorator(run: DecoratorRun, name: KnownDecoratorName, args: string[] | undefined): DecoratorRun {
  const i = indexOf(run, name);
  const lines = [...run.lines];
  if (args === undefined) {
    if (i < 0) return run;
    lines.splice(i, 1);
  } else if (i >= 0) {
    lines[i] = editLine(lines[i]!, args);
  } else {
    lines.push(newLine(name, args));
  }
  return withLines(run, lines);
}

export const setFlag = (run: DecoratorRun, name: KnownDecoratorName, on: boolean): DecoratorRun =>
  on === hasFlag(run, name) ? run : setDecorator(run, name, on ? [] : undefined);

/** One of an EXCLUSIVE_PAIRS pair (or neither): keep or add `chosen`, remove the other. */
export function setOneOf(run: DecoratorRun, names: readonly KnownDecoratorName[], chosen: KnownDecoratorName | undefined): DecoratorRun {
  let next = run;
  for (const n of names) next = setFlag(next, n, n === chosen);
  return next;
}

/** The @@additional_keys conditions, each with its line index. */
export function conditions(run: DecoratorRun): { index: number; keys: string[] }[] {
  const shown = formLines(run);
  return run.lines.flatMap((l, index) => (shown[index] && l.name === "additional_keys" ? [{ index, keys: l.args }] : []));
}

/** Edit condition line `index` (no keys removes it) or, with index undefined, add a condition at the end. */
export function setCondition(run: DecoratorRun, index: number | undefined, keys: string[]): DecoratorRun {
  const lines = [...run.lines];
  if (index === undefined) {
    if (keys.length === 0) return run;
    lines.push(newLine("additional_keys", keys));
  } else if (keys.length === 0) {
    lines.splice(index, 1);
  } else {
    lines[index] = editLine(lines[index]!, keys);
  }
  return withLines(run, lines);
}

/** The text of one line with its fallbacks, as the raw editor shows it. */
export const lineText = (line: DecoratorLine): string => {
  const flat = (l: DecoratorLine): string[] => [l.raw, ...l.fallbacks.flatMap(flat)];
  return flat(line).join("\n");
};

/** Replace line `index` by the lines typed for it (empty removes it); with index undefined, add them at the end.
 * Throws when the text isn't decorator lines. */
export function replaceRaw(run: DecoratorRun, index: number | undefined, text: string): DecoratorRun {
  const t = text.replace(/\n+$/, "");
  let typed: DecoratorLine[] = [];
  if (t.trim() !== "") {
    const parsed = parseRun(t);
    if (parsed.lines.length === 0 || parsed.body.trim() !== "") throw new Error("Each line must start with @@ (or @@@ for a fallback).");
    typed = parsed.lines;
  }
  const lines = [...run.lines];
  if (index === undefined) lines.push(...typed);
  else lines.splice(index, 1, ...typed);
  return withLines(run, lines);
}

/** §9.3 "Which one applies", from core PLACEMENT_ORDER: in a chat context the ranks give position, depth,
 * reverse_depth; in a text context position, instruct_depth, reverse_instruct_depth. The first present one
 * applies; a decorator is set aside when, in every context it belongs to, an earlier one is present. */
export function placementSetAside(run: DecoratorRun): Set<string> {
  const contexts = [0, 1].map((c) => PLACEMENT_ORDER.map((rank) => rank[Math.min(c, rank.length - 1)]!));
  const aside = new Set<string>();
  const counted = new Map<string, { contexts: number; aside: number }>();
  for (const order of contexts) {
    const present = order.filter((n) => hasFlag(run, n));
    present.forEach((n, i) => {
      const c = counted.get(n) ?? { contexts: 0, aside: 0 };
      c.contexts++;
      if (i > 0) c.aside++;
      counted.set(n, c);
    });
  }
  for (const [n, c] of counted) if (c.aside === c.contexts) aside.add(n);
  return aside;
}

/** §9.3 forcing, from core FORCING_ORDER: the first present one decides; every later one is set aside. */
export function forcingSetAside(run: DecoratorRun): Set<string> {
  const present = FORCING_ORDER.filter((n) => hasFlag(run, n));
  return new Set(present.slice(1));
}
