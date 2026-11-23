import { decisionKey, type DecisionsFile } from "@ccedit/core";
import type { UpgradeSidecar } from "./types.ts";

// The key, canonical JSON and the file's shape live in core, so the CLI's --decisions replays what this exports.
export { canonicalJson, decisionKey, type DecisionsFile } from "@ccedit/core";

const encoder = new TextEncoder();

/** The decisions made so far, keyed for replay on other cards, in report order. */
export function decisionsFileOf(sidecar: UpgradeSidecar | undefined): DecisionsFile {
  const decisions: DecisionsFile["decisions"] = {};
  for (const change of sidecar?.report.changes ?? []) {
    const d = sidecar?.decisions[change.id];
    if (d) decisions[decisionKey(change)] = d;
  }
  return { tool: "ccedit", version: 1, decisions };
}

export function encodeDecisions(file: DecisionsFile): Uint8Array {
  return encoder.encode(`${JSON.stringify(file, null, 2)}\n`);
}
