import { clone, isObject, listed, type Json, type JsonObject } from "../json.ts";
import type { SourceForm } from "../model.ts";
import { pointer } from "../patch.ts";
import type { Recorder } from "../recorder.ts";

/**
 * A source that already carries this editor's namespace (an earlier output, edited elsewhere): its
 * `extensions.ccedit.source` describes an older run and is dropped (info; the writer adds the new one), its
 * `original` map is kept for the lift to merge into, and a non-object `ccedit` or `original` is kept as a loss
 * instead of being replaced silently. Returns the source unchanged, or a copy with the namespaces tidied (the
 * caller's objects are never mutated).
 *
 * `at` is where the holder sits in the V4 document (change paths); `keyBase` is the holder's own source pointer,
 * so kept values follow the `extensions.ccedit.original` key rule (card map from the source root; lorebook and
 * entry maps relative to their own book or entry).
 */
export function tidyHolder(holder: JsonObject, at: string, keyBase: string, rec: Recorder, dropSource: boolean, dropDerived: boolean): JsonObject {
  const ext = holder.extensions;
  if (!isObject(ext) || !Object.hasOwn(ext, "ccedit")) return holder;
  const own = ext.ccedit!;
  const here = `${at}/extensions/ccedit`;
  let next: JsonObject;
  if (!isObject(own)) {
    next = { original: { [`${keyBase}${pointer("extensions", "ccedit")}`]: clone(own) } };
    rec.add({ step: "ccedit-namespace", kind: "loss", path: here, before: own, after: clone(next), specRef: "§4.3",
      message: "extensions.ccedit (this editor's namespace) wasn't an object; the value is kept in extensions.ccedit.original." });
  } else {
    next = { ...own };
    let changed = false;
    if (own.original !== undefined && !isObject(own.original)) {
      next.original = { [`${keyBase}${pointer("extensions", "ccedit", "original")}`]: clone(own.original) };
      changed = true;
      rec.add({ step: "ccedit-namespace", kind: "loss", path: `${here}/original`, before: own.original, after: clone(next.original!), specRef: "§4.3",
        message: "extensions.ccedit.original wasn't an object; the value is kept under its own pointer in a new map." });
    }
    if (dropSource && Object.hasOwn(next, "source")) {
      rec.add({ step: "ccedit-namespace", kind: "info", path: `${here}/source`, before: own.source!, after: undefined, specRef: "§4.3",
        message: "The card carried provenance from an earlier ccedit run; it was dropped (a new run writes its own)." });
      delete next.source;
      changed = true;
    }
    // Only the lift makes a derived record (phase 8 §2), so one in another format's file is foreign: it would make the
    // V3.1 export rewrite a field nothing derived. Dropped (info), its value kept under original.
    if (dropDerived && Object.hasOwn(next, "derived")) {
      const key = `${keyBase}${pointer("extensions", "ccedit", "derived")}`;
      next.original = { ...(isObject(next.original) ? next.original : {}), [key]: clone(own.derived!) };
      rec.add({ step: "ccedit-namespace", kind: "info", path: `${here}/derived`, before: own.derived!, after: undefined, specRef: "§4.3",
        message: "extensions.ccedit.derived came from a file that is not a V4 card; only an upgrade makes that record, so it was dropped and its value is kept in extensions.ccedit.original." });
      delete next.derived;
      changed = true;
    }
    if (!changed) return holder;
  }
  const extensions: JsonObject = { ...ext, ccedit: next };
  if (!Object.keys(next).length) delete extensions.ccedit;
  return { ...holder, extensions };
}

/** A lorebook with its own and its entries' namespaces tidied. `at` is the book's place in the V4 document. */
function tidyBook(book: JsonObject, at: string, rec: Recorder, dropSource: boolean, dropDerived: boolean): JsonObject {
  let out = tidyHolder(book, at, "", rec, dropSource, dropDerived);
  if (!Array.isArray(book.entries)) return out;
  let n = 0; // V4 index: entries that aren't objects are left out of the converted book
  let changed = false;
  const entries: Json[] = listed(book.entries).map((e) => {
    if (!isObject(e)) return e;
    const tidied = tidyHolder(e, `${at}/entries/${n++}`, "", rec, false, dropDerived);
    if (tidied !== e) changed = true;
    return tidied;
  });
  if (changed) out = { ...out, entries };
  return out;
}

/** The source with every `extensions.ccedit` it carries tidied (see tidyHolder). */
export function tidyOwnNamespaces(src: JsonObject, kind: "card" | "lorebook", form: SourceForm, rec: Recorder): JsonObject {
  const dropDerived = form !== "v4" && form !== "lorebook-v4";
  if (kind === "lorebook") {
    if (form === "lorebook-v2") return tidyBook(src, "/data", rec, true, dropDerived);
    if (!isObject(src.data)) return src;
    const data = tidyBook(src.data, "/data", rec, true, dropDerived);
    return data === src.data ? src : { ...src, data };
  }
  if (form === "v1" || !isObject(src.data)) return src;
  let data = tidyHolder(src.data, "/data", "/data", rec, true, dropDerived);
  const book = data.character_book;
  if (isObject(book)) {
    const tidied = tidyBook(book, "/data/character_book", rec, false, dropDerived);
    if (tidied !== book) data = { ...data, character_book: tidied };
  }
  return data === src.data ? src : { ...src, data };
}
