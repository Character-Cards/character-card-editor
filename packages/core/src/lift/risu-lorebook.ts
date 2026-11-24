import { clone, deepEqual, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";

/** RisuAI's folder key prefix (a private-use character, U+F000), and the plain form older files use. */
const FOLDER_KEYS = ["\uf000folder:", "folder:"];

/** RisuAI loreBook fields with a V2 entry field of their own, and that field's name. */
const V2_FIELDS: Readonly<Record<string, string>> = {
  content: "content", comment: "comment", alwaysActive: "constant", insertorder: "insertion_order",
  selective: "selective", useRegex: "use_regex",
};
/** What each V2_FIELDS value must be, else it is read as absent (a loss). */
const FIELD_TYPES: Readonly<Record<string, "string" | "boolean" | "number">> = {
  content: "string", comment: "string", alwaysActive: "boolean", insertorder: "number", selective: "boolean", useRegex: "boolean",
};

const isFolder = (e: JsonObject): boolean =>
  e.mode === "folder" || (typeof e.key === "string" && FOLDER_KEYS.some((p) => (e.key as string).startsWith(p)));

/** RisuAI's comma-separated keys as a list (RisuAI's own V3 export splits them the same way). */
const commaKeys = (v: string): string[] => v.split(",").map((k) => k.trim()).filter((k) => k !== "");

/** The step's file name stem: the name a nameless book gets. */
export function fileStem(fileName: string | undefined): string {
  return fileName === undefined ? "" : fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "");
}

/** One RisuAI loreBook entry as the V2 entry RisuAI's own V3 export writes. `at` is its V4 pointer; `folders` maps
 * each folder entry's key to its name. */
function asV2Entry(e: JsonObject, folders: ReadonlyMap<string, string>, at: string, step: string, rec: Recorder): JsonObject {
  const ext: JsonObject = {};
  // extensions first, so the originals kept below land in it.
  const row: JsonObject = { extensions: ext };
  /** Where each extensions value came from in the source entry (its pointer). */
  const came = new Map<string, string>();
  /** A value into extensions under `name`, from source pointer `from`; a different value already there is kept
   * as an original under the pointer it came from. */
  const put = (name: string, v: Json, from: string) => {
    if (Object.hasOwn(ext, name) && !deepEqual(ext[name], v)) keepOriginal(row, came.get(name)!, ext[name]!);
    own(ext, name, clone(v));
    came.set(name, from);
  };
  /** A value read as absent: kept under its source pointer `from`, and recorded. */
  const lost = (name: string, v: Json, why: string, from = pointer(name)) => {
    keepOriginal(row, from, clone(v));
    rec.add({ step, kind: "loss", path: at, before: v, after: undefined, specRef: "§2.3",
      message: `This RisuAI entry's ${name} ${why}; it is kept in extensions.ccedit.original.` });
  };
  // RisuAI's own per-entry settings (its `extentions`, sic) keep their names; risu_case_sensitive is also V4's field.
  const own0 = e.extentions;
  if (isObject(own0)) {
    for (const [k, v] of Object.entries(own0)) {
      if (k === "ccedit") lost("extentions.ccedit", v, "uses the name ccedit, which is reserved", pointer("extentions", "ccedit"));
      else put(k, v, pointer("extentions", k));
    }
    if (typeof own0.risu_case_sensitive === "boolean") row.case_sensitive = own0.risu_case_sensitive;
  } else if (own0 !== undefined) lost("extentions", own0, "wasn't an object and was read as empty");
  for (const [name, v] of Object.entries(e)) {
    if (name === "extentions") continue;
    if (name === "key" || name === "secondkey") {
      if (typeof v === "string") own(row, name === "key" ? "keys" : "secondary_keys", commaKeys(v));
      else lost(name, v, "wasn't text and was read as none");
    } else if (Object.hasOwn(V2_FIELDS, name)) {
      if (typeof v === FIELD_TYPES[name]) own(row, V2_FIELDS[name]!, clone(v));
      else lost(name, v, `wasn't ${FIELD_TYPES[name] === "string" ? "text" : `a ${FIELD_TYPES[name]}`} and was read as absent`);
    } else if (name === "id") {
      row.id = clone(v);
    } else if (name === "mode") {
      put("risu_mode", v, "/mode");
    } else if (name === "activationPercent") {
      put("risu_activationPercent", v, "/activationPercent");
    } else if (name === "folder") {
      put("risu_folder", typeof v === "string" && folders.has(v) ? folders.get(v)! : v, "/folder");
    } else if (name === "loreCache") {
      rec.add({ step, kind: "info", path: at, before: clone(v), after: undefined, specRef: "§4",
        message: "This RisuAI entry's loreCache (a cache RisuAI rebuilds) was dropped." });
    } else if (name === "ccedit") {
      lost("ccedit", v, "uses the name ccedit, which is reserved");
    } else {
      put(name, v, pointer(name));
    }
  }
  // Mode constant is RisuAI's other way of saying always active.
  if (e.mode === "constant") row.constant = true;
  if (isFolder(e)) put("risu_folder", typeof e.key === "string" ? (folders.get(e.key) ?? "Folder") : "Folder", "/comment");
  if (e.mode === "child" && typeof e.id === "string" && e.id !== "") put("risu_child_of", e.id, "/id");
  // RisuAI's V3 export writes use_regex on every entry, and every entry enabled (RisuAI has no switch for that).
  if (!Object.hasOwn(e, "useRegex")) row.use_regex = false;
  row.enabled = true;
  return row;
}

/**
 * RisuAI loreBook entries (a lorebook file's `data`, a module's `lorebook`) as V2 entries. `holder` is the book the
 * entries go in (an entry that isn't an object is kept in its extensions.ccedit.original under `sourceAt/<i>`), `at`
 * the V4 pointer of its entries.
 */
export function risuEntries(rows: readonly Json[], holder: JsonObject, sourceAt: string, at: string, step: string, rec: Recorder): JsonObject[] {
  const folders = new Map<string, string>();
  for (const e of rows) {
    if (isObject(e) && isFolder(e) && typeof e.key === "string" && !folders.has(e.key)) {
      folders.set(e.key, (typeof e.comment === "string" ? e.comment.trim() : "") || "Folder");
    }
  }
  const dropped: Json[] = [];
  rows.forEach((e, i) => {
    if (isObject(e)) return;
    dropped.push(clone(e));
    keepOriginal(holder, `${sourceAt}/${i}`, clone(e));
  });
  if (dropped.length) {
    rec.add({ step, kind: "loss", path: at, before: dropped, after: undefined, specRef: "§8.2",
      message: `${dropped.length} RisuAI entries weren't objects and were left out; they are kept in extensions.ccedit.original.` });
  }
  const objects = rows.filter(isObject);
  if (objects.some(isFolder)) {
    rec.add({ step, kind: "info", path: at, before: undefined, after: undefined, specRef: "§4",
      message: "V4 has no lorebook folders: each RisuAI folder is kept as an entry, and it and its entries carry the folder's name in extensions.risu_folder." });
  }
  return objects.map((e, i) => asV2Entry(e, folders, `${at}/${i}`, step, rec));
}

/** A RisuAI lorebook file (`{type: "risu", ver: 1, data: [...]}`) as the V2 lorebook its entries make, and the
 * changes recorded (phase 7 §4). The book is named after the file; the file's other fields go to
 * extensions.risuai. */
export function risuLorebookAsV2(json: JsonObject, rec: Recorder, fileName?: string): JsonObject {
  rec.add({ step: "risu-lorebook", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "§4",
    message: "Read as a RisuAI lorebook" });
  const risuai: JsonObject = {};
  const book: JsonObject = { entries: [], extensions: { risuai } };
  for (const [k, v] of Object.entries(json)) if (k !== "data") own(risuai, k, clone(v));
  const stem = fileStem(fileName);
  if (stem !== "") {
    book.name = stem;
    rec.add({ step: "risu-lorebook", kind: "mechanical", path: "/data/name", before: undefined, after: stem, specRef: "§4",
      message: "A RisuAI lorebook file has no name; it is named from the file name." });
  }
  book.entries = risuEntries(Array.isArray(json.data) ? json.data : [], book, "/data", "/data/entries", "risu-lorebook", rec);
  return book;
}
