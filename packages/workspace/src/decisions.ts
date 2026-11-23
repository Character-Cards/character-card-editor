import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject, type Change, type Json } from "@ccedit/core";
import type { Decision, UpgradeSidecar } from "./types.ts";

/** Canonical JSON: object keys sorted (UTF-16 code unit order) at every depth, no whitespace, JSON.stringify scalars. */
export function canonicalJson(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k]!)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const encoder = new TextEncoder();

/**
 * Main §10.1: step + path + sha256 (hex) of the canonical JSON of `before`, concatenated. An absent `before`
 * hashes the empty string.
 */
export function decisionKey(change: Pick<Change, "step" | "path" | "before">): string {
  const text = change.before === undefined ? "" : canonicalJson(change.before);
  return change.step + change.path + bytesToHex(sha256(encoder.encode(text)));
}

export interface DecisionsFile {
  tool: "ccedit";
  version: 1;
  decisions: Record<string, Decision>;
}

/** The decisions made so far, keyed for replay on other cards, in report order. */
export function decisionsFileOf(sidecar: UpgradeSidecar | undefined): DecisionsFile {
  const decisions: Record<string, Decision> = {};
  for (const change of sidecar?.report.changes ?? []) {
    const d = sidecar?.decisions[change.id];
    if (d) decisions[decisionKey(change)] = d;
  }
  return { tool: "ccedit", version: 1, decisions };
}

export function encodeDecisions(file: DecisionsFile): Uint8Array {
  return encoder.encode(`${JSON.stringify(file, null, 2)}\n`);
}
