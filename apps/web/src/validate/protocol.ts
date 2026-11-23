import { validate, type Diagnostic, type JsonObject } from "@ccedit/core";

/** One request to the validation Worker; `seq` pairs it with its response. */
export interface ValidateRequest {
  seq: number;
  doc: JsonObject;
  kind: "card" | "lorebook";
  pending: string[];
}

export type ValidateResponse =
  | { seq: number; ok: true; diagnostics: Diagnostic[] }
  | { seq: number; ok: false; error: string };

/** What the Worker does with a request: core validate(), unchanged (main §8), with any failure as a message. */
export function handleValidate(req: ValidateRequest): ValidateResponse {
  try {
    return { seq: req.seq, ok: true, diagnostics: validate(req.doc, req.kind, { pending: req.pending }) };
  } catch (e) {
    return { seq: req.seq, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
