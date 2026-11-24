import { voxtaContext } from "../container/voxpkg.ts";
import { clone, isObject, listed, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { languageTag } from "../text.ts";

/** Voxta's characters and memory books (phase 7 §5) as the V3 card and lorebook the later lift steps upgrade.
 * Built from public sources and unverified against real exports. Every field but Id and Name is optional; what has
 * no card home is kept in extensions.voxta. What the container knows of a package (voxpkg.ts, `voxtaContext`) comes beside the JSON, never from it: a
 * "$ccedit_voxta" key in a file is ordinary data and is kept in extensions.voxta. */

const SPEC = "phase 7 §5";
type Shape = "text" | "list" | "date";
/** Voxta's character fields with a card home, and the shape each must have. */
const CHARACTER_FIELDS: Readonly<Record<string, [string, Shape]>> = {
  Name: ["name", "text"],
  Label: ["nickname", "text"],
  Profile: ["description", "text"],
  Description: ["appearance", "text"],
  Personality: ["personality", "text"],
  Scenario: ["scenario", "text"],
  FirstMessage: ["first_mes", "text"],
  AlternativeFirstMessages: ["alternate_greetings", "list"],
  MessageExamples: ["mes_example", "text"],
  SystemPrompt: ["system_prompt", "text"],
  PostHistoryInstructions: ["post_history_instructions", "text"],
  CreatorNotes: ["creator_notes", "text"],
  Creator: ["creator", "text"],
  Tags: ["tags", "list"],
  Version: ["character_version", "text"],
  DateCreated: ["creation_date", "date"],
  DateModified: ["modification_date", "date"],
};
/** The card texts Voxta reads as Scriban templates (its macros are rewritten in these). */
const TEMPLATE_FIELDS = [
  "description", "appearance", "personality", "scenario", "first_mes", "alternate_greetings", "mes_example",
  "system_prompt", "post_history_instructions",
];
const SHAPE_TEXT: Record<Shape, string> = { text: "text", list: "a list of texts", date: "an ISO 8601 date" };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/** An ISO 8601 date (as .NET writes it: up to seven fraction digits, an offset or Z; no offset is UTC) as unix
 * seconds (negative before 1970), or undefined when it isn't one. An offset is at most 14 hours. */
export function unixSeconds(text: string): number | undefined {
  const m = ISO_DATE.exec(text.trim());
  if (!m) return undefined;
  const [, y, mo, d, h = "0", mi = "0", s = "0", , zone = "Z"] = m;
  // setUTCFullYear, not Date.UTC, which reads the years 0-99 as 1900-1999. The fraction is under a second.
  const date = new Date(0);
  date.setUTCFullYear(Number(y), Number(mo) - 1, Number(d));
  date.setUTCHours(Number(h), Number(mi), Number(s), 0);
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(mo) - 1 || date.getUTCDate() !== Number(d)
    || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return undefined;
  let offset = 0;
  if (zone.toUpperCase() !== "Z") {
    const z = /^([+-])(\d{2}):?(\d{2})?$/.exec(zone)!;
    const hours = Number(z[2]);
    const minutes = Number(z[3] ?? "0");
    if (hours > 14 || minutes > 59) return undefined;
    offset = (z[1] === "-" ? -1 : 1) * (hours * 60 + minutes) * 60_000;
  }
  return Math.floor((date.getTime() - offset) / 1000);
}

const VOXTA_MACRO = /\{\{\s*(char|user)\s*\}\}/gi;
const CARD_MACRO = /\{\{(?:char|user)\}\}/g;
const SCRIBAN = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/;

/** Rewrites Voxta's macros in the texts it is given and notes which still hold another Scriban expression. */
class Templates {
  readonly flagged: string[] = [];
  readonly rec: Recorder;
  readonly step: string;
  constructor(rec: Recorder, step: string) {
    this.rec = rec;
    this.step = step;
  }

  /** `text` with {{ char }} / {{ user }} (spaced, any case) as {{char}} / {{user}}; `path` is its V4 pointer. */
  text(text: string, path: string): string {
    const after = text.replace(VOXTA_MACRO, (_, word: string) => `{{${word.toLowerCase()}}}`);
    if (after !== text) {
      this.rec.add({ step: this.step, kind: "mechanical", path, before: text, after, specRef: SPEC,
        message: "Voxta's {{ char }} and {{ user }} became {{char}} and {{user}}." });
    }
    if (SCRIBAN.test(after.replace(CARD_MACRO, ""))) this.flagged.push(path);
    return after;
  }

  list(items: string[], path: string): string[] {
    const after = items.map((t) => t.replace(VOXTA_MACRO, (_, word: string) => `{{${word.toLowerCase()}}}`));
    if (after.some((t, i) => t !== items[i])) {
      this.rec.add({ step: this.step, kind: "mechanical", path, before: items, after, specRef: SPEC,
        message: "Voxta's {{ char }} and {{ user }} became {{char}} and {{user}}." });
    }
    if (after.some((t) => SCRIBAN.test(t.replace(CARD_MACRO, "")))) this.flagged.push(path);
    return after;
  }

  /** One info change listing the texts that still hold a Scriban expression. */
  report(): void {
    if (!this.flagged.length) return;
    this.rec.add({ step: this.step, kind: "info", path: "/data", before: undefined, after: this.flagged, specRef: SPEC,
      message: `These texts hold Scriban expressions other than {{ char }} and {{ user }}, which card applications don't run; they were left as they are: ${this.flagged.join(", ")}.` });
  }
}

/** A value of the right shape, or undefined (null is absent; any other wrong value is kept and recorded). */
function shaped(v: Json, shape: Shape): Json | undefined {
  if (shape === "text") return typeof v === "string" ? v : undefined;
  if (shape === "list") return Array.isArray(v) && v.every((x) => typeof x === "string") ? [...v] : undefined;
  return typeof v === "string" ? unixSeconds(v) : undefined;
}

/** The object with its extensions moved to the end, where a reader of the file looks for them last. */
function extensionsLast(o: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(o)) if (k !== "extensions") own(out, k, v);
  if (o.extensions !== undefined) out.extensions = o.extensions;
  return out;
}

/** `name` into the holder's extensions.voxta; a value the source already had under that name is kept as a loss. */
function putVoxta(holder: JsonObject, voxta: JsonObject, name: string, value: Json, rec: Recorder, step: string, at: string): void {
  if (Object.hasOwn(voxta, name)) {
    keepOriginal(holder, pointer(name), voxta[name]!);
    rec.add({ step, kind: "loss", path: `${at}/extensions/voxta${pointer(name)}`, before: voxta[name]!, after: undefined, specRef: "§4.3",
      message: `The source's own ${name} key clashes with what ccedit keeps in extensions.voxta.${name}; it is kept in extensions.ccedit.original.` });
  }
  own(voxta, name, value);
}

interface EntryOptions {
  rec: Recorder;
  step: string;
  /** The V4 pointer of the entries list. */
  at: string;
  templates: Templates;
  /** The Id of the book each row came from (a character's merged book records it as extensions.voxta.book). */
  owners?: (Json | undefined)[];
}

/** A memory book's Items as V3 entries: Keywords → keys, Text → content, Deleted → enabled (negated), Weight →
 * extensions.voxta.weight and insertion_order by rank (the lowest weight 1; no weight 0); every other key in the
 * entry's extensions.voxta. A row that isn't an object is passed on for the book step to record. */
function voxtaEntries(rows: Json[], o: EntryOptions): Json[] {
  const out: Json[] = [];
  const weighed: { e: JsonObject; w: number }[] = [];
  let n = 0;
  rows.forEach((row, r) => {
    if (!isObject(row)) {
      out.push(clone(row));
      return;
    }
    const path = `${o.at}/${n++}`;
    const e: JsonObject = {};
    const ext: JsonObject = {};
    e.extensions = ext;
    const voxta: JsonObject = {};
    const nulls: string[] = [];
    const wrong = (key: string, field: string, v: Json, what: string) => {
      keepOriginal(e, pointer(key), clone(v));
      o.rec.add({ step: o.step, kind: "loss", path: `${path}/${field}`, before: v, after: undefined, specRef: "§2.3",
        message: `This memory book item's ${key} wasn't ${what} and was read as absent; it is kept in extensions.ccedit.original.` });
    };
    let weight: number | undefined;
    for (const [k, v] of Object.entries(row)) {
      if (k === "Keywords") {
        if (v === null) nulls.push(k);
        else if (Array.isArray(v) && v.every((x) => typeof x === "string")) e.keys = [...v];
        else wrong(k, "keys", v, "a list of texts");
      } else if (k === "Text") {
        if (v === null) nulls.push(k);
        else if (typeof v === "string") e.content = o.templates.text(v, `${path}/content`);
        else wrong(k, "content", v, "text");
      } else if (k === "Weight") {
        if (v === null) nulls.push(k);
        else if (typeof v === "number" && Number.isFinite(v)) weight = v;
        else wrong(k, "insertion_order", v, "a number");
      } else if (k === "Deleted") {
        if (v === null) nulls.push(k);
        else if (typeof v === "boolean") e.enabled = !v;
        else wrong(k, "enabled", v, "true or false");
      } else own(voxta, k, clone(v));
    }
    if (weight !== undefined) putVoxta(e, voxta, "weight", weight, o.rec, o.step, path);
    const owner = o.owners?.[r];
    if (owner !== undefined) putVoxta(e, voxta, "book", clone(owner), o.rec, o.step, path);
    e.insertion_order = 0;
    own(ext, "voxta", voxta);
    if (nulls.length) {
      o.rec.add({ step: o.step, kind: "info", path, before: undefined, after: undefined, specRef: "§2.3",
        message: `Null fields of this memory book item were read as absent: ${nulls.join(", ")}.` });
    }
    const done = extensionsLast(e);
    if (weight !== undefined) weighed.push({ e: done, w: weight });
    out.push(done);
  });
  const ranks = [...new Set(weighed.map((x) => x.w))].sort((a, b) => a - b);
  for (const { e, w } of weighed) e.insertion_order = ranks.indexOf(w) + 1;
  return out;
}

/** The scenarios and collections ccedit keeps on the entry item, with one info change. */
function keepPackageParts(holder: JsonObject, voxta: JsonObject, extra: JsonObject, rec: Recorder, step: string): void {
  const parts: string[] = [];
  for (const name of ["scenarios", "collections"]) {
    const list = listed(extra[name]);
    if (!list.length) continue;
    putVoxta(holder, voxta, name, clone(list), rec, step, "/data");
    parts.push(`${list.length} ${name === "scenarios" ? "scenario" : "collection"}${list.length === 1 ? "" : "s"}`);
  }
  if (parts.length) {
    rec.add({ step, kind: "info", path: "/data/extensions/voxta", before: undefined, after: undefined, specRef: SPEC,
      message: `The package's ${parts.join(" and ")} have no card equivalent; they are kept in extensions.voxta.` });
  }
}

/** A file's own "$ccedit_voxta" key is ordinary data, kept in extensions.voxta. */
function noteOwnKey(rec: Recorder, step: string): void {
  rec.add({ step, kind: "info", path: "/data/extensions/voxta/$ccedit_voxta", before: undefined, after: undefined, specRef: SPEC,
    message: "The file has a \"$ccedit_voxta\" key of its own; it is kept in extensions.voxta." });
}

/** A Voxta character.json (with the container's context, `voxtaContext`) as a V3 card's `{ data }` (phase 7 §5). */
export function voxtaCharacterAsV3(json: JsonObject, rec: Recorder): JsonObject {
  const step = "voxta-character";
  rec.add({ step, kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: SPEC, message: "Read as a Voxta character" });
  const data: JsonObject = {};
  const ext: JsonObject = {};
  data.extensions = ext;
  const voxta: JsonObject = {};
  const nulls: string[] = [];
  const extra = voxtaContext(json);
  for (const [k, v] of Object.entries(json)) {
    if (Object.hasOwn(CHARACTER_FIELDS, k)) {
      const [field, shape] = CHARACTER_FIELDS[k]!;
      const read = v === null ? undefined : shaped(v, shape);
      if (v === null) nulls.push(k);
      else if (read !== undefined) own(data, field, read);
      else {
        keepOriginal(data, pointer(k), clone(v));
        rec.add({ step, kind: "loss", path: `/data/${field}`, before: v, after: undefined, specRef: "§2.3",
          message: `${k} wasn't ${SHAPE_TEXT[shape]} and was read as absent; it is kept in extensions.ccedit.original.` });
      }
    } else if (k === "Culture") {
      const tag = typeof v === "string" ? languageTag(v) : null;
      if (tag) data.language = tag;
      else {
        own(voxta, k, clone(v));
        if (v !== null) {
          rec.add({ step, kind: "info", path: "/data/extensions/voxta/Culture", before: v, after: undefined, specRef: SPEC,
            message: `Culture ${JSON.stringify(v)} isn't a language tag, so the card has no language; it is kept in extensions.voxta.` });
        }
      }
    } else {
      own(voxta, k, clone(v));
      if (k === "$ccedit_voxta") noteOwnKey(rec, step);
      if (k === "ExplicitContent" && v === true) {
        rec.add({ step, kind: "info", path: "/data/rating", before: undefined, after: undefined, specRef: SPEC,
          message: "Voxta marks this character as explicit content. Consider rating the card adult; ccedit doesn't set it for you." });
      }
    }
  }
  if (nulls.length) {
    rec.add({ step, kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§2.3",
      message: `Null fields were read as absent: ${nulls.join(", ")}.` });
  }

  const templates = new Templates(rec, step);
  for (const field of TEMPLATE_FIELDS) {
    const v = data[field];
    if (typeof v === "string") data[field] = templates.text(v, `/data/${field}`);
    else if (Array.isArray(v)) data[field] = templates.list(v as string[], `/data/${field}`);
  }

  if (isObject(extra.package)) putVoxta(data, voxta, "package", clone(extra.package), rec, step, "/data");
  keepPackageParts(data, voxta, extra, rec, step);
  const assets = listed(extra.assets).filter(isObject);
  if (assets.length) data.assets = clone(assets);
  for (const r of listed(extra.renamed).filter(isObject)) {
    const at = assets.findIndex((a) => a.uri === r.uri);
    if (at < 0) continue;
    rec.add({ step, kind: "info", path: `/data/assets/${at}/uri`, before: r.wanted, after: r.uri, specRef: "§4.3",
      message: `An earlier file's name already came out as ${String(r.wanted)} once made safe, so this one is ${String(r.uri)}.` });
  }

  const books = listed(extra.books).filter(isObject);
  const bookIds = listed(extra.bookIds).map(String);
  const linked = listed(json.MemoryBooks).filter((id): id is string => typeof id === "string");
  const found = new Set(bookIds);
  const missing = linked.filter((id) => !found.has(id));
  if (missing.length) {
    rec.add({ step, kind: "info", path: "/data/character_book", before: undefined, after: undefined, specRef: SPEC,
      message: `The character links memory books the package doesn't hold: ${missing.join(", ")}. The ids stay in extensions.voxta.MemoryBooks.` });
  }
  if (books.length) data.character_book = linkedBook(books, bookIds, data, rec, step, templates);

  own(ext, "voxta", voxta);
  templates.report();
  return { data: extensionsLast(data) };
}

/** The books a character links, in order, as its one character book (merged when there are several). */
function linkedBook(books: JsonObject[], ids: string[], data: JsonObject, rec: Recorder, step: string, templates: Templates): JsonObject {
  const rows: Json[] = [];
  const owners: (Json | undefined)[] = [];
  const kept: Json[] = [];
  books.forEach((b, i) => {
    const rest: JsonObject = {};
    for (const [k, v] of Object.entries(b)) if (k !== "Items") own(rest, k, clone(v));
    kept.push(rest);
    if (Array.isArray(b.Items)) {
      for (const item of b.Items) {
        rows.push(item);
        owners.push(ids[i]);
      }
    } else if (b.Items !== undefined && b.Items !== null) {
      keepOriginal(data, pointer("MemoryBooks", ids[i] ?? String(i), "Items"), clone(b.Items));
      rec.add({ step, kind: "loss", path: "/data/character_book/entries", before: b.Items, after: undefined, specRef: "§2.3",
        message: `The linked memory book ${JSON.stringify(b.Name ?? ids[i] ?? i)} has Items that aren't a list; it adds no entries, and the value is kept in extensions.ccedit.original.` });
    }
  });
  const book: JsonObject = {};
  const names = books.map((b) => b.Name).filter((n): n is string => typeof n === "string" && n !== "");
  if (books.length === 1) {
    if (typeof books[0]!.Name === "string") book.name = books[0]!.Name;
    if (typeof books[0]!.Description === "string") book.description = books[0]!.Description;
  } else {
    if (names.length) book.name = names.join(" + ");
    rec.add({ step, kind: "info", path: "/data/character_book", before: undefined, after: undefined, specRef: SPEC,
      message: `The ${books.length} memory books this character links were merged into its one character book, in order: ${books.map((b) => (typeof b.Name === "string" ? b.Name : ids[books.indexOf(b)])).join(", ")}. Each book's own fields are kept in extensions.voxta.books.` });
  }
  book.entries = voxtaEntries(rows, { rec, step, at: "/data/character_book/entries", templates, owners });
  book.extensions = { voxta: { books: kept } };
  return book;
}

/** A Voxta book.json (with the container's context, `voxtaContext`) as a V3 lorebook's `{ data }` (phase 7 §5). */
export function voxtaBookAsV3(json: JsonObject, rec: Recorder): JsonObject {
  const step = "voxta-book";
  rec.add({ step, kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: SPEC, message: "Read as a Voxta memory book" });
  const book: JsonObject = {};
  const ext: JsonObject = {};
  book.extensions = ext;
  const voxta: JsonObject = {};
  const extra = voxtaContext(json);
  let items: Json[] = [];
  const nulls: string[] = [];
  const wrong = (k: string, field: string, v: Json, what: string) => {
    keepOriginal(book, pointer(k), clone(v));
    rec.add({ step, kind: "loss", path: `/data/${field}`, before: v, after: undefined, specRef: "§2.3",
      message: `${k} wasn't ${what} and was read as absent; it is kept in extensions.ccedit.original.` });
  };
  for (const [k, v] of Object.entries(json)) {
    if (k === "Name" || k === "Description") {
      const field = k === "Name" ? "name" : "description";
      if (v === null) nulls.push(k);
      else if (typeof v === "string") book[field] = v;
      else wrong(k, field, v, "text");
    } else if (k === "Items") {
      if (v === null) nulls.push(k);
      else if (Array.isArray(v)) items = v;
      else wrong(k, "entries", v, "a list");
    } else {
      own(voxta, k, clone(v));
      if (k === "$ccedit_voxta") noteOwnKey(rec, step);
    }
  }
  if (nulls.length) {
    rec.add({ step, kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§2.3",
      message: `Null fields were read as absent: ${nulls.join(", ")}.` });
  }
  const templates = new Templates(rec, step);
  book.entries = voxtaEntries(items, { rec, step, at: "/data/entries", templates });
  if (isObject(extra.package)) putVoxta(book, voxta, "package", clone(extra.package), rec, step, "/data");
  keepPackageParts(book, voxta, extra, rec, step);
  const files = listed(extra.assets).filter(isObject);
  if (files.length) {
    rec.add({ step, kind: "info", path: "/data", before: undefined, after: files.map((f) => f.name ?? null), specRef: SPEC,
      message: `The package's other files travel with this lorebook (${files.length}); a lorebook can't hold files, so an export leaves them out (the original keeps them).` });
  }
  own(ext, "voxta", voxta);
  templates.report();
  return { data: extensionsLast(book) };
}
