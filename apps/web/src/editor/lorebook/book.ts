import { dictOf, freshEntryId, isObject, listed, pointer, type Json, type JsonObject } from "@ccedit/core";

/** Where the book's fields live: a card's `data.character_book`, a lorebook file's `data`. */
export const bookSegments = (kind: "card" | "lorebook"): string[] => (kind === "card" ? ["data", "character_book"] : ["data"]);
export const bookPointer = (kind: "card" | "lorebook", ...rest: (string | number)[]): string => pointer(...bookSegments(kind), ...rest);
/** /data/character_book/entries for a card, /data/entries for a lorebook (as validate and lint use). */
export const entryPointer = (kind: "card" | "lorebook", index: number, ...rest: (string | number)[]): string =>
  bookPointer(kind, "entries", index, ...rest);

export function bookOf(card: JsonObject, kind: "card" | "lorebook"): JsonObject | undefined {
  const data = dictOf(card.data);
  if (kind === "lorebook") return data;
  return isObject(data.character_book) ? data.character_book : undefined;
}

/** The sentence for each blocker: the same text as workspace ExtractError's message (a test pins that). */
export const EXTRACT_BLOCKER_MESSAGE: Record<"no-book" | "no-entries", string> = {
  "no-book": "This card has no lorebook to extract.",
  "no-entries": "This card's lorebook has no entries to extract.",
};

/** Why a card's lorebook can't be extracted (workspace extractLorebook's ExtractError reasons), or undefined. */
export function extractBlocker(card: JsonObject): "no-book" | "no-entries" | undefined {
  const book = bookOf(card, "card");
  if (!book) return "no-book";
  return Array.isArray(book.entries) && book.entries.length > 0 ? undefined : "no-entries";
}

export const entriesOf = (book: JsonObject | undefined): JsonObject[] => listed(book?.entries).map((e) => dictOf(e));

/** A new id for `entry` as the `n`th (1-based) entry of the book, with the lift's scheme (core freshEntryId:
 * its comment or name made into a slug, else entry-n; then -2, -3…), unused by every other entry (compared as text, V4 §8.2). */
export function freshId(entry: JsonObject, n: number, entries: readonly JsonObject[]): string {
  const taken = new Set(entries.map((e) => String(e.id)));
  return freshEntryId(entry, n, (c) => taken.has(c));
}

/** A new, empty entry (V4 §8.2 defaults) with a fresh id as the book's next entry. */
export function newEntry(entries: readonly JsonObject[]): JsonObject {
  const entry: JsonObject = { keys: [], use_regex: false, enabled: true, content: "", insertion_order: 0, extensions: {} };
  return { id: freshId(entry, entries.length + 1, entries), ...entry };
}

const texts = (v: Json | undefined): string[] => listed(v).filter((x): x is string => typeof x === "string");

/** The list's title for an entry: name, comment, keys, then its id. */
export function entryTitle(e: JsonObject): string {
  if (typeof e.name === "string" && e.name.trim()) return e.name;
  if (typeof e.comment === "string" && e.comment.trim()) return e.comment;
  const keys = texts(e.keys);
  if (keys.length) return keys.join(", ");
  return `Entry ${String(e.id ?? "")}`.trim();
}

/** §5.2: search over keys, comment and content (and name), case-insensitive. */
export function entryMatches(e: JsonObject, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (q === "") return true;
  const hay = [...texts(e.keys), typeof e.comment === "string" ? e.comment : "", typeof e.content === "string" ? e.content : "",
    typeof e.name === "string" ? e.name : ""];
  return hay.some((t) => t.toLocaleLowerCase().includes(q));
}
