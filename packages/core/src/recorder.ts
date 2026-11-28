import { isObject, listed, type Json, type JsonObject } from "./json.ts";
import type { Change, SpecLoss } from "./model.ts";
import { ReadError } from "./errors.ts";

/** The most items a loss report holds, and the most UTF-16 units its pointers hold in all (packages/CHOICES.md, "Loss
 * reports"; the reference's MAX_LOSSES and MAX_LOSS_POINTER_CHARS). A pointer repeats every token above it, and the
 * author picks them, so a report's size doesn't follow the input's. */
export const MAX_LOSSES = 1_000_000;
export const MAX_LOSS_POINTER_CHARS = 16_000_000;
/** The reference's refusal text. */
export const TOO_MANY_LOSSES = `more than ${MAX_LOSSES} losses, or more than ${MAX_LOSS_POINTER_CHARS} characters of loss pointers`;

export interface RecorderOptions {
  /** Hold the record to the loss budget: past it, `specLoss` (and with `countChanges`, `add`) throws
   * ReadError("too-large", TOO_MANY_LOSSES). Each spec loss counts once, and its pointer's length. */
  budget?: boolean;
  /** With the budget, each change counts too, and its path's length (ccedit's extras: the repair notes). */
  countChanges?: boolean;
}

/** The order of the sorted runs below, which only has to tell items apart: by the pointer's length first, then by
 * UTF-16 unit, which the engine compares itself (the reference's losses.ts `order`). */
const unitOrder = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);
const runOrder = (a: SpecLoss, b: SpecLoss): number =>
  a.pointer.length - b.pointer.length || unitOrder(a.pointer, b.pointer) || unitOrder(a.kind, b.kind) || unitOrder(a.rule, b.rule);

/** Whether a sorted run holds the item (a binary search). */
function holds(run: readonly SpecLoss[], item: SpecLoss): boolean {
  let lo = 0;
  let hi = run.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const c = runOrder(run[mid]!, item);
    if (c === 0) return true;
    if (c < 0) lo = mid + 1;
    else hi = mid;
  }
  return false;
}

/** Merges two sorted runs that share no item. */
function merge(a: readonly SpecLoss[], b: readonly SpecLoss[]): SpecLoss[] {
  const out: SpecLoss[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) out.push(runOrder(a[i]!, b[j]!) <= 0 ? a[i++]! : b[j++]!);
  while (i < a.length) out.push(a[i++]!);
  while (j < b.length) out.push(b[j++]!);
  return out;
}

/** A 32-bit FNV-1a hash of a string's UTF-16 units: the Map of change ids is keyed on it, never on the text (V8 hashes
 * a string past 16,383 characters by its length alone, so such keys of one length all collide). */
function hashText(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Collects the changes a lift makes. Ids are stable within a report: `step:path`, then `#2`, `#3`. With a budget the
 * record counts what it holds as it records, and refuses past the loss budget. */
export class Recorder {
  readonly changes: Change[] = [];
  /** The change ids given so far, by the hash of `step:path`: each bucket holds the bases with that hash and their
   * count. */
  readonly #ids = new Map<number, { base: string; n: number }[]>();
  // The spec losses in sorted runs, each longer than the next, with no Map keyed on the pointer's text: a new item is a
  // run of one, merged into the one before it that isn't longer; so there are at most about 20 runs, and an add costs
  // a binary search in each (the reference's Losses).
  readonly #runs: SpecLoss[][] = [];
  readonly #budget: boolean;
  readonly #countChanges: boolean;
  #count = 0;
  #chars = 0;

  constructor(options: RecorderOptions = {}) {
    this.#budget = options.budget === true;
    this.#countChanges = this.#budget && options.countChanges === true;
  }

  /** Counts one item of `chars` pointer characters against the budget; throws past it. */
  #spend(chars: number): void {
    if (!this.#budget) return;
    if (this.#count + 1 > MAX_LOSSES || this.#chars + chars > MAX_LOSS_POINTER_CHARS) throw new ReadError("too-large", TOO_MANY_LOSSES);
    this.#count++;
    this.#chars += chars;
  }

  add(change: Omit<Change, "id">): Change {
    if (this.#countChanges) this.#spend(change.path.length);
    const base = `${change.step}:${change.path}`;
    const h = hashText(base);
    let bucket = this.#ids.get(h);
    if (bucket === undefined) this.#ids.set(h, (bucket = []));
    let slot = bucket.find((b) => b.base === base);
    if (slot === undefined) bucket.push((slot = { base, n: 0 }));
    const n = ++slot.n;
    const full: Change = { id: n === 1 ? base : `${base}#${n}`, ...change };
    this.changes.push(full);
    return full;
  }

  /** A spec-shaped loss, recorded where the step decides (phase 10 §2.3). `pointer` is into the source document. A
   * repeat is held once. */
  specLoss(pointer: string, kind: SpecLoss["kind"], rule: string): void {
    // Before the searches, which read the pointer: one this long is in no run.
    if (this.#budget && pointer.length > MAX_LOSS_POINTER_CHARS) throw new ReadError("too-large", TOO_MANY_LOSSES);
    const item: SpecLoss = { pointer, kind, rule };
    for (const run of this.#runs) if (holds(run, item)) return;
    this.#spend(pointer.length);
    let run: SpecLoss[] = [item];
    while (this.#runs.length > 0 && this.#runs[this.#runs.length - 1]!.length <= run.length) run = merge(this.#runs.pop()!, run);
    this.#runs.push(run);
  }

  /** Sorted by pointer, then kind, then rule, each in code-point order (packages/CHOICES.md, "Order" and "Losses,
   * order"); each held once. */
  sortedSpecLosses(): SpecLoss[] {
    return this.#runs.flat().sort((a, b) => compareCodePoints(a.pointer, b.pointer) || compareCodePoints(a.kind, b.kind) || compareCodePoints(a.rule, b.rule));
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
