import { clone, isObject, own, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { fileStem, risuEntries } from "./risu-lorebook.ts";

/** Module fields with a lorebook home; every other one goes to extensions.risuai. */
const BOOK_FIELDS = new Set(["name", "description", "lorebook"]);

/** The bytes a `data:…;base64,` URI holds, counted from its text. */
function dataUriBytes(uri: string): number {
  const b64 = uri.slice(uri.indexOf(",") + 1);
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/**
 * A RisuAI module (`{type: "risuModule", module}`, or the module's fields beside `type`; a `.risum` and a module
 * CHARX arrive here as that JSON, their files inlined as data URIs) as the V2 lorebook its lorebook makes (phase 7
 * §4): name, description and entries; every other module field kept in extensions.risuai.
 */
export function risuModuleAsV2(json: JsonObject, rec: Recorder, fileName?: string): JsonObject {
  rec.add({ step: "risu-module", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "§4",
    message: "Read as a RisuAI module" });
  const wrapped = isObject(json.module);
  const module: JsonObject = wrapped ? (json.module as JsonObject) : json;
  const risuai: JsonObject = { type: clone(json.type!) };
  const book: JsonObject = { entries: [], extensions: { risuai } };
  // Beside a wrapped module, anything but type and module isn't the module's: kept, and said.
  if (wrapped) {
    for (const [k, v] of Object.entries(json)) {
      if (k === "type" || k === "module") continue;
      keepOriginal(book, pointer(k), clone(v));
      rec.add({ step: "risu-module", kind: "loss", path: "/data", before: v, after: undefined, specRef: "§4",
        message: `The file's ${k} sits beside the module, not in it; it is kept in extensions.ccedit.original.` });
    }
  }
  const at = (k: string) => (wrapped ? pointer("module", k) : pointer(k));
  const kept: string[] = [];
  for (const [k, v] of Object.entries(module)) {
    if (k === "type" && !wrapped) continue;
    if (BOOK_FIELDS.has(k)) continue;
    if (k === "type") {
      // The module's own type must not overwrite risuai.type (the file's); kept under its own pointer.
      keepOriginal(book, at(k), clone(v));
      rec.add({ step: "risu-module", kind: "loss", path: "/data", before: v, after: undefined, specRef: "§4",
        message: "The module's own type is kept in extensions.ccedit.original; extensions.risuai.type is the file's." });
      continue;
    }
    own(risuai, k, clone(v));
    kept.push(k);
  }
  for (const k of ["name", "description"] as const) {
    const v = module[k];
    if (typeof v === "string") book[k] = v;
    else if (v !== undefined) {
      keepOriginal(book, at(k), clone(v));
      rec.add({ step: "risu-module", kind: "loss", path: `/data/${k}`, before: v, after: undefined, specRef: "§2.3",
        message: `The module's ${k} wasn't text and was read as absent; it is kept in extensions.ccedit.original.` });
    }
  }
  if (typeof book.name !== "string" && fileStem(fileName) !== "") {
    book.name = fileStem(fileName);
    rec.add({ step: "risu-module", kind: "mechanical", path: "/data/name", before: undefined, after: book.name, specRef: "§4",
      message: "The module has no name; it is named from the file name." });
  }
  const lore = module.lorebook;
  if (lore !== undefined && !Array.isArray(lore)) {
    keepOriginal(book, at("lorebook"), clone(lore));
    rec.add({ step: "risu-module", kind: "loss", path: "/data/entries", before: lore, after: [], specRef: "§2.3",
      message: "The module's lorebook wasn't a list and was read as empty; it is kept in extensions.ccedit.original." });
  }
  book.entries = risuEntries(Array.isArray(lore) ? lore : [], book, at("lorebook"), "/data/entries", "risu-module", rec);
  const unused = kept.filter((k) => k !== "assets");
  if (unused.length) {
    rec.add({ step: "risu-module", kind: "info", path: "/data/extensions/risuai", before: undefined, after: undefined, specRef: "§4",
      message: `The module's ${unused.join(", ")} ${unused.length === 1 ? "is" : "are"} kept in extensions.risuai; ccedit doesn't use ${unused.length === 1 ? "it" : "them"}.` });
  }
  const files = (Array.isArray(module.assets) ? module.assets : [])
    .flatMap((row) => (Array.isArray(row) && typeof row[1] === "string" && row[1].startsWith("data:") ? [row[1]] : []));
  if (files.length) {
    const bytes = files.reduce((sum, uri) => sum + dataUriBytes(uri), 0);
    rec.add({ step: "risu-module", kind: "info", path: "/data/extensions/risuai/assets", before: undefined, after: undefined, specRef: "§4",
      message: `${files.length} asset file${files.length === 1 ? " is" : "s are"} kept in extensions.risuai.assets as data URIs (${bytes} bytes in all).` });
  }
  return book;
}
