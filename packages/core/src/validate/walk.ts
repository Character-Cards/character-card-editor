import { dictOf, isObject, listed, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";

/** Where a document's lorebook entries are: `/data/character_book/entries` (card) or `/data/entries` (lorebook). */
export const entriesAt = (kind: "card" | "lorebook"): string[] =>
  kind === "lorebook" ? ["data", "entries"] : ["data", "character_book", "entries"];

/** The lorebook of a document: `data` (lorebook) or `data.character_book` (card), or a new empty object. */
export const bookOf = (doc: JsonObject, kind: "card" | "lorebook"): JsonObject =>
  kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);

export interface EntryAt {
  entry: JsonObject;
  index: number;
  /** The entry's JSON Pointer. */
  path: string;
}

/** Every lorebook entry that is an object, with its index and pointer. */
export function entriesOf(doc: JsonObject, kind: "card" | "lorebook"): EntryAt[] {
  const at = entriesAt(kind);
  return listed(bookOf(doc, kind).entries).flatMap((e, index) => (isObject(e) ? [{ entry: e, index, path: pointer(...at, index) }] : []));
}

/** The entry a diagnostic path points into (`<entries>/<i>/…`), or undefined. */
export function entryFor(doc: JsonObject, kind: "card" | "lorebook", path: string): EntryAt | undefined {
  const base = pointer(...entriesAt(kind));
  if (!path.startsWith(`${base}/`)) return undefined;
  const index = Number(path.slice(base.length + 1).split("/")[0]);
  if (!Number.isInteger(index)) return undefined;
  return entriesOf(doc, kind).find((e) => e.index === index);
}

/** The card's `data`, or undefined for a lorebook or a card without one. */
export const cardData = (doc: JsonObject, kind: "card" | "lorebook"): JsonObject | undefined =>
  kind === "card" && isObject(doc.data) ? doc.data : undefined;
