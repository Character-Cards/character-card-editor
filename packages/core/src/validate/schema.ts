import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import type { Diagnostic } from "../model.ts";
import { CARD_SCHEMA_ID, cardSchema, lorebookSchema } from "./schemas.generated.ts";

let compiled: { card: ValidateFunction; lorebook: ValidateFunction } | undefined;

function validators() {
  if (!compiled) {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    ajv.addSchema(cardSchema);
    const card = ajv.getSchema(CARD_SCHEMA_ID);
    if (!card) throw new Error("The card schema did not compile");
    compiled = { card, lorebook: ajv.compile(lorebookSchema) };
  }
  return compiled;
}

function message(e: ErrorObject): string {
  const where = e.instancePath || "the document";
  const allowed = (e.params as { allowedValues?: unknown[] }).allowedValues;
  return `${where} ${e.message ?? "is not valid"}${allowed ? `: ${allowed.join(", ")}` : ""}`;
}

/** Appendix C: check a document against the V4 schemas. */
export function schemaDiagnostics(doc: unknown, kind: "card" | "lorebook"): Diagnostic[] {
  const validate = validators()[kind];
  if (validate(doc)) return [];
  return (validate.errors ?? []).map((e) => ({ rule: "schema", severity: "error", path: e.instancePath || "/", message: message(e), specRef: "App. C" }));
}
