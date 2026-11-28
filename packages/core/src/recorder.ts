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
/** The change counter's limits (ccedit's extras: the repair notes), twice the spec budget's. A change that records the
 * original of a value already counted as a spec loss (`add`'s `paired`) is not counted again, so the counter holds only
 * the repairs the extras steps add on their own; past it the refusal is ccedit's own, TOO_MANY_CHANGES. Through a file
 * (8 MiB at most) it can't be reached; a value given in code with more than 2,000,000 repair-only changes can. */
export const MAX_CHANGES = 2 * MAX_LOSSES;
export const MAX_CHANGE_PATH_CHARS = 2 * MAX_LOSS_POINTER_CHARS;
/** ccedit's refusal past the change counter: it names the repair notes, not losses. */
export const TOO_MANY_CHANGES = `more than ${MAX_CHANGES} repair notes, or more than ${MAX_CHANGE_PATH_CHARS} characters of their pointers`;

/** Refuses a report that is to get `n` items of its own, each at a different pointer, when `n` alone is more than a
 * report holds: `specLoss` would throw at the last of them, after the others were built (the reference's
 * refuseLosses, RESULT.audit7 P4). It throws the budget's error whether or not a record holds a budget: every caller
 * converts with one. */
export function refuseLosses(n: number): void {
  if (n > MAX_LOSSES) throw new ReadError("too-large", TOO_MANY_LOSSES);
}

export interface AddOptions {
  /** The change records the original of a value already counted as a spec loss (a World Info or Agnai drop, a number
   * that isn't finite): it isn't counted again. Its path is the loss pointer under a fixed prefix, so its memory is
   * bounded by the spec budget's. */
  paired?: boolean;
}

export interface RecorderOptions {
  /** Hold the record to the loss budget: past it, `specLoss` throws ReadError("too-large", TOO_MANY_LOSSES), and with
   * `countChanges`, `add` throws ReadError("too-large", TOO_MANY_CHANGES). Each spec loss counts once, and its
   * pointer's length. */
  budget?: boolean;
  /** With the budget, each change counts too, and its path's length (ccedit's extras: the repair notes), against a
   * count of its own under MAX_CHANGES and MAX_CHANGE_PATH_CHARS. */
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

/** V8 hashes a string by its content up to this many UTF-16 units; past it, by its length alone (so long keys of one
 * length all collide in a Map). */
const V8_HASHED_LENGTH = 16_383;

/** Two random 32-bit seeds for each Recorder, so that no one can build, ahead of time, long paths that share a hash. */
function seeds(): [number, number] {
  const out = new Uint32Array(2);
  globalThis.crypto.getRandomValues(out);
  return [out[0]!, out[1]!];
}

/** A 53-bit key from two independent seeded hashes of a string's UTF-16 units (an FNV-1a step and a multiply-rotate
 * step, each from its own random start): for a long change id, which V8 would hash by its length alone. */
function seededKey(s: string, [a, b]: readonly [number, number]): number {
  let h = a;
  let g = b;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h = Math.imul(h ^ c, 0x01000193);
    g = Math.imul((g << 5) | (g >>> 27), 0x5bd1e995) ^ c;
  }
  return (h >>> 0) * 0x200000 + ((g >>> 0) & 0x1fffff);
}

/** Collects the changes a lift makes. Ids are stable within a report: `step:path`, then `#2`, `#3`. With a budget the
 * record counts what it holds as it records, and refuses past the loss budget. */
export class Recorder {
  readonly changes: Change[] = [];
  /** How many changes each `step:path` has had, for its id. A short one is keyed on its text, which V8 hashes by content
   * with its own seed; a long one by a key from this Recorder's random seeds, each bucket holding the ids with that key. */
  readonly #shortIds = new Map<string, number>();
  readonly #longIds = new Map<number, { base: string; n: number }[]>();
  readonly #seeds = seeds();
  // The spec losses in sorted runs, each longer than the next, with no Map keyed on the pointer's text: a new item is a
  // run of one, merged into the one before it that isn't longer; so there are at most about 20 runs, and an add costs
  // a binary search in each (the reference's Losses).
  readonly #runs: SpecLoss[][] = [];
  readonly #budget: boolean;
  readonly #countChanges: boolean;
  // The spec losses and the changes (the repair notes) each have their own count, the changes under twice the losses'
  // limits: a value reported as both counts once in each, and each change pairs with a loss or is one of a bounded
  // few, so extras on never refuses what extras off accepts.
  #count = 0;
  #chars = 0;
  #changeCount = 0;
  #changeChars = 0;

  constructor(options: RecorderOptions = {}) {
    this.#budget = options.budget === true;
    this.#countChanges = this.#budget && options.countChanges === true;
  }

  /** Counts one spec loss of `chars` pointer characters against the budget; throws past it. */
  #spend(chars: number): void {
    if (!this.#budget) return;
    if (this.#count + 1 > MAX_LOSSES || this.#chars + chars > MAX_LOSS_POINTER_CHARS) throw new ReadError("too-large", TOO_MANY_LOSSES);
    this.#count++;
    this.#chars += chars;
  }

  /** Counts one change of `chars` path characters against the changes' own budget; throws past it. */
  #spendChange(chars: number): void {
    if (this.#changeCount + 1 > MAX_CHANGES || this.#changeChars + chars > MAX_CHANGE_PATH_CHARS) throw new ReadError("too-large", TOO_MANY_CHANGES);
    this.#changeCount++;
    this.#changeChars += chars;
  }

  /** The number of the change with this `step:path` (1 for the first). */
  #next(base: string): number {
    if (base.length <= V8_HASHED_LENGTH) {
      const n = (this.#shortIds.get(base) ?? 0) + 1;
      this.#shortIds.set(base, n);
      return n;
    }
    const key = seededKey(base, this.#seeds);
    let bucket = this.#longIds.get(key);
    if (bucket === undefined) this.#longIds.set(key, (bucket = []));
    let slot = bucket.find((b) => b.base === base);
    if (slot === undefined) bucket.push((slot = { base, n: 0 }));
    return ++slot.n;
  }

  add(change: Omit<Change, "id">, options: AddOptions = {}): Change {
    if (this.#countChanges && options.paired !== true) this.#spendChange(change.path.length);
    const base = `${change.step}:${change.path}`;
    const n = this.#next(base);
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
