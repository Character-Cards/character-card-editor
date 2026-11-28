import { applyPatch, getAt, isObject, NameSet, parsePointer, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { Decision, UpgradeSidecar } from "./types.ts";

/** One change's review state: whether it is pending and the decision recorded for it. */
export interface DecisionState {
  pending: boolean;
  decision: Decision | undefined;
}

/** A review decision an edit made, so undo and redo can put the sidecar back too. */
export interface DecisionStep {
  changeId: string;
  before: DecisionState;
  after: DecisionState;
}

export interface HistoryEntry {
  ops: PatchOp[];
  inverse: PatchOp[];
  label: string;
  decisions: DecisionStep[];
  /** The card's picture before and after this step (replacing the main icon's file when it is the picture,
   * `ccdefault:`), so undo and redo put it back; undefined means no picture. */
  image?: { before: Uint8Array | undefined; after: Uint8Array | undefined };
}

export const HISTORY_CAP = 500;

/**
 * The most undo + redo history the workspace keeps, by entryBytes() (64 MiB, text and pictures), counting every
 * card's history, including those of cards set aside to save memory (Workspace evictIdle). Past it the oldest steps
 * of the least recently used card go first; the newest step always stays, however large, so the last change can be
 * undone. One History alone is bounded by it too.
 */
export const HISTORY_BYTES = 64 * 1024 * 1024;

/**
 * An entry's estimated size in memory: 2 bytes per UTF-16 code unit of its ops, inverse and decisions as JSON, plus
 * its label, plus the bytes of the pictures it keeps for undo (`image`). JavaScript strings are UTF-16; object
 * overhead is ignored, so this is a floor, not exact.
 */
export function entryBytes(entry: HistoryEntry): number {
  const units = JSON.stringify(entry.ops).length + JSON.stringify(entry.inverse).length + JSON.stringify(entry.decisions).length + entry.label.length;
  return 2 * units + (entry.image?.before?.byteLength ?? 0) + (entry.image?.after?.byteLength ?? 0);
}

/** The op that undoes `op` on `doc` (the document before `op`), or undefined when `op` changes nothing. */
function inverseOf(doc: Json, op: PatchOp): PatchOp | undefined {
  const segs = parsePointer(op.path);
  const last = segs.pop()!;
  const parentPath = pointer(...segs);
  const parent = getAt(doc, parentPath);
  if (Array.isArray(parent)) {
    if (op.op === "add") return { op: "remove", path: pointer(...segs, last === "-" ? parent.length : Number(last)) };
    const index = Number(last);
    if (op.op === "replace") return { op: "replace", path: op.path, value: parent[index]! };
    return index < parent.length ? { op: "add", path: op.path, value: parent[index]! } : undefined;
  }
  const had = isObject(parent) && Object.hasOwn(parent, last);
  if (op.op === "remove") return had ? { op: "add", path: op.path, value: (parent as JsonObject)[last]! } : undefined;
  return had ? { op: "add", path: op.path, value: (parent as JsonObject)[last]! } : { op: "remove", path: op.path };
}

/** Apply `ops` to `doc` and compute the ops that undo them. Throws PatchError (and changes nothing) on a bad op. */
export function applyWithInverse<T extends Json>(doc: T, ops: readonly PatchOp[]): { doc: T; inverse: PatchOp[] } {
  let cur = doc;
  const inverse: PatchOp[] = [];
  for (const op of ops) {
    const inv = inverseOf(cur, op);
    cur = applyPatch(cur, [op]);
    if (inv) inverse.unshift(inv);
  }
  return { doc: cur, inverse };
}

interface Sized {
  entry: HistoryEntry;
  bytes: number;
}

/** Undo and redo stacks of one card, bounded by entry count, by entryBytes() and by kept picture bytes. Session memory only. */
export class History {
  readonly #undo: Sized[] = [];
  readonly #redo: Sized[] = [];
  readonly #cap: number;
  readonly #maxBytes: number;
  #bytes = 0;

  constructor(cap = HISTORY_CAP, maxBytes = HISTORY_BYTES) {
    this.#cap = cap;
    this.#maxBytes = maxBytes;
  }

  /** Record a new edit; drops the redo stack and, past the count or byte cap, the oldest entries (never this one). */
  push(entry: HistoryEntry): void {
    for (const r of this.#redo) this.#bytes -= r.bytes;
    this.#redo.length = 0;
    // A picture buffer is one allocation: a step whose `before` is the previous step's `after` doesn't count it twice.
    const prev = this.#undo[this.#undo.length - 1]?.entry.image?.after;
    const shared = prev !== undefined && entry.image?.before === prev ? prev.byteLength : 0;
    const bytes = entryBytes(entry) - shared;
    this.#undo.push({ entry, bytes });
    this.#bytes += bytes;
    while (this.#undo.length > this.#cap || (this.#bytes > this.#maxBytes && this.#undo.length > 1)) this.#shiftUndo();
  }

  /** Drop the oldest undo step; returns how many bytes that freed. */
  #shiftUndo(): number {
    const gone = this.#undo.shift()!;
    let freed = gone.bytes;
    // The next step may share its `before` with the buffer that just left: it keeps it alive, so it counts it now.
    const next = this.#undo[0];
    const kept = gone.entry.image?.after;
    if (next && kept !== undefined && next.entry.image?.before === kept) {
      next.bytes += kept.byteLength;
      freed -= kept.byteLength;
    } else {
      // Likewise the redo step next to the undo stack (undone from the step that just left): it keeps the buffer alive.
      const redo = this.#redo[this.#redo.length - 1];
      if (redo && kept !== undefined && redo.entry.image?.before === kept) {
        redo.bytes += kept.byteLength;
        freed -= kept.byteLength;
      }
    }
    this.#bytes -= freed;
    return freed;
  }

  /**
   * Drop this card's oldest step (the workspace budget's trimming): its oldest undo step, or with none left, the redo
   * step farthest from the card. With `keepNewest`, the newest undo step is never dropped. Returns the bytes freed
   * (0 when nothing could go).
   */
  dropOldest(keepNewest = false): number {
    if (this.#undo.length > (keepNewest ? 1 : 0)) return this.#shiftUndo();
    if (this.#redo.length === 0) return 0;
    const gone = this.#redo.shift()!;
    this.#bytes -= gone.bytes;
    return gone.bytes;
  }

  /** The newest undo step not in `claimed`, or undefined. */
  newestUnclaimed(claimed: ReadonlySet<HistoryEntry>): HistoryEntry | undefined {
    for (let i = this.#undo.length - 1; i >= 0; i--) if (!claimed.has(this.#undo[i]!.entry)) return this.#undo[i]!.entry;
    return undefined;
  }

  /** The undo steps newer than `entry`, oldest first; undefined when `entry` is not an undo step (any more). */
  above(entry: HistoryEntry): HistoryEntry[] | undefined {
    const i = this.#undo.findIndex((s) => s.entry === entry);
    return i < 0 ? undefined : this.#undo.slice(i + 1).map((s) => s.entry);
  }

  /**
   * Undo `entry` beneath newer steps (undo pressed while an operation was adding one): `entry` and every step above it
   * leave the undo stack; the steps above go back on it (the same objects, `inverses` being their inverses as they
   * apply without `entry`, one list per step, oldest first) and `entry` (its inverse now `undoneInverse`) goes on the
   * redo stack. Throws, changing nothing, when `entry` is not an undo step.
   */
  undoBeneath(entry: HistoryEntry, inverses: PatchOp[][], undoneInverse: PatchOp[]): void {
    const i = this.#undo.findIndex((s) => s.entry === entry);
    if (i < 0 || this.#undo.length - 1 - i !== inverses.length) throw new Error("That step is no longer in the undo history.");
    const removed = this.#undo.splice(i);
    for (const gone of removed) this.#bytes -= gone.bytes;
    // The redo step shares a picture buffer with the step before it just as push() counts it: once.
    const before = this.#undo[this.#undo.length - 1]?.entry.image?.after;
    const sharedWithBefore = before !== undefined && entry.image?.before === before ? before.byteLength : 0;
    entry.inverse = undoneInverse;
    for (const [k, gone] of removed.slice(1).entries()) {
      gone.entry.inverse = inverses[k]!;
      // As push() counts: a picture buffer shared with the previous step is counted once.
      const prev = this.#undo[this.#undo.length - 1]?.entry.image?.after;
      const shared = prev !== undefined && gone.entry.image?.before === prev ? prev.byteLength : 0;
      gone.bytes = entryBytes(gone.entry) - shared;
      this.#undo.push(gone);
      this.#bytes += gone.bytes;
    }
    const bytes = entryBytes(entry) - sharedWithBefore;
    this.#redo.push({ entry, bytes });
    this.#bytes += bytes;
  }

  /** The newest step that can be undone, without undoing it. */
  get last(): HistoryEntry | undefined {
    return this.#undo[this.#undo.length - 1]?.entry;
  }

  /** The entry to undo (moved to the redo stack), or undefined. */
  undo(): HistoryEntry | undefined {
    const e = this.#undo.pop();
    if (e) this.#redo.push(e);
    return e?.entry;
  }

  /** The entry to redo (moved back to the undo stack), or undefined. */
  redo(): HistoryEntry | undefined {
    const e = this.#redo.pop();
    if (e) this.#undo.push(e);
    return e?.entry;
  }

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  get size(): number {
    return this.#undo.length;
  }

  /** The estimated size of both stacks (entryBytes). */
  get bytes(): number {
    return this.#bytes;
  }

  clear(): void {
    this.#undo.length = 0;
    this.#redo.length = 0;
    this.#bytes = 0;
  }
}

/** The sidecar with each step's `before` (undo, applied last step first) or `after` (redo) state put back. */
export function withDecisionStates(sidecar: UpgradeSidecar, steps: readonly DecisionStep[], side: "before" | "after"): UpgradeSidecar {
  // Change ids come from the sidecar, which a crafted backup may give ids of any length: a Set hashes a string longer
  // than 16,383 characters by its length alone, so they are kept in a name set, which costs an id's length (phase 19).
  const pending = new NameSet(sidecar.pending);
  const decisions = { ...sidecar.decisions };
  for (const step of side === "before" ? [...steps].reverse() : steps) {
    const state = step[side];
    if (state.pending) pending.add(step.changeId);
    else pending.delete(step.changeId);
    if (state.decision) decisions[step.changeId] = state.decision;
    else delete decisions[step.changeId];
  }
  return { report: sidecar.report, pending: sidecar.report.changes.filter((c) => pending.has(c.id)).map((c) => c.id), decisions };
}
