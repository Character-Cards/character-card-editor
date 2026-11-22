import { clone, dictOf, isIdLike, isObject, listed, withoutNulls, type JsonObject } from "../json.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { v4Entry } from "./entry.ts";

const BOOK_FIELDS = ["name", "description", "scan_depth", "token_budget", "recursive_scanning", "localizations"];

/** A V3 (or V4) lorebook converted entry by entry (card_v4.py:333-345). `path` points at the book. Returns a new
 * object. */
export function convertBook(source: JsonObject, rec: Recorder, path: string, fromV4: boolean): JsonObject {
  const book: JsonObject = { ...source };
  if (isObject(book.extensions)) book.extensions = clone(book.extensions);
  const raw = listed(book.entries);
  const rows = raw.filter(isObject);
  if (rows.length !== raw.length) {
    const dropped = raw.filter((e) => !isObject(e));
    raw.forEach((e, i) => {
      if (!isObject(e)) keepOriginal(book, `/entries/${i}`, e);
    });
    rec.add({ step: "lorebook.ids", kind: "loss", path: `${path}/entries`, before: dropped, after: undefined, specRef: "§8.2",
      message: `${dropped.length} lorebook entries weren't objects and were left out.` });
  }
  const spoken = new Set(rows.flatMap((e) => (isIdLike(e.id) ? [String(e.id)] : [])));
  const taken = new Set<string>();
  book.entries = rows.map((e, i) => v4Entry(e, { taken, spoken, n: i + 1, path: `${path}/entries/${i}`, rec, fromV4 }));
  for (const key of BOOK_FIELDS) {
    if (!(key in book)) continue;
    const v = book[key]!;
    if (v === null) delete book[key];
    else book[key] = withoutNulls(v);
  }
  book.extensions = dictOf(book.extensions);
  return book;
}
