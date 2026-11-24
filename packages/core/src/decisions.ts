import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject, type Json, type JsonObject } from "./json.ts";
import type { Change, UpgradeReport } from "./model.ts";
import { applyPatch, getAt, parsePointer, pointer, type PatchOp } from "./patch.ts";

/** A judgement's decision (main §4.2): keep the reading, apply alternatives[0], or set the value by hand. */
export type Decision = { kind: "accept" } | { kind: "reject" } | { kind: "edit"; value: Json };

/** A decisions file (main §10.1), as the web app exports it and `ccedit upgrade --decisions` replays it. */
export interface DecisionsFile {
  tool: "ccedit";
  version: 1;
  decisions: Record<string, Decision>;
}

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

/** An op on a holder's own extensions.ccedit: the lift's bookkeeping (phase 8 §2's derived record), not a value. */
const BOOKKEEPING = /\/extensions\/ccedit(?:\/|$)/;

/**
 * Where an edited value goes: the path of alternatives[0]'s op when it has exactly one besides bookkeeping in
 * extensions.ccedit (that is where the judged value lives; for a SillyTavern entry judgement the change's path is
 * the entry but the value is its content), else the change's path.
 */
export function editPath(change: Change): string {
  const ops = (change.alternatives?.[0]?.apply ?? []).filter((o) => !BOOKKEEPING.test(o.path));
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

/** A file that isn't a decisions file (main §10.1). */
export class DecisionsFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecisionsFileError";
  }
}

const isDecision = (d: unknown): d is Decision =>
  isObject(d) && (d.kind === "accept" || d.kind === "reject" || (d.kind === "edit" && Object.hasOwn(d, "value")));

/** A parsed decisions file, checked. Throws DecisionsFileError naming the first thing wrong. */
export function parseDecisionsFile(json: unknown): DecisionsFile {
  if (!isObject(json) || json.tool !== "ccedit") throw new DecisionsFileError('not a ccedit decisions file (no "tool": "ccedit")');
  if (json.version !== 1) throw new DecisionsFileError(`decisions file version ${JSON.stringify(json.version ?? null)} is not 1`);
  if (!isObject(json.decisions)) throw new DecisionsFileError('"decisions" is not an object');
  for (const [key, d] of Object.entries(json.decisions)) {
    if (!isDecision(d)) throw new DecisionsFileError(`the decision for ${key} is not {"kind":"accept"}, {"kind":"reject"} or {"kind":"edit","value":…}`);
  }
  return { tool: "ccedit", version: 1, decisions: json.decisions as Record<string, Decision> };
}

export interface Replayed {
  doc: JsonObject;
  /** Ids of the judgements a decision was found for, in report order. */
  decided: string[];
  /** Keys of the decisions that matched no judgement of this report. */
  notApplied: string[];
}

/** Replay decisions on a lifted card (main §10.1): each judgement whose key has a decision gets it (accept keeps
 * the reading, reject applies alternatives[0], edit sets the value). The document passed in is not changed. */
export function applyDecisions(doc: JsonObject, report: UpgradeReport, decisions: Readonly<Record<string, Decision>>): Replayed {
  let out = doc;
  const decided: string[] = [];
  const used = new Set<string>();
  for (const change of report.changes) {
    if (change.kind !== "judgement") continue;
    const key = decisionKey(change);
    if (!Object.hasOwn(decisions, key)) continue;
    const d = decisions[key]!;
    used.add(key);
    decided.push(change.id);
    if (d.kind === "reject") {
      const alt = change.alternatives?.[0];
      if (!alt) throw new Error(`Judgement ${change.id} has no alternatives; the lift should always give one.`);
      out = applyPatch(out, alt.apply);
    } else if (d.kind === "edit") out = applyPatch(out, editOps(out, change, d.value));
  }
  return { doc: out, decided, notApplied: Object.keys(decisions).filter((k) => !used.has(k)) };
}
