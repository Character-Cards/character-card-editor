import { isObject, validate, type JsonObject } from "@ccedit/core";
import type { CardRecord, CardSummary } from "./types.ts";

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** The card-list row of a record: name and creator from the card, pending judgements, validate() error count, and
 * the record's origin when it has one. */
export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSummary, "form" | "hasImage" | "updatedAt" | "imageRev">): CardSummary {
  const data: JsonObject = isObject(record.card.data) ? record.card.data : {};
  return {
    id: record.id,
    kind: record.kind,
    name: text(data.name),
    creator: record.kind === "card" ? text(data.creator) : "",
    form: base.form,
    pending: record.upgrade?.pending.length ?? 0,
    errors: validate(record.card, record.kind).filter((d) => d.severity === "error").length,
    updatedAt: base.updatedAt,
    hasImage: base.hasImage,
    ...(base.imageRev !== undefined ? { imageRev: base.imageRev } : {}),
    ...(record.origin !== undefined ? { origin: record.origin } : {}),
  };
}
