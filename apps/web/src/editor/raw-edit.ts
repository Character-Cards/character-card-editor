import { deepEqual, isObject, pointer, validate, type Diagnostic, type JsonObject, type PatchOp } from "@ccedit/core";

export type RawPlan =
  | { ok: true; ops: PatchOp[]; warnings: Diagnostic[] }
  | { ok: false; errors: string[]; warnings: Diagnostic[] };

/**
 * Ops that turn `current` into `next`, one per top-level key that differs: core `applyPatch` refuses a patch at the
 * root path "", so the whole document is replaced key by key (`add` sets an object key whether or not it exists).
 */
export function rootOps(current: JsonObject, next: JsonObject): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const key of Object.keys(current)) {
    if (!Object.hasOwn(next, key)) ops.push({ op: "remove", path: pointer(key) });
  }
  for (const [key, value] of Object.entries(next)) {
    if (!Object.hasOwn(current, key) || !deepEqual(current[key], value)) ops.push({ op: "add", path: pointer(key), value });
  }
  return ops;
}

/**
 * Check the text of an "Edit raw" session. It is applied only when it parses as a JSON object and the V4 schema
 * accepts it for the card's kind; lint findings are shown but don't block (the Problems panel lists them too).
 */
export function planRawEdit(current: JsonObject, text: string, kind: "card" | "lorebook"): RawPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`Not valid JSON: ${(e as Error).message}`], warnings: [] };
  }
  if (!isObject(parsed)) return { ok: false, errors: ["The document must be a JSON object."], warnings: [] };
  if (Object.hasOwn(parsed, "__proto__")) return { ok: false, errors: ['A key named "__proto__" can\'t be stored.'], warnings: [] };
  const diagnostics = validate(parsed, kind);
  const warnings = diagnostics.filter((d) => d.rule !== "schema");
  const schema = diagnostics.filter((d) => d.rule === "schema");
  if (schema.length > 0) return { ok: false, errors: schema.map((d) => `${d.path}: ${d.message}`), warnings };
  return { ok: true, ops: rootOps(current, parsed), warnings };
}
