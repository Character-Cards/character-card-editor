import type { Diagnostic } from "../model.ts";
import type { ValidationError, Validator } from "./ajv-runtime.ts";
import { card, lorebook } from "./validators.generated.ts";

const VALIDATORS: Record<"card" | "lorebook", Validator> = { card, lorebook };

function message(e: ValidationError): string {
  const where = e.instancePath || "the document";
  const allowed = (e.params as { allowedValues?: unknown[] }).allowedValues;
  return `${where} ${e.message ?? "is not valid"}${allowed ? `: ${allowed.join(", ")}` : ""}`;
}

/** Appendix C: check a document against the V4 schemas (validators precompiled by tools/vendor-schemas.mjs). */
export function schemaDiagnostics(doc: unknown, kind: "card" | "lorebook"): Diagnostic[] {
  const validate = VALIDATORS[kind];
  if (validate(doc)) return [];
  return (validate.errors ?? []).map((e) => ({ rule: "schema", severity: "error", path: e.instancePath || "/", message: message(e), specRef: "App. C" }));
}
