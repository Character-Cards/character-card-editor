import type { Diagnostic } from "../model.ts";
import type { ValidationError, Validator } from "./ajv-runtime.ts";
import { cardSchema } from "./schemas.generated.ts";
import { card, lorebook } from "./validators.generated.ts";
import { V4_PARTS } from "./v4-parts.generated.ts";

const VALIDATORS: Record<"card" | "lorebook", Validator> = { card, lorebook };

function message(e: ValidationError): string {
  const where = e.instancePath || "the document";
  const allowed = (e.params as { allowedValues?: unknown[] }).allowedValues;
  return `${where} ${e.message ?? "is not valid"}${allowed ? `: ${allowed.join(", ")}` : ""}`;
}

/** Appendix C: check a document against the V4 schemas (validators precompiled by tools/vendor-specs.mjs). */
export function schemaDiagnostics(doc: unknown, kind: "card" | "lorebook"): Diagnostic[] {
  const validate = VALIDATORS[kind];
  if (validate(doc)) return [];
  return (validate.errors ?? []).map((e) => ({ rule: "schema", severity: "error", path: e.instancePath || "/", message: message(e), specRef: "App. C" }));
}

/**
 * Whether a value is valid against one part of the V4 card schema, named by its pointer into card.schema.json (such as
 * `#/$defs/CardData/properties/user_pov`, `#/$defs/Asset`, `#/$defs/LanguageTag`; `#` is the whole card). The lift
 * drops what V4 refuses (packages/CHOICES.md, "Step 3, schema"), as the reference's `v4Valid` does. A yes or no that
 * stops at the first error (tools/gen-validators.mjs), so it costs at most one pass over the value. A pointer with no
 * validator throws: that is a bug here, not bad input.
 */
export function v4Valid(pointer: string, value: unknown): boolean {
  const fn = V4_PARTS[pointer];
  if (fn === undefined) throw new Error(`no V4 schema part ${pointer}`);
  return fn(value);
}

export type FieldsDef = "CardData" | "Asset" | "Lorebook" | "LorebookEntry";
const FIELDS = new Map<FieldsDef, { fields: string[]; required: ReadonlySet<string> }>();

/** The fields one V4 definition names, in the schema's order, and those it requires. */
export function v4Fields(def: FieldsDef): { fields: string[]; required: ReadonlySet<string> } {
  let f = FIELDS.get(def);
  if (f === undefined) {
    const d = (cardSchema.$defs as Record<string, { properties: Record<string, unknown>; required?: string[] }>)[def]!;
    f = { fields: Object.keys(d.properties), required: new Set(d.required ?? []) };
    FIELDS.set(def, f);
  }
  return f;
}
