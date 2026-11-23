import { applyPatch, getAt, isObject, parsePointer, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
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

/** The most picture bytes (before and after of every step) the undo stack keeps. */
export const IMAGE_HISTORY_BYTES = 64 * 1024 * 1024;

const imageBytes = (e: HistoryEntry): number => (e.image ? (e.image.before?.length ?? 0) + (e.image.after?.length ?? 0) : 0);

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

/** Undo and redo stacks of one card. Session memory only. */
export class History {
  readonly #undo: HistoryEntry[] = [];
  readonly #redo: HistoryEntry[] = [];
  readonly #cap: number;

  constructor(cap = HISTORY_CAP) {
    this.#cap = cap;
  }

  /** Record a new edit; drops the redo stack and, past the cap, the oldest entry. */
  push(entry: HistoryEntry): void {
    this.#undo.push(entry);
    if (this.#undo.length > this.#cap) this.#undo.shift();
    this.#redo.length = 0;
    // Past the picture budget the oldest steps go (the newest always stays).
    let total = this.#undo.reduce((n, e) => n + imageBytes(e), 0);
    while (total > IMAGE_HISTORY_BYTES && this.#undo.length > 1) total -= imageBytes(this.#undo.shift()!);
  }

  /** The newest step that can be undone, without undoing it. */
  get last(): HistoryEntry | undefined {
    return this.#undo[this.#undo.length - 1];
  }

  /** The entry to undo (moved to the redo stack), or undefined. */
  undo(): HistoryEntry | undefined {
    const e = this.#undo.pop();
    if (e) this.#redo.push(e);
    return e;
  }

  /** The entry to redo (moved back to the undo stack), or undefined. */
  redo(): HistoryEntry | undefined {
    const e = this.#redo.pop();
    if (e) this.#undo.push(e);
    return e;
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

  clear(): void {
    this.#undo.length = 0;
    this.#redo.length = 0;
  }
}

/** The sidecar with each step's `before` (undo, applied last step first) or `after` (redo) state put back. */
export function withDecisionStates(sidecar: UpgradeSidecar, steps: readonly DecisionStep[], side: "before" | "after"): UpgradeSidecar {
  const pending = new Set(sidecar.pending);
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
