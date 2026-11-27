import { isObject, listed, type Json, type JsonObject } from "./json.ts";
import type { Change, SpecLoss } from "./model.ts";

/** Collects the changes a lift makes. Ids are stable within a report: `step:path`, then `#2`, `#3`. */
export class Recorder {
  readonly changes: Change[] = [];
  #seen = new Map<string, number>();
  readonly #specLosses: SpecLoss[] = [];

  add(change: Omit<Change, "id">): Change {
    const base = `${change.step}:${change.path}`;
    const n = (this.#seen.get(base) ?? 0) + 1;
    this.#seen.set(base, n);
    const full: Change = { id: n === 1 ? base : `${base}#${n}`, ...change };
    this.changes.push(full);
    return full;
  }

  /** A spec-shaped loss, recorded where the step decides (phase 10 §2.3). `pointer` is into the source document. */
  specLoss(pointer: string, kind: SpecLoss["kind"], rule: string): void {
    this.#specLosses.push({ pointer, kind, rule });
  }

  /** Sorted by pointer, then kind, then rule, each in code-point order (packages/CHOICES.md, "Order" and "Losses,
   * order"); repeats removed. */
  sortedSpecLosses(): SpecLoss[] {
    const seen = new Set<string>();
    return this.#specLosses
      .filter((l) => {
        const k = `${l.pointer}\u0000${l.kind}\u0000${l.rule}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => compareCodePoints(a.pointer, b.pointer) || compareCodePoints(a.kind, b.kind) || compareCodePoints(a.rule, b.rule));
  }
}

const isHigh = (c: number): boolean => c >= 0xd800 && c <= 0xdbff;

/** Compares two strings by Unicode code point, as Python sorts them (packages/CHOICES.md, "Order"), not by UTF-16 code
 * unit as `<` does: a character from U+E000 to U+FFFF sorts before one above U+FFFF. A lone surrogate is its own code
 * point. Walks the units and reads code points only where the strings first differ, so a comparison costs their
 * common prefix and copies nothing (the reference's compareCodePoints, dcf1632). Where the first difference follows a
 * high surrogate, the code point that surrogate starts is compared first: a pair in one string and a lone surrogate in
 * the other differ there (the reference reads the second string's next pair instead, and can call two strings equal). */
export function compareCodePoints(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  if (i === n) return a.length - b.length;
  if (i > 0 && isHigh(a.charCodeAt(i - 1))) {
    const d = a.codePointAt(i - 1)! - b.codePointAt(i - 1)!;
    if (d !== 0) return d;
  }
  return a.codePointAt(i)! - b.codePointAt(i)!;
}

/** Keep a value the conversion drops, under the holder's own `extensions.ccedit.original` (spec §4.3, "loss").
 * Key rule: a card's map (data.extensions.ccedit.original) is keyed from the SOURCE ROOT ("/data/name", "/name",
 * "/data/extensions/talkativeness"; a V1 card has no data, so "/name"). A lorebook's or an entry's map is keyed
 * relative to that source book or entry. */
export function keepOriginal(holder: JsonObject, sourcePointer: string, value: Json): void {
  const own = ownNamespace(holder);
  if (!isObject(own.original)) own.original = {};
  (own.original as JsonObject)[sourcePointer] = value;
}

/** keepOriginal unless an original is already kept under that key: a value an earlier step (a repair) kept is the
 * source's, so a later drop of the value it made must not replace it. */
export function keepOriginalOnce(holder: JsonObject, sourcePointer: string, value: Json): void {
  const kept = ownNamespace(holder).original;
  if (isObject(kept) && Object.hasOwn(kept, sourcePointer)) return;
  keepOriginal(holder, sourcePointer, value);
}

/** The holder's `extensions.ccedit` object (spec §4.3), created when absent. */
export function ownNamespace(holder: JsonObject): JsonObject {
  if (!isObject(holder.extensions)) holder.extensions = {};
  const ext = holder.extensions as JsonObject;
  if (!isObject(ext.ccedit)) ext.ccedit = {};
  return ext.ccedit as JsonObject;
}

/** Name a V4 field the lift built from a source extension in the holder's `extensions.ccedit.derived` (phase 8 §2):
 * v4AsV3 then writes that extension from the field, or drops it when the field is gone. Sorted, de-duplicated. */
export function markDerived(holder: JsonObject, name: string): void {
  const own = ownNamespace(holder);
  const had = listed(own.derived).filter((n): n is string => typeof n === "string");
  own.derived = [...new Set([...had, name])].sort();
}
