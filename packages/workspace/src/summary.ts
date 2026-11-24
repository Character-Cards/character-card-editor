import { isObject, validate, type JsonObject } from "@ccedit/core";
import type { CardRecord, CardSummary } from "./types.ts";

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** The card-list row of a record: name and creator from the card, pending judgements, validate() error count, and
 * the record's origin and (an item of a multi-item file) its item when it has them. The count runs only the rules
 * that can report an error (phase 8 §3): autosave calls this on every write, and the warnings are the Problems
 * panel's (the validation Worker runs every rule). */
export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSummary, "form" | "hasImage" | "updatedAt" | "imageRev" | "item">): CardSummary {
  const data: JsonObject = isObject(record.card.data) ? record.card.data : {};
  return {
    id: record.id,
    kind: record.kind,
    // An item of a multi-item file is named after its item when the card itself has no name.
    name: text(data.name) || (base.item?.label ?? ""),
    creator: record.kind === "card" ? text(data.creator) : "",
    form: base.form,
    pending: record.upgrade?.pending.length ?? 0,
    errors: validate(record.card, record.kind, { only: "errors" }).filter((d) => d.severity === "error").length,
    updatedAt: base.updatedAt,
    hasImage: base.hasImage,
    ...(base.imageRev !== undefined ? { imageRev: base.imageRev } : {}),
    ...(record.origin !== undefined ? { origin: record.origin } : {}),
    ...(base.item !== undefined ? { item: base.item } : {}),
  };
}
