import { clone, dictOf, isObject, listed, own, withoutNulls, type Json, type JsonObject } from "../json.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { entryIds, v4Entry } from "./entry.ts";
import { repairBookNumbers } from "./lossless.ts";
import { noteBook, noteEntry } from "./schema-drops.ts";

const BOOK_FIELDS = ["name", "description", "scan_depth", "token_budget", "recursive_scanning", "localizations"];

/** A V3 (or V4) lorebook converted entry by entry (§13.4). `path` points at the book in the V4 document, `at` in the
 * source (for spec losses). Returns a new object. */
export function convertBook(source: JsonObject, rec: Recorder, path: string, fromV4: boolean, at: string = path, extras = true, lossless = extras): JsonObject {
  const book: JsonObject = { ...source };
  const ext0 = book.extensions;
  book.extensions = isObject(ext0) ? clone(ext0) : {};
  if (ext0 !== undefined && !isObject(ext0)) {
    keepOriginal(book, "/extensions", ext0);
    // packages/CHOICES.md, "Step 3, schema": an `extensions` of the wrong type becomes {}, reported dropped (§2.3); a
    // null one is absent, and gets its default unreported.
    if (ext0 !== null && !fromV4) rec.specLoss(`${at}/extensions`, "dropped", "§2.3");
    rec.add({ step: "nulls-and-types", kind: "loss", path: `${path}/extensions`, before: ext0, after: {}, specRef: "§2.3",
      message: "This lorebook's extensions weren't an object and were read as empty." });
  }
  const wrongEntries = book.entries !== undefined && book.entries !== null && !Array.isArray(book.entries);
  const badEntries = wrongEntries ? book.entries : undefined;
  // A V4 book read with extras off keeps it as it is (the reference returns a V4 card as it is).
  const copied = wrongEntries && fromV4 && !extras;
  if (wrongEntries && !copied) {
    // packages/CHOICES.md, "Step 3, schema": an `entries` that is not a list becomes [], reported dropped (§2.3).
    keepOriginal(book, "/entries", clone(badEntries as Json));
    if (!fromV4) rec.specLoss(`${at}/entries`, "dropped", "§2.3");
    rec.add({ step: "nulls-and-types", kind: "loss", path: `${path}/entries`, before: badEntries, after: [], specRef: "§13.2 step 2, §2.3",
      message: "This lorebook's entries weren't a list and were read as empty. The original is kept in extensions.ccedit." });
  }
  const raw = listed(book.entries);
  // Each object entry with its place in the source list.
  const rows = raw.flatMap((e, place) => (isObject(e) ? [{ e, place }] : []));
  // A null entry is read as absent (§2.3, §13.2 step 2) and left out silently; any other non-object is a loss.
  const dropped = raw.filter((e) => !isObject(e) && e !== null);
  const nulls = raw.flatMap((e, i) => (e === null ? [i] : []));
  if (nulls.length) {
    rec.add({ step: "nulls-and-types", kind: "info", path: `${path}/entries`, before: undefined, after: undefined, specRef: "§2.3",
      message: `Null lorebook entries were read as absent and left out (places ${nulls.join(", ")}).` });
  }
  if (dropped.length) {
    raw.forEach((e, i) => {
      if (isObject(e) || e === null) return;
      keepOriginal(book, `/entries/${i}`, e);
      // packages/CHOICES.md, "Non-object items": reported dropped, rule §2.3, at its index in the input list.
      if (!fromV4) rec.specLoss(`${at}/entries/${i}`, "dropped", "§2.3");
    });
    rec.add({ step: "lorebook.ids", kind: "loss", path: `${path}/entries`, before: dropped, after: undefined, specRef: "§8.2",
      message: `${dropped.length} lorebook entries weren't objects and were left out.` });
  }
  // §13.4 step 2 (packages/CHOICES.md, "Step 2, `id`"): a number that is not whole counts as its whole part.
  const idOf = (id: Json | undefined) => (!fromV4 && typeof id === "number" && !Number.isInteger(id) ? Math.floor(id) : id);
  // packages/CHOICES.md, "Step 3, schema": V4 has no empty id, so a converter reads "" as absent and gives a new one.
  const ids = entryIds(rows.map(({ e, place }) => ({ id: idOf(e.id), place })), lossless || !fromV4);
  if (copied) book.entries = badEntries as Json;
  else book.entries = rows.map(({ e, place }, i) => {
    const converted = v4Entry(e, { newId: ids[i], path: `${path}/entries/${i}`, at: `${at}/entries/${place}`, rec, fromV4, extras, lossless });
    noteEntry(converted, { at: `${at}/entries/${place}`, place, source: e, movedLocales: !fromV4 && isObject(e.extensions) && isObject(e.extensions.localizations) });
    return converted;
  });
  for (const key of BOOK_FIELDS) {
    if (!(key in book)) continue;
    const v = book[key]!;
    if (v === null) delete book[key];
    else own(book, key, withoutNulls(v));
  }
  book.extensions = dictOf(book.extensions);
  if (lossless) repairBookNumbers(book, path, rec);
  noteBook(book, { at });
  return book;
}
