import { getAt, parsePointer, pointer, type Change, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { DecisionState, DecisionStep } from "./history.ts";
import type { Decision, UpgradeSidecar } from "./types.ts";

/** The judgement `changeId` of the sidecar. Throws when there is no review, no such change, or it isn't a judgement. */
export function judgementOf(sidecar: UpgradeSidecar | undefined, changeId: string): Change {
  if (!sidecar) throw new Error("This card has no upgrade review.");
  const change = sidecar.report.changes.find((c) => c.id === changeId);
  if (!change) throw new Error(`The upgrade report has no change ${changeId}.`);
  if (change.kind !== "judgement") throw new Error(`${changeId} is a ${change.kind} change; only judgements take a decision.`);
  return change;
}

/** Throws unless the judgement is still pending (a decision is changed by undoing it). */
export function requirePending(sidecar: UpgradeSidecar, changeId: string): void {
  if (!sidecar.pending.includes(changeId)) throw new Error(`${changeId} is already decided; undo the decision to change it.`);
}

export function stateOf(sidecar: UpgradeSidecar, changeId: string): DecisionState {
  return { pending: sidecar.pending.includes(changeId), decision: sidecar.decisions[changeId] };
}

/** The undo record of deciding `changeId` as `decision`. */
export function decisionStep(sidecar: UpgradeSidecar, changeId: string, decision: Decision): DecisionStep {
  return { changeId, before: stateOf(sidecar, changeId), after: { pending: false, decision } };
}

/** What Reject applies: the change's alternatives[0]. */
export function rejectOps(change: Change): PatchOp[] {
  const alt = change.alternatives?.[0];
  if (!alt) throw new Error(`Judgement ${change.id} has no alternative to reject to.`);
  return alt.apply;
}

/**
 * Where an edited value goes: the path of alternatives[0]'s op when it has exactly one (that is where the judged
 * value lives; for a SillyTavern entry judgement the change's path is the entry but the value is its content),
 * else the change's path.
 */
export function editPath(change: Change): string {
  const ops = change.alternatives?.[0]?.apply ?? [];
  return ops.length === 1 ? ops[0]!.path : change.path;
}

/** Ops that set the judged value to `value`: replace an array item in place, otherwise add (set) the key. */
export function editOps(card: JsonObject, change: Change, value: Json): PatchOp[] {
  const path = editPath(change);
  const segs = parsePointer(path);
  const last = segs.pop();
  const parent = getAt(card, pointer(...segs));
  if (Array.isArray(parent) && Number(last) < parent.length) return [{ op: "replace", path, value }];
  return [{ op: "add", path, value }];
}

/** The pending judgements of one step, in report order. */
export function pendingInStep(sidecar: UpgradeSidecar, step: string): string[] {
  return sidecar.report.changes.filter((c) => c.step === step && c.kind === "judgement" && sidecar.pending.includes(c.id)).map((c) => c.id);
}
