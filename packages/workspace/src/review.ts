import { NameSet, type Change, type PatchOp } from "@ccedit/core";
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

/** The state of `changeId`; `pending` is the sidecar's pending ids as a name set, when the caller asks for many. */
export function stateOf(sidecar: UpgradeSidecar, changeId: string, pending?: NameSet): DecisionState {
  return { pending: pending ? pending.has(changeId) : sidecar.pending.includes(changeId), decision: sidecar.decisions[changeId] };
}

/** The undo record of deciding `changeId` as `decision`. */
export function decisionStep(sidecar: UpgradeSidecar, changeId: string, decision: Decision, pending?: NameSet): DecisionStep {
  return { changeId, before: stateOf(sidecar, changeId, pending), after: { pending: false, decision } };
}

/** The undo records of these decisions. The pending ids go in one name set, so many decisions cost their number, not
 * its square (a lorebook of 50,000 entries can give 50,000 judgements of one step). */
export function decisionSteps(sidecar: UpgradeSidecar, decided: readonly { changeId: string; decision: Decision }[]): DecisionStep[] {
  const pending = new NameSet(sidecar.pending);
  return decided.map((d) => decisionStep(sidecar, d.changeId, d.decision, pending));
}

/** What Reject applies: the change's alternatives[0]. */
export function rejectOps(change: Change): PatchOp[] {
  const alt = change.alternatives?.[0];
  if (!alt) throw new Error(`Judgement ${change.id} has no alternative to reject to.`);
  return alt.apply;
}

// Where an edited value goes, and the ops that put it there, are core's (the CLI's --decisions replays edits too).
export { editOps, editPath } from "@ccedit/core";

/** The pending judgements of one step, in report order. */
export function pendingInStep(sidecar: UpgradeSidecar, step: string): string[] {
  // One name set, not an includes per change: the changes times the pending ids would be quadratic (phase 19).
  const pending = new NameSet(sidecar.pending);
  return sidecar.report.changes.filter((c) => c.step === step && c.kind === "judgement" && pending.has(c.id)).map((c) => c.id);
}
