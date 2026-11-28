import { unsafeEmbeddedUri } from "../asset-path.ts";
import { isInstance } from "../caught.ts";
import { clone, dictOf, isObject, listed, type Json, type JsonObject } from "../json.ts";
import type { Change, SpecLoss } from "../model.ts";
import { pointer } from "../patch.ts";
import { Recorder, keepOriginal, ownNamespace, TOO_MANY_CHANGES, TOO_MANY_LOSSES } from "../recorder.ts";
import { finiteCopy, keptText, TOO_MANY_NON_FINITE } from "../finite.ts";
import { ReadError, WriteError } from "../errors.ts";
import { exportItems, MAX_JSON_DEPTH, MAX_LOREBOOK_ENTRIES, nestedTooDeep, TOO_MANY_ENTRIES } from "../container/safe.ts";
import { parseDefaultVariables } from "../lift/appendix-f-card.ts";
import { writtenDepth, writtenTalkativeness } from "../written-v3.ts";
import { splitV4 } from "../decorators.ts";
import { NameMap, NameSet } from "../name-map.ts";
import { risuVariableFits, stForm, writeStSettings } from "./appendix-f.ts";

export interface DownOptions {
  /** What happens to a value V3.1 has no place for: kept under extensions.ccedit.v4 (info), or dropped (loss). */
  v4Only?: "keep" | "drop";
  /** ccedit's extras (default on): scripts and variables written in SillyTavern's and RisuAI's forms (Appendix F).
   * Off, the card is the reference export's (references/v3-export.md). */
  extras?: boolean;
}

export interface DownResult {
  doc: JsonObject;
  /** Kinds "info" and "loss" only. Paths are V4 pointers. */
  changes: Change[];
  /** The reference export's loss report (references/v3-export.md, "Losses"): pointers into the V4 input, rules
   * `V3X step N`, sorted and de-duplicated. Every step 2 to 14 reports. */
  specLosses: SpecLoss[];
}

const rule = (n: number): string => `V3X step ${n}`;
/** A `null` is absent and never reported (Convention 1). */
const present = (v: Json | undefined): v is Json => v !== undefined && v !== null;
/** A finite number; a boolean is never one (Convention 2). */
const isNum = (v: Json | undefined): v is number => typeof v === "number" && Number.isFinite(v);
/** An own key's value, so a name on Object.prototype is never read. */
const get = (o: JsonObject, k: string): Json | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

/** Step 3's required texts, written `""` when absent. */
const COPIED_TEXT = ["name", "creator", "character_version", "description", "personality", "scenario", "mes_example",
  "system_prompt", "post_history_instructions", "first_mes", "creator_notes"];
/** Step 5: the texts of 3.1's Localization. */
const LOCALE_TEXT = ["name", "nickname", "description", "personality", "scenario", "first_mes", "mes_example",
  "system_prompt", "post_history_instructions", "creator_notes"];
/** The greeting lists: an item that is not a string becomes "", so the locales' greetings stay aligned. */
const GREETINGS = ["alternate_greetings", "group_only_greetings"];
/** Step 4: 3.1's keys in extensions. On a V4 card they are an application's own data, which a V3 reader would take
 * for the field, so they are removed (and reported) whether or not the card has the field. */
const RESERVED_EXT = ["localizations", "asset_info", "narration", "user_pov", "depth_prompt", "rating", "license", "talkativeness"];
/** The keys whose presence makes a card 3.1 (CHANGES_V4 §12; depth_prompt and talkativeness don't count). */
const V31_KEYS = ["localizations", "asset_info", "narration", "user_pov", "rating", "license"];
const CARD_V4_ONLY = ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice"];
const ASSET_V4_ONLY = ["alt", "rating", "credit", "license", "localizations"];
/** The keys of `data` that steps 3 to 14 read; any other key is copied (Step 2). */
const READ_KEYS = new Set([...COPIED_TEXT, ...GREETINGS, ...CARD_V4_ONLY, "scripts", "variables", "tags", "nickname", "source",
  "creation_date", "modification_date", "extensions", "language", "localizations", "narration", "user_pov", "license",
  "talkativeness", "depth_prompt", "rating", "assets", "character_book", "creator_notes_multilingual"]);
const SPEC_REF = "CHANGES_V4 §12";

/** Convention 8's fold: `A` to `Z` to `a` to `z`, nothing else. */
const foldAscii = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const hasLang = (v: Json | undefined): boolean => typeof v === "string" && foldAscii(v).includes("{{lang}}");
const MACRO_TEXTS = ["description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions", "first_mes"];

/** V3X step 15: whether the card as written has `{{lang}}` (any ASCII case) in a text where V4 replaces macros (§10.2):
 * the macro texts, each greeting, `depth_prompt.prompt`, the same fields of the written card locales, and an entry's
 * `content` and its locales' `content`. An entry's `name` and `comment` are not macro texts. */
function hasLangMacro(data: JsonObject): boolean {
  const ext = dictOf(data.extensions);
  const texts = (o: JsonObject): boolean => MACRO_TEXTS.some((k) => hasLang(o[k]))
    || GREETINGS.some((k) => listed(o[k]).some((g) => hasLang(g)));
  if (hasLang(dictOf(ext.depth_prompt).prompt) || texts(data)) return true;
  const locales = dictOf(dictOf(ext.localizations).locales);
  if (Object.values(locales).some((l) => isObject(l) && (texts(l) || hasLang(dictOf(l.depth_prompt).prompt)))) return true;
  return listed(dictOf(data.character_book).entries).some((e) => {
    if (!isObject(e)) return false;
    if (hasLang(e.content)) return true;
    return Object.values(dictOf(dictOf(e.extensions).localizations)).some((l) => isObject(l) && hasLang(l.content));
  });
}

/** The holder's derived record (phase 8 §2), taken out of its extensions: it is never written to V3.1. A `ccedit`
 * left empty by that goes too. */
function takeDerived(ext: JsonObject): string[] {
  const own = ext.ccedit;
  if (!isObject(own) || !Object.hasOwn(own, "derived")) return [];
  const names = listed(own.derived).filter((n): n is string => typeof n === "string");
  delete own.derived;
  if (!Object.keys(own).length) delete ext.ccedit;
  return names;
}

/** Writes a key as an own property, so a tag like `__proto__` is kept and not taken for the prototype. */
function put(obj: JsonObject, key: string, value: Json): void {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}

/** A rebuilt object with its keys in the order its input had them, then the others in the order written. Key order
 * has no meaning (Convention 4); keeping the input's keeps the written bytes stable. */
function inOrder(out: JsonObject, src: JsonObject): JsonObject {
  const sorted: JsonObject = {};
  for (const k of Object.keys(src)) if (Object.hasOwn(out, k)) put(sorted, k, out[k]!);
  for (const k of Object.keys(out)) if (!Object.hasOwn(sorted, k)) put(sorted, k, out[k]!);
  return sorted;
}

class Down {
  /** Held to the loss budget (packages/CHOICES.md, "Loss reports"): the spec losses are counted, as the reference's
   * export counts them. The changes have the recorder's own count, which the export leaves off, extras on or off, so
   * extras on never refuses what extras off accepts: each change is paired with a spec loss (a value kept or dropped),
   * or there is at most one per lorebook entry or asset (an entry's settings, an inline type), held to 50,000 each by
   * Step 1. A standalone lorebook's export counts its changes, which nothing pairs (phase 18 Task 5). */
  readonly rec: Recorder;
  readonly kept: JsonObject = {};
  readonly mode: "keep" | "drop";
  readonly extras: boolean;
  constructor(mode: "keep" | "drop", extras: boolean, kind: "card" | "lorebook") {
    this.mode = mode;
    this.extras = extras;
    // A standalone lorebook has no spec losses to pair its changes with, and a translation may give each entry any
    // number: there the changes are counted, under the change counter's limits (recorder.ts MAX_CHANGES). Its path is
    // the same extras on or off.
    this.rec = new Recorder({ budget: true, countChanges: kind === "lorebook" });
  }

  /** A value the reference export leaves out (references/v3-export.md, "Losses"): its spec loss under `step`, and
   * kept or dropped as any value V3 has no place for. */
  drop(at: string, value: Json, step: number, what: string): void {
    this.rec.specLoss(at, "dropped", rule(step));
    this.noPlace(at, value, what);
  }

  /** Convention 1: a value of the wrong type is read as absent and dropped at its own pointer. */
  str(v: Json | undefined, at: string, step: number): string | undefined {
    if (typeof v === "string") return v;
    if (present(v)) this.drop(at, v, step, `${at}, which is not a string,`);
    return undefined;
  }
  num(v: Json | undefined, at: string, step: number): number | undefined {
    if (isNum(v)) return v;
    if (present(v)) this.drop(at, v, step, `${at}, which is not a number,`);
    return undefined;
  }
  obj(v: Json | undefined, at: string, step: number): JsonObject | undefined {
    if (isObject(v)) return v;
    if (present(v)) this.drop(at, v, step, `${at}, which is not an object,`);
    return undefined;
  }
  /** A list of strings: an item of another kind is skipped and dropped at `…/<i>` (a `null` silently), or, in `blank`
   * mode (the greeting lists), written as "". A value that is not a list is dropped and absent. */
  strList(v: Json | undefined, at: string, step: number, blank = false): string[] | undefined {
    if (!Array.isArray(v)) {
      if (present(v)) this.drop(at, v, step, `${at}, which is not a list,`);
      return undefined;
    }
    const out: string[] = [];
    v.forEach((x, i) => {
      if (typeof x === "string") return void out.push(x);
      if (present(x)) this.drop(`${at}/${i}`, x, step, `${at}/${i}, which is not a string,`);
      if (blank) out.push("");
    });
    return out;
  }
  /** Each key of `src` outside `known`, with a value other than `null`, dropped at `at/<key>`. */
  others(src: JsonObject, known: readonly string[], at: string, step: number): void {
    for (const k of Object.keys(src)) if (!known.includes(k) && present(src[k])) this.drop(`${at}${pointer(k)}`, src[k]!, step, `The key ${at}${pointer(k)}`);
  }

  /** Step 10 writes only the assets it doesn't skip, and the lift puts a kept value back by its pointer into the card
   * it reads, so a value kept under an asset is keyed by that asset's place in the written list: `/data/assets/<i>/…`
   * of the asset written at `j` becomes `/data/assets/<j>/…`, and a later asset's value can't go back onto another
   * (phase 19 Task 3 review, I1). A skipped asset's own key, `/data/assets/<i>`, stays: it has no place, and the lift
   * reports it a loss. The changes and spec losses keep the input's pointers. One pass over the kept values. */
  rekeyAssets(placed: ReadonlyMap<number, number>): void {
    const prefix = "/data/assets/";
    const entries = Object.entries(this.kept);
    if (!entries.some(([k]) => k.startsWith(prefix))) return;
    for (const [k] of entries) delete this.kept[k];
    for (const [k, v] of entries) {
      let key = k;
      if (k.startsWith(prefix)) {
        const slash = k.indexOf("/", prefix.length);
        const j = slash < 0 ? undefined : placed.get(Number(k.slice(prefix.length, slash)));
        if (j !== undefined) key = `${prefix}${j}${k.slice(slash)}`;
      }
      this.kept[key] = v;
    }
  }

  /** A value V3.1 has no place for, at its V4 pointer: kept (info) or dropped (loss). */
  noPlace(at: string, value: Json, what: string): void {
    if (this.mode === "keep") {
      this.kept[at] = clone(value);
      this.rec.add({ step: "down.kept", kind: "info", path: at, before: value, after: undefined, specRef: SPEC_REF,
        message: `${what} has no place in V3; it is kept in extensions.ccedit.v4.` });
    } else {
      this.rec.add({ step: "down.dropped", kind: "loss", path: at, before: value, after: undefined, specRef: SPEC_REF,
        message: `${what} has no place in V3 and was left out.` });
    }
  }

  /** A value the export wrote in another form (a clamped talkativeness, a floored depth: `changed`, not a loss): in
   * keep mode its original goes under extensions.ccedit.v4, so V3.1 to V4 returns it. The V3 card is the same in both
   * modes. */
  keepOriginal(at: string, value: Json, what: string): void {
    if (this.mode !== "keep") return;
    this.kept[at] = clone(value);
    this.rec.add({ step: "down.kept", kind: "info", path: at, before: value, after: undefined, specRef: SPEC_REF,
      message: `${what} is written in its V3 form; the original is kept in extensions.ccedit.v4.` });
  }

  fingerprint(at: string, value: Json): void {
    this.rec.add({ step: "down.fingerprints", kind: "info", path: at, before: value, after: undefined, specRef: SPEC_REF,
      message: "Fingerprints of the base text have no place in V3 and were left out." });
  }

  /** A standalone lorebook (kind "lorebook", which the reference export doesn't cover): the book's own localizations
   * and each entry's translations (card_v4.py:388-392), the rest copied as it is; `at` points at the book. A card's book
   * is `bookOut`'s (V3X steps 11 to 13). */
  plainBook(book: JsonObject, at: string): void {
    if (Object.hasOwn(book, "localizations")) {
      this.noPlace(`${at}/localizations`, book.localizations!, "The lorebook's own localizations");
      delete book.localizations;
    }
    listed(book.entries).forEach((entry, i) => {
      if (!isObject(entry)) return;
      const here = `${at}/entries/${i}`;
      const ext = dictOf(entry.extensions);
      if (Object.hasOwn(ext, "localizations")) {
        this.noPlace(`${here}/extensions/localizations`, ext.localizations!, "An application's own extensions.localizations on a lorebook entry");
        delete ext.localizations;
      }
      if (takeDerived(ext).includes("decorators")) this.stSettings(entry, ext, here);
      entry.extensions = ext;
      if (!isObject(entry.localizations)) return;
      const out: JsonObject = {};
      for (const [tag, found] of Object.entries(entry.localizations)) {
        // A translation that is not an object (§13.4 step 7 copies one, packages/CHOICES.md "Step 7, a locale") goes
        // back as it is.
        if (!isObject(found)) {
          put(out, tag, found);
          continue;
        }
        const loc = { ...found };
        const where = `${here}/localizations${pointer(tag)}`;
        if (Object.hasOwn(loc, "additional_keys")) {
          this.noPlace(`${where}/additional_keys`, loc.additional_keys!, "A translation's additional_keys");
          delete loc.additional_keys;
        }
        if (Object.hasOwn(loc, "base_hash")) {
          this.fingerprint(`${where}/base_hash`, loc.base_hash!);
          delete loc.base_hash;
        }
        put(out, tag, loc);
      }
      delete entry.localizations;
      ext.localizations = out;
    });
  }

  bool(v: Json | undefined, at: string, step: number): boolean | undefined {
    if (typeof v === "boolean") return v;
    if (present(v)) this.drop(at, v, step, `${at}, which is not a boolean,`);
    return undefined;
  }

  /** V3X step 11: the card's lorebook, its fields each read by type; `at` points at the book. Returns `undefined`
   * when the card has none or it is not an object (reported). */
  bookOut(found: Json | undefined, at: string): JsonObject | undefined {
    const book = this.obj(found, at, 11);
    if (book === undefined) return undefined;
    const out: JsonObject = {};
    for (const k of ["name", "description"]) {
      const s = this.str(get(book, k), `${at}/${k}`, 11);
      if (s !== undefined) out[k] = s;
    }
    for (const k of ["scan_depth", "token_budget"]) {
      const n = this.num(get(book, k), `${at}/${k}`, 11);
      if (n !== undefined) out[k] = n;
    }
    const recursive = this.bool(get(book, "recursive_scanning"), `${at}/recursive_scanning`, 11);
    if (recursive !== undefined) out.recursive_scanning = recursive;
    const ev = get(book, "extensions");
    out.extensions = isObject(ev) ? clone(ev) : {};
    if (!isObject(ev) && present(ev)) this.drop(`${at}/extensions`, ev, 11, `${at}/extensions, which is not an object,`);
    const entries: Json[] = [];
    const raw = get(book, "entries");
    if (Array.isArray(raw)) {
      raw.forEach((e, i) => {
        if (isObject(e)) entries.push(this.entryOut(e, `${at}/entries/${i}`));
        else if (present(e)) this.drop(`${at}/entries/${i}`, e, 11, `${at}/entries/${i}, which is not an object,`);
      });
    } else if (present(raw)) this.drop(`${at}/entries`, raw, 11, `${at}/entries, which is not a list,`);
    out.entries = entries;
    const own = get(book, "localizations");
    if (present(own)) this.drop(`${at}/localizations`, own, 11, "The lorebook's own localizations");
    this.others(book, ["name", "description", "scan_depth", "token_budget", "recursive_scanning", "extensions", "entries", "localizations"], at, 11);
    return inOrder(out, book);
  }

  /** V3X steps 12 and 13: an entry rebuilt with V4's defaults, and its translations as `extensions.localizations`;
   * `at` points at the entry. Content is copied exactly, decorators included. */
  entryOut(src: JsonObject, at: string): JsonObject {
    const out: JsonObject = {};
    out.keys = this.strList(get(src, "keys"), `${at}/keys`, 12) ?? [];
    out.content = this.str(get(src, "content"), `${at}/content`, 12) ?? "";
    out.use_regex = this.bool(get(src, "use_regex"), `${at}/use_regex`, 12) ?? false;
    out.enabled = this.bool(get(src, "enabled"), `${at}/enabled`, 12) ?? true;
    out.insertion_order = this.num(get(src, "insertion_order"), `${at}/insertion_order`, 12) ?? 0;
    const ev = get(src, "extensions");
    const ext = isObject(ev) ? clone(ev) : {};
    if (!isObject(ev) && present(ev)) this.drop(`${at}/extensions`, ev, 12, `${at}/extensions, which is not an object,`);
    if (Object.hasOwn(ext, "localizations")) {
      this.drop(`${at}/extensions/localizations`, ext.localizations!, 12, "An application's own extensions.localizations on a lorebook entry");
      delete ext.localizations;
    }
    if (takeDerived(ext).includes("decorators")) this.stSettings(out, ext, at);
    out.extensions = ext;
    const id = get(src, "id");
    if (typeof id === "string" || isNum(id)) out.id = id;
    else if (present(id)) this.drop(`${at}/id`, id, 12, `${at}/id, which is not a string or a number,`);
    for (const k of ["name", "comment"]) {
      const s = this.str(get(src, k), `${at}/${k}`, 12);
      if (s !== undefined) out[k] = s;
    }
    for (const k of ["case_sensitive", "constant"]) {
      const b = this.bool(get(src, k), `${at}/${k}`, 12);
      if (b !== undefined) out[k] = b;
    }
    const priority = this.num(get(src, "priority"), `${at}/priority`, 12);
    if (priority !== undefined) out.priority = priority;
    this.others(src, ["keys", "content", "use_regex", "enabled", "insertion_order", "extensions", "id", "name", "comment",
      "case_sensitive", "constant", "priority", "localizations"], at, 12);

    const locs = this.obj(get(src, "localizations"), `${at}/localizations`, 13);
    if (locs !== undefined) {
      const written: JsonObject = {};
      for (const tag of Object.keys(locs)) {
        const where = `${at}/localizations${pointer(tag)}`;
        const loc = this.obj(locs[tag], where, 13);
        if (loc === undefined) continue;
        const lo: JsonObject = {};
        const keys = this.strList(get(loc, "keys"), `${where}/keys`, 13);
        if (keys !== undefined) lo.keys = keys;
        for (const k of ["content", "name", "comment"]) {
          const s = this.str(get(loc, k), `${where}/${k}`, 13);
          if (s !== undefined) lo[k] = s;
        }
        // additional_keys has no place; base_hash is a fingerprint (an info change, never kept); any other key has none.
        const more = get(loc, "additional_keys");
        if (present(more)) this.drop(`${where}/additional_keys`, more, 13, "A translation's additional_keys");
        if (present(get(loc, "base_hash"))) {
          this.rec.specLoss(`${where}/base_hash`, "dropped", rule(13));
          this.fingerprint(`${where}/base_hash`, loc.base_hash!);
        }
        this.others(loc, ["keys", "content", "name", "comment", "additional_keys", "base_hash"], where, 13);
        put(written, tag, inOrder(lo, loc));
      }
      ext.localizations = written;
    }
    return inOrder(out, src);
  }

  /** An entry whose decorators the lift built from its SillyTavern settings: those settings written from its
   * current run (down/appendix-f.ts writeStSettings), with one info change when that changes them. */
  stSettings(entry: JsonObject, ext: JsonObject, at: string): void {
    const content = typeof entry.content === "string" ? entry.content : "";
    const { written, dropped } = writeStSettings(ext, content);
    const gone = Object.keys(dropped);
    if (!written.length && !gone.length) return;
    const parts = [...(written.length ? [`written from them: ${written.join(", ")}`] : []), ...(gone.length ? [`not written: ${gone.join(", ")}`] : [])];
    const removed = !splitV4(content).run.length;
    this.rec.add({ step: "down.decorators", kind: "info", path: at, before: removed ? dropped : undefined, after: undefined, specRef: "App. F.1",
      message: removed ? "decorators removed in V4; SillyTavern settings not written" : `decorators changed in V4; SillyTavern settings ${parts.join("; ")}` });
  }

  /** V3X step 5: a card locale rebuilt from 3.1's Localization fields, each read by Convention 1; `at` points at it.
   * Its fingerprints (`meta.base_hashes`) are left out (an info change; the spec loss of Step 5), and so is every
   * other key, `appearance` and `voice` among them. */
  locale(src: JsonObject, at: string): JsonObject {
    const out: JsonObject = {};
    for (const k of LOCALE_TEXT) {
      const s = this.str(get(src, k), `${at}/${k}`, 5);
      if (s !== undefined) out[k] = s;
    }
    for (const k of GREETINGS) {
      const l = this.strList(get(src, k), `${at}/${k}`, 5, true);
      if (l !== undefined) out[k] = l;
    }
    const nested = (key: string, strings: string[], numbers: string[] = []): void => {
      const o = this.obj(get(src, key), `${at}/${key}`, 5);
      if (o === undefined) return;
      const w: JsonObject = {};
      for (const k of strings) {
        const s = this.str(get(o, k), `${at}/${key}/${k}`, 5);
        if (s !== undefined) w[k] = s;
      }
      for (const k of numbers) {
        const n = this.num(get(o, k), `${at}/${key}/${k}`, 5);
        if (n !== undefined) w[k] = n;
      }
      if (key === "meta" && present(get(o, "base_hashes"))) {
        this.rec.specLoss(`${at}/meta/base_hashes`, "dropped", rule(5));
        this.fingerprint(`${at}/meta/base_hashes`, o.base_hashes!);
      }
      this.others(o, [...strings, ...numbers, ...(key === "meta" ? ["base_hashes"] : [])], `${at}/${key}`, 5);
      out[key] = inOrder(w, o);
    };
    nested("user_pov", ["role"]);
    nested("depth_prompt", ["prompt"]);
    nested("meta", ["origin", "translator"], ["based_on"]);
    this.others(src, [...LOCALE_TEXT, ...GREETINGS, "user_pov", "depth_prompt", "meta"], at, 5);
    return inOrder(out, src);
  }

  /** An extensions.ccedit.v4 already on the input is not this conversion's: it is kept like any value V3 can't hold. */
  priorKept(ext: JsonObject): void {
    if (!isObject(ext.ccedit) || !Object.hasOwn(ext.ccedit, "v4")) return;
    this.noPlace("/data/extensions/ccedit/v4", ext.ccedit.v4!, "An existing extensions.ccedit.v4");
    delete ext.ccedit.v4;
  }

  /** extensions.ccedit.v4 on the holder: only what this conversion kept. */
  place(holder: JsonObject): void {
    for (const [at, n] of this.notFinite) keepOriginal(holder, at, keptText(n));
    if (!Object.keys(this.kept).length) return;
    ownNamespace(holder).v4 = this.kept;
  }

  /** The numbers that are not finite read as absent, with their V4 pointers: in keep mode their text goes under
   * extensions.ccedit.original (JSON can hold no NaN, and ccedit.v4 would put the text back in the number's place). */
  readonly notFinite: [string, number][] = [];

  /** packages/CHOICES.md, "Conversion, numbers" (V3X step 1): each number that is not finite is read as absent, as
   * `null` is, and reported dropped at its own pointer; more than 1,000, or pointers to them past 1,000,000
   * characters, refuse the card (WriteError). The document passed in is not changed. */
  finite(doc: JsonObject, spec: boolean): JsonObject {
    const found: [string, number][] = [];
    const read = finiteCopy(doc, (at, n) => found.push([at, n]));
    if (read === undefined) throw new WriteError("not-finite", `The card can't be exported to V3: ${TOO_MANY_NON_FINITE}.`);
    for (const [at, n] of found) {
      if (spec) this.rec.specLoss(at, "dropped", rule(1));
      const text = keptText(n);
      if (this.mode === "keep") {
        this.notFinite.push([at, n]);
        this.rec.add({ step: "down.not-finite", kind: "info", path: at, before: text, after: null, specRef: "§2.3",
          message: `A number that is not finite (${text}) has no JSON form and was read as absent; it is kept in extensions.ccedit.original as the text ${JSON.stringify(text)}.` });
      } else {
        this.rec.add({ step: "down.not-finite", kind: "loss", path: at, before: text, after: null, specRef: "§2.3",
          message: `A number that is not finite (${text}) has no JSON form and was read as absent.` });
      }
    }
    return read;
  }
}

/** V3X step 2: the frame's other top-level keys and `creator_notes_multilingual` dropped; a key of `data` that no
 * step reads copied as it is. */
function frame(doc: JsonObject, src: JsonObject, data: JsonObject, down: Down): void {
  for (const k of Object.keys(doc)) {
    if (k !== "spec" && k !== "spec_version" && k !== "data") down.drop(pointer(k), doc[k]!, 2, `The top-level key ${JSON.stringify(k)}`);
  }
  if (Object.hasOwn(src, "creator_notes_multilingual")) {
    down.drop("/data/creator_notes_multilingual", src.creator_notes_multilingual!, 2, "creator_notes_multilingual (removed by V4; its languages are the locales)");
  }
  for (const k of Object.keys(src)) if (!READ_KEYS.has(k)) put(data, k, clone(src[k]!));
}

/** A tag of Step 3's list, with its index in the input; an added tag has `i` -1. */
interface Tag { t: string; i: number }

/** V3X step 3: the fields V3 has with the same name, type and meaning, with V4's defaults. Returns the tags. */
function copied(src: JsonObject, data: JsonObject, down: Down): Tag[] {
  for (const k of COPIED_TEXT) data[k] = down.str(get(src, k), `/data/${k}`, 3) ?? "";
  down.strList(get(src, "tags"), "/data/tags", 3);
  const raw = get(src, "tags");
  // Each tag with its index in the input list, which Step 9 reports a removal at.
  const tags: Tag[] = Array.isArray(raw) ? raw.flatMap((t, i) => (typeof t === "string" ? [{ t, i }] : [])) : [];
  for (const k of GREETINGS) data[k] = down.strList(get(src, k), `/data/${k}`, 3, true) ?? [];
  const nickname = down.str(get(src, "nickname"), "/data/nickname", 3);
  if (nickname !== undefined) data.nickname = nickname;
  const source = down.strList(get(src, "source"), "/data/source", 3);
  if (source !== undefined) data.source = source;
  for (const k of ["creation_date", "modification_date"]) {
    const n = down.num(get(src, k), `/data/${k}`, 3);
    if (n !== undefined) data[k] = n;
  }
  return tags;
}

/** V3X step 4: the card's extensions copied, 3.1's eight names removed from the copy. Also takes out ccedit's own
 * records (an earlier ccedit.v4, the derived list), which are never written. */
function extensionsOf(src: JsonObject, down: Down): { ext: JsonObject; derived: string[] } {
  const found = get(src, "extensions");
  const ext = isObject(found) ? clone(found) : {};
  if (!isObject(found) && present(found)) down.drop("/data/extensions", found, 4, "extensions, which is not an object,");
  down.priorKept(ext);
  const derived = takeDerived(ext);
  for (const k of RESERVED_EXT) {
    if (!Object.hasOwn(ext, k)) continue;
    down.drop(pointer("data", "extensions", k), ext[k]!, 4, `The application data extensions.${k}`);
    delete ext[k];
  }
  return { ext, derived };
}

/** V3X step 5: `language` and `localizations` as `extensions.localizations`. */
function languages(src: JsonObject, ext: JsonObject, down: Down): void {
  const out: JsonObject = {};
  const language = down.str(get(src, "language"), "/data/language", 5);
  if (language !== undefined) out.language = language;
  const locs = down.obj(get(src, "localizations"), "/data/localizations", 5);
  if (locs !== undefined) {
    const locales: JsonObject = {};
    for (const tag of Object.keys(locs)) {
      const at = pointer("data", "localizations", tag);
      const loc = down.obj(locs[tag], at, 5);
      if (loc !== undefined) put(locales, tag, down.locale(loc, at));
    }
    out.locales = locales;
  }
  if (Object.keys(out).length) ext.localizations = out;
}

/** V3X step 6: `narration`, `user_pov`, `license` and `talkativeness` under their 3.1 names. */
function standardKeys(src: JsonObject, ext: JsonObject, down: Down): void {
  const narration = down.obj(get(src, "narration"), "/data/narration", 6);
  if (narration !== undefined) {
    const w: JsonObject = {};
    for (const k of ["person", "tense"]) {
      const s = down.str(get(narration, k), `/data/narration/${k}`, 6);
      if (s !== undefined) w[k] = s;
    }
    down.others(narration, ["person", "tense"], "/data/narration", 6);
    ext.narration = inOrder(w, narration);
  }

  const pov = down.obj(get(src, "user_pov"), "/data/user_pov", 6);
  if (pov !== undefined) {
    const w: JsonObject = {};
    const role = down.str(get(pov, "role"), "/data/user_pov/role", 6);
    if (role !== undefined) w.role = role;
    const genders = get(pov, "genders");
    if (Array.isArray(genders)) {
      w.genders = genders.filter((g, i) => {
        if (g === "female" || g === "male" || g === "nonbinary") return true;
        if (present(g)) down.drop(`/data/user_pov/genders/${i}`, g, 6, `/data/user_pov/genders/${i}, which is not female, male or nonbinary,`);
        return false;
      });
    } else if (present(genders)) down.drop("/data/user_pov/genders", genders, 6, "/data/user_pov/genders, which is not a list,");
    down.others(pov, ["role", "genders"], "/data/user_pov", 6);
    ext.user_pov = inOrder(w, pov);
  }

  // 3.1 makes `id` required: a license with no string id states no terms and is dropped whole.
  const license = get(src, "license");
  if (isObject(license) && typeof license.id === "string") {
    const w: JsonObject = { id: license.id };
    const url = down.str(get(license, "url"), "/data/license/url", 6);
    if (url !== undefined) w.url = url;
    down.others(license, ["id", "url"], "/data/license", 6);
    ext.license = inOrder(w, license);
  } else if (present(license)) down.drop("/data/license", license, 6, isObject(license) ? "A license with no id (a string)" : "/data/license, which is not an object,");

  const talk = down.num(get(src, "talkativeness"), "/data/talkativeness", 6);
  if (talk !== undefined) {
    const clamped = writtenTalkativeness(talk);
    if (clamped !== talk) {
      down.keepOriginal("/data/talkativeness", talk, `talkativeness ${talk}`);
      down.rec.specLoss("/data/talkativeness", "changed", rule(6));
      down.rec.add({ step: "down.talkativeness", kind: "info", path: "/data/talkativeness", before: talk, after: clamped, specRef: "§5.5",
        message: `talkativeness ${talk} is outside 0 to 1; it is written ${clamped}.` });
    }
    ext.talkativeness = clamped;
  }
}

/** V3X step 7: `depth_prompt` written out as `{prompt, depth, role}`, V4's defaults filled. */
function depthPrompt(src: JsonObject, ext: JsonObject, down: Down): void {
  const dp = down.obj(get(src, "depth_prompt"), "/data/depth_prompt", 7);
  if (dp === undefined) return;
  const prompt = down.str(get(dp, "prompt"), "/data/depth_prompt/prompt", 7) ?? "";
  const found = down.num(get(dp, "depth"), "/data/depth_prompt/depth", 7);
  const depth = found === undefined ? 4 : writtenDepth(found);
  if (found !== undefined && depth !== found) {
    down.keepOriginal("/data/depth_prompt/depth", found, `depth_prompt.depth ${found}`);
    down.rec.add({ step: "down.depth_prompt", kind: "info", path: "/data/depth_prompt/depth", before: found, after: depth, specRef: "§5.2",
      message: `depth_prompt.depth ${found} is written ${depth}, as V4 reads it.` });
  }
  const r = get(dp, "role");
  const role = r === "system" || r === "user" || r === "assistant" ? r : "system";
  if (role !== r && present(r)) down.drop("/data/depth_prompt/role", r, 7, "/data/depth_prompt/role, which is not system, user or assistant,");
  down.others(dp, ["prompt", "depth", "role"], "/data/depth_prompt", 7);
  ext.depth_prompt = inOrder({ prompt, depth, role }, dp);
}

const RATINGS = ["general", "mature", "adult"];
const isRating = (r: Json | undefined): r is string => typeof r === "string" && RATINGS.includes(r);

/** V3X step 8: the rating a V4 reader reads, the highest of the card's own and every asset's (an asset Step 10 skips
 * counts too), written to `extensions.rating`. Returns the rating written. A rating that is none of the three is read
 * as absent; the card's own is dropped. One that differs from the card's own is a `changed` loss at `/data/rating`. */
function rating(src: JsonObject, ext: JsonObject, down: Down): string | undefined {
  const own = get(src, "rating");
  let written: string | undefined;
  if (isRating(own)) written = own;
  else if (present(own)) down.drop("/data/rating", own, 8, "/data/rating, which is not general, mature or adult,");
  const assets = get(src, "assets");
  if (Array.isArray(assets)) {
    for (const a of assets) {
      const r = isObject(a) ? get(a, "rating") : undefined;
      if (isRating(r) && (written === undefined || RATINGS.indexOf(r) > RATINGS.indexOf(written))) written = r;
    }
  }
  if (written === undefined) return undefined;
  if (written !== own) {
    down.rec.specLoss("/data/rating", "changed", rule(8));
    down.rec.add({ step: "down.rating", kind: "info", path: "/data/rating", before: own, after: written, specRef: "§5.4, §7.8",
      message: `The rating is written ${written}, the highest of the card's and its assets': a V4 reader reads it so.` });
  }
  ext.rating = written;
  return written;
}

/** Tag comparison (Convention 8): `A` to `Z` folded to `a` to `z`, nothing else. */
const fold = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const same = (a: string, b: string): boolean => fold(a) === fold(b);

/** V3X step 9: `nsfw` for the rating written, and the point-of-view tags for the genders written, so the tags say what
 * the keys say. A removed tag is a loss at its index; an added tag is an info change only. */
function tagList(tags: Tag[], written: string | undefined, pov: Json | undefined, down: Down): string[] {
  let items = tags;
  const remove = (pred: (t: string) => boolean): void => {
    items = items.filter((x) => {
      if (!pred(x.t)) return true;
      down.drop(`/data/tags/${x.i}`, x.t, 9, `The tag ${JSON.stringify(x.t)}, which the card's keys contradict,`);
      return false;
    });
  };
  const append = (t: string): void => void (items = [...items, { t, i: -1 }]);
  if (written === "adult") {
    if (!items.some((x) => same(x.t, "nsfw"))) append("nsfw");
  } else if (written === "general" || written === "mature") remove((t) => same(t, "nsfw"));
  if (isObject(pov)) {
    const g = Array.isArray(pov.genders) ? pov.genders : undefined;
    const wanted: string[] = [];
    if (g?.includes("female")) wanted.push("female pov");
    if (g?.includes("male")) wanted.push("male pov");
    if (g !== undefined && g.length === 0) wanted.push("any pov");
    remove((t) => ["female pov", "male pov", "any pov"].some((n) => same(t, n)) && !wanted.some((n) => same(t, n)));
    for (const w of wanted) if (!items.some((x) => same(x.t, w))) append(w);
  }
  const added = items.filter((x) => x.i === -1).map((x) => x.t);
  const out = items.map((x) => x.t);
  if (added.length) {
    down.rec.add({ step: "down.tags", kind: "info", path: "/data/tags", before: tags.map((x) => x.t), after: out, specRef: SPEC_REF,
      message: `Tags were added so a 3.1 reader sees the rating and who the card is written for: ${added.join(", ")}.` });
  }
  return out;
}

/** An asset as Step 10 holds it while it works: its index in the input, what is written, and `bound`, the input index
 * of the asset its `variant_of` named in the input (`boundBefore`), or -1. */
interface Held { i: number; type: string; uri: string; name: string; ext: string; lang?: string; variant_of?: string; bound: number }

/** A map keyed on a type and a name, both the card's own text of any length, so kept in NameMaps (name-map.ts), where
 * a long one costs its length (the reference's PairMap). */
class PairMap<V> {
  private readonly types = new NameMap<NameMap<V>>();
  get(type: string, name: string): V | undefined { return this.types.get(type)?.get(name); }
  set(type: string, name: string, value: V): void {
    let names = this.types.get(type);
    if (names === undefined) this.types.set(type, (names = new NameMap<V>()));
    names.set(name, value);
  }
}

/** A variant has both `lang` and `variant_of` (3.1, "Language variants"). */
const isVariant = (a: Held): boolean => a.lang !== undefined && a.variant_of !== undefined;

/** An asset's `variant_of` left out, a loss in both modes: the renames are not undone by V3.1 to V4 (the round trip's
 * difference 10), so a kept `variant_of` would come back naming another asset than it named in the input. */
function loseVariantOf(a: Held, why: string, down: Down): void {
  const at = `/data/assets/${a.i}/variant_of`;
  down.rec.specLoss(at, "dropped", rule(10));
  down.rec.add({ step: "down.assets", kind: "loss", path: at, before: a.variant_of, after: undefined, specRef: SPEC_REF,
    message: `The variant_of ${JSON.stringify(a.variant_of)} ${why}, so it was left out.` });
  delete a.variant_of;
}

/** Each `variant_of` of `group` that is `name`, which no asset of the group has: it named no asset and would come to
 * name the one about to be renamed `name`, so it is dropped (the reference's dropDangling). */
function dropDangling(group: readonly Held[], name: string, down: Down): void {
  for (const a of group) {
    if (a.variant_of === name) loseVariantOf(a, `named no asset, and in V3 it would name the icon renamed ${JSON.stringify(name)}`, down);
  }
}

/** One icon written `main` (reported changed), after each `variant_of` that was `main`, naming no asset, is dropped.
 * Every icon's `variant_of` that is the old name follows, a variant's or not: the name chose this asset (V4 §7.6), and
 * would name none, or another icon, once it is renamed. */
function renameMain(pick: Held, icons: readonly Held[], down: Down): void {
  const old = pick.name;
  dropDangling(icons, "main", down);
  pick.name = "main";
  down.rec.specLoss(`/data/assets/${pick.i}/name`, "changed", rule(10));
  down.rec.add({ step: "down.assets", kind: "info", path: `/data/assets/${pick.i}/name`, before: old, after: "main", specRef: SPEC_REF,
    message: `The main icon ${JSON.stringify(old)} is written "main" in V3, as the reference export does.` });
  for (const a of icons) {
    if (a.variant_of !== old) continue;
    a.variant_of = "main";
    down.rec.specLoss(`/data/assets/${a.i}/variant_of`, "changed", rule(10));
    down.rec.add({ step: "down.assets", kind: "info", path: `/data/assets/${a.i}/variant_of`, before: old, after: "main", specRef: SPEC_REF,
      message: `The icon ${JSON.stringify(a.name)} names "main" in its variant_of in V3, the renamed main icon.` });
  }
}

/** Of two or more assets of `group` named `main`, the first that isn't a variant (else the first) keeps the name and
 * each other takes the first free `main2`, `main3`, …, reported changed. A name is free when no asset of the group has
 * it and no asset of `list` names it in its `variant_of` (the reference's oneMain). */
function oneMain(list: readonly Held[], group: readonly Held[], down: Down): void {
  const named = group.filter((a) => a.name === "main");
  if (named.length < 2) return;
  const keep = named.find((a) => !isVariant(a)) ?? named[0]!;
  const used = new NameSet(group.map((a) => a.name));
  for (const a of list) if (a.variant_of !== undefined) used.add(a.variant_of);
  let k = 2;
  for (const a of named) {
    if (a === keep) continue;
    while (used.has(`main${k}`)) k++;
    a.name = `main${k}`;
    used.add(a.name);
    const at = `/data/assets/${a.i}/name`;
    down.rec.specLoss(at, "changed", rule(10));
    down.rec.add({ step: "down.assets", kind: "info", path: at, before: "main", after: a.name, specRef: SPEC_REF,
      message: `Another ${a.type} named "main" is written ${JSON.stringify(a.name)} in V3, which allows one.` });
  }
}

/** For each item of the input's `assets`, the index of the asset its `variant_of` named there: the first item of the
 * item's `type` that isn't a variant and has that name (V4 §7.6: variants are passed over), or -1 (the reference's
 * boundBefore). The types are the input's own, and an item Step 10 skips still counts when its `type` and `name` are
 * strings. */
function boundBefore(raw: readonly Json[]): number[] {
  const variant = (a: JsonObject): boolean => typeof get(a, "lang") === "string" && typeof get(a, "variant_of") === "string";
  const first = new PairMap<number>();
  raw.forEach((a, i) => {
    if (!isObject(a) || variant(a)) return;
    const type = get(a, "type"), name = get(a, "name");
    if (typeof type === "string" && typeof name === "string" && first.get(type, name) === undefined) first.set(type, name, i);
  });
  return raw.map((a) => {
    if (!isObject(a)) return -1;
    const type = get(a, "type"), named = get(a, "variant_of");
    return typeof type === "string" && typeof named === "string" ? first.get(type, named) ?? -1 : -1;
  });
}

/** After the renames and drops of Step 10, no `variant_of` comes to name another asset than it named in the input (the
 * reference's keepBindings). Each that would is dropped, and a variant that loses its `variant_of` is no variant any
 * more, so the same is asked of the `variant_of` that are its name, until none is left. Linear: each asset is freed at
 * most once, and each `variant_of` dropped at most once. */
function keepBindings(list: readonly Held[], down: Down): void {
  const first = new PairMap<number>(); // the first asset of a type and name that isn't a variant: the one a name chooses
  const naming = new PairMap<Held[]>(); // the assets whose `variant_of` is that name
  for (const a of list) {
    if (!isVariant(a) && first.get(a.type, a.name) === undefined) first.set(a.type, a.name, a.i);
    if (a.variant_of === undefined) continue;
    const others = naming.get(a.type, a.variant_of);
    if (others === undefined) naming.set(a.type, a.variant_of, [a]);
    else others.push(a);
  }
  const freed: Held[] = []; // the variants that lost their `variant_of` here
  const drop = (a: Held): void => {
    if (isVariant(a)) freed.push(a);
    loseVariantOf(a, "would name another asset in V3 than it named in V4", down);
  };
  for (const a of list) {
    if (a.variant_of === undefined) continue;
    const now = first.get(a.type, a.variant_of);
    if (now !== undefined && now !== a.bound) drop(a);
  }
  for (let a = freed.pop(); a !== undefined; a = freed.pop()) {
    const now = first.get(a.type, a.name);
    if (now !== undefined && now < a.i) continue; // an earlier asset has the name: nothing changes
    first.set(a.type, a.name, a.i);
    // It was a variant in the input, so no `variant_of` named it there.
    for (const v of naming.get(a.type, a.name) ?? []) if (v.variant_of !== undefined) drop(v);
  }
}

/** V3X step 10: `assets` as `{type, uri, name, ext}`, the language variants in `extensions.asset_info`, the main names
 * (packages/CHOICES.md, "V3 export, main names") and each `variant_of` held to the asset it named. */
function assetList(src: JsonObject, ext: JsonObject, data: JsonObject, down: Down): void {
  const raw = get(src, "assets");
  if (!Array.isArray(raw)) {
    if (present(raw)) down.drop("/data/assets", raw, 10, "/data/assets, which is not a list,");
    return;
  }
  const list: Held[] = [];
  const placed = new Map<number, number>(); // input index → place in the written list
  const bound = boundBefore(raw);
  raw.forEach((a, i) => {
    const at = pointer("data", "assets", i);
    if (!isObject(a)) {
      if (present(a)) down.drop(at, a, 10, `${at}, which is not an object,`);
      return;
    }
    const [type, uri, name, ex] = (["type", "uri", "name", "ext"] as const).map((k) => get(a, k));
    if (typeof type !== "string" || typeof uri !== "string" || typeof name !== "string" || typeof ex !== "string") {
      down.drop(at, a, 10, `The asset ${at}, which lacks a type, uri, name or ext (a string),`);
      return;
    }
    // An `embeded://` path the writers refuse would name a file outside the archive's folder to whoever resolves it;
    // the asset is skipped as a malformed one is.
    const unsafe = unsafeEmbeddedUri(uri);
    if (unsafe !== null) {
      down.drop(at, a, 10, `The asset ${at}, whose uri ${unsafe},`);
      return;
    }
    const h: Held = { i, type: type === "inline" ? "x-risu-asset" : type, uri, name, ext: ex, bound: bound[i]! };
    if (type === "inline") {
      down.rec.add({ step: "down.assets", kind: "info", path: `${at}/type`, before: "inline", after: "x-risu-asset", specRef: SPEC_REF,
        message: "The asset type inline is written x-risu-asset, its name in V3." });
    }
    const lang = down.str(get(a, "lang"), `${at}/lang`, 10);
    if (lang !== undefined) h.lang = lang;
    const variantOf = down.str(get(a, "variant_of"), `${at}/variant_of`, 10);
    if (variantOf !== undefined) h.variant_of = variantOf;
    down.others(a, ["type", "uri", "name", "ext", "lang", "variant_of"], at, 10);
    placed.set(i, list.length);
    list.push(h);
  });

  // The main icon (ruling R10): written `main` when the output has two or more icons, exactly one is not a variant,
  // and no other is named `main`; the `variant_of` that name it follow.
  const icons = list.filter((a) => a.type === "icon");
  if (icons.length >= 2) {
    const mains = icons.filter((a) => !isVariant(a));
    const main = mains[0];
    if (mains.length === 1 && main !== undefined && main.name !== "main" && !icons.some((a) => a !== main && a.name === "main")) {
      renameMain(main, icons, down);
    }
    // V3 holds exactly one icon named `main` when it has two or more (packages/CHOICES.md, "V3 export, main names"):
    // with none, the first icon that isn't a variant (else the first) is named `main`, and the `variant_of` that named
    // it follow; with more, the first that isn't a variant (else the first) keeps it and the others are `main2`, ….
    if (!icons.some((a) => a.name === "main")) renameMain(icons.find((a) => !isVariant(a)) ?? icons[0]!, icons, down);
    else oneMain(list, icons, down);
  }
  // 3.1 takes at most one background named `main`, variants counted; a card with none is valid, and none is named.
  oneMain(list, list.filter((a) => a.type === "background"), down);

  // asset_info: the first asset of a (type, name) pair claims it; a later one's lang and variant_of are dropped.
  const seen = new PairMap<true>();
  const claims = new Set<Held>();
  for (const a of list) {
    if (seen.get(a.type, a.name) === undefined) {
      seen.set(a.type, a.name, true);
      claims.add(a);
      continue;
    }
    if (a.lang !== undefined) down.drop(`/data/assets/${a.i}/lang`, a.lang, 10, "The asset's lang, which would be applied to the wrong asset,");
    delete a.lang;
    // The `variant_of` is a loss in both modes: kept and given back by the lift, it could name an asset that
    // keepBindings below frees, which it didn't name in the input (phase 19 Task 3 review, I1). A kept `lang` alone
    // makes no asset a variant, so it can't move a binding.
    if (a.variant_of !== undefined) loseVariantOf(a, "belonged to an asset that doesn't claim its type and name in V3", down);
  }
  // The assets are now as V4 reads them back, and each `variant_of` is held to the asset it named.
  keepBindings(list, down);
  const info: Json[] = [];
  for (const a of list) {
    if (!claims.has(a) || (a.lang === undefined && a.variant_of === undefined)) continue;
    const item: JsonObject = { type: a.type, name: a.name };
    if (a.lang !== undefined) item.lang = a.lang;
    if (a.variant_of !== undefined) item.variant_of = a.variant_of;
    info.push(item);
  }
  if (info.length) ext.asset_info = info;
  data.assets = list.map((a) => ({ type: a.type, uri: a.uri, name: a.name, ext: a.ext }));
  down.rekeyAssets(placed);
}

/** V3X step 1 (a card only; references/v3-export.md): the item limits first (packages/CHOICES.md, "Conversion, item
 * limits": two lengths, read before anything else), then the depth, then the frame. Throws WriteError. */
function check(doc: JsonObject): JsonObject {
  const many = exportItems(doc);
  if (many !== null) throw new WriteError("too-large", `The card can't be exported to V3: ${many}.`);
  if (nestedTooDeep(doc)) throw new WriteError("too-deep", `The card can't be exported to V3: nested deeper than ${MAX_JSON_DEPTH} levels.`);
  if (!isObject(doc) || get(doc, "spec") !== "chara_card_v4" || !isObject(get(doc, "data"))) {
    throw new WriteError("not-v4", "The card can't be exported to V3: not a V4 card.");
  }
  return doc.data as JsonObject;
}

function card(input: JsonObject, down: Down): JsonObject {
  check(input);
  const doc = down.finite(input, true);
  const src = doc.data as JsonObject;
  const data: JsonObject = {};
  frame(doc, src, data, down);
  const tags = copied(src, data, down);
  const { ext, derived } = extensionsOf(src, down);
  data.extensions = ext;
  languages(src, ext, down);
  standardKeys(src, ext, down);
  depthPrompt(src, ext, down);

  const written = rating(src, ext, down);
  // 3.1's keys after the card's own, in the order ccedit has always written them.
  for (const k of ["narration", "user_pov", "depth_prompt", "rating", "license", "talkativeness"]) {
    if (!Object.hasOwn(ext, k)) continue;
    const v = ext[k]!;
    delete ext[k];
    ext[k] = v;
  }
  assetList(src, ext, data, down); // after them: asset_info has always been the last key
  data.tags = tagList(tags, written, ext.user_pov, down);

  const book = down.bookOut(get(src, "character_book"), "/data/character_book");
  if (book !== undefined) data.character_book = book;

  noPlaceFields(src, ext, derived, down);
  down.place(data);
  // V3X step 15, decided from the card as written: a 3.1 key, a locale on an entry, or {{lang}} in a macro text.
  const v31 = V31_KEYS.some((k) => Object.hasOwn(ext, k))
    || listed(dictOf(data.character_book).entries).some((e) => isObject(e) && Object.hasOwn(dictOf(e.extensions), "localizations"))
    || hasLangMacro(data);
  return { spec: "chara_card_v3", spec_version: v31 ? "3.1" : "3.0", data: inOrder(data, src) };
}

/** V3X step 14: the fields V3 has no place for, left out and reported whole at their own pointer. With `extras` off
 * that includes `scripts` and `variables`; with extras on (ccedit's default) those two are written in the applications'
 * own forms instead (Appendix F: SillyTavern's regex_scripts, RisuAI's defaultVariables): what is written is no spec loss, what cannot be written still is. */
function noPlaceFields(src: JsonObject, ext: JsonObject, derived: string[], down: Down): void {
  for (const k of CARD_V4_ONLY) {
    const v = get(src, k);
    if (present(v)) down.drop(pointer("data", k), v, 14, k);
  }
  const scripts = get(src, "scripts");
  const variables = get(src, "variables");
  if (!down.extras) {
    if (present(scripts)) down.drop("/data/scripts", scripts, 14, "scripts");
    if (present(variables)) down.drop("/data/variables", variables, 14, "variables");
    return;
  }
  writeScripts(present(scripts) ? clone(scripts) : undefined, ext, down);
  writeVariables(present(variables) ? clone(variables) : undefined, ext, derived, down);
}

/** Extras on: the card's scripts as SillyTavern regex scripts (Appendix F.3). */
function writeScripts(scripts: Json | undefined, ext: JsonObject, down: Down): void {
  if (Array.isArray(scripts) && scripts.length) {
    const forms: Json[] = [];
    const left: number[] = [];
    scripts.forEach((script, i) => {
      const form = Array.isArray(ext.regex_scripts) || ext.regex_scripts === undefined ? stForm(script) : undefined;
      if (form) forms.push(form);
      else {
        left.push(i);
        down.noPlace(pointer("data", "scripts", i), script, `Script ${i + 1}, which SillyTavern's form can't carry exactly,`);
      }
    });
    // Only what is written leaves the spec-loss report: each script left out at its index, or the whole list.
    if (!forms.length) down.rec.specLoss("/data/scripts", "dropped", rule(14));
    else for (const i of left) down.rec.specLoss(pointer("data", "scripts", i), "dropped", rule(14));
    if (forms.length) {
      ext.regex_scripts = [...forms, ...listed(ext.regex_scripts)]; // before the card's own, so a re-upgrade lists these first
      down.rec.add({ step: "down.scripts", kind: "info", path: "/data/scripts", before: undefined, after: undefined, specRef: "App. F.3",
        message: `${forms.length} script${forms.length === 1 ? " was" : "s were"} written in SillyTavern's form (extensions.regex_scripts).` });
    }
  } else if (scripts !== undefined) {
    down.rec.specLoss("/data/scripts", "dropped", rule(14));
    down.noPlace("/data/scripts", scripts, Array.isArray(scripts) ? "An empty scripts list" : "scripts");
  }
}

/** Extras on: the card's variables as RisuAI's defaultVariables (Appendix F.2). */
function writeVariables(vars: Json | undefined, ext: JsonObject, derived: string[], down: Down): void {
  if (isObject(vars) && !Object.keys(vars).length) {
    down.rec.specLoss("/data/variables", "dropped", rule(14));
    down.noPlace("/data/variables", vars, "An empty variables object");
    // No variables left: an earlier defaultVariables (kept by the lift) must not bring them back.
    if (typeof dictOf(ext.risuai).defaultVariables === "string") setDefaultVariables(down, ext, dictOf(ext.risuai).defaultVariables, "", {});
  } else if (vars !== undefined) {
    const risu = ext.risuai;
    const had = dictOf(risu).defaultVariables;
    // An existing defaultVariables string (kept by the lift, or the file's own) is rewritten from the current variables;
    // any other kind of value is taken.
    const room = (risu === undefined || isObject(risu)) && (had === undefined || typeof had === "string");
    const lines: string[] = [];
    if (isObject(vars) && room) {
      const left: string[] = [];
      for (const [name, value] of Object.entries(vars)) {
        if (risuVariableFits(name, value)) lines.push(`${name}=${value}`);
        else {
          left.push(name);
          down.noPlace(pointer("data", "variables", name), value, `The variable ${JSON.stringify(name)}, which RisuAI's form can't carry,`);
        }
      }
      // Only what is written leaves the spec-loss report: each variable left out by name, or the whole object.
      if (!lines.length) down.rec.specLoss("/data/variables", "dropped", rule(14));
      else for (const name of left) down.rec.specLoss(pointer("data", "variables", name), "dropped", rule(14));
      setDefaultVariables(down, ext, had, lines.join("\n"), vars);
    } else {
      const why = !isObject(vars) ? "variables is not an object"
        : risu !== undefined && !isObject(risu) ? "extensions.risuai is not an object"
        : "extensions.risuai.defaultVariables is taken";
      down.rec.specLoss("/data/variables", "dropped", rule(14));
      down.noPlace("/data/variables", vars, `variables (${why})`);
    }
  } else if (derived.includes("variables") && typeof dictOf(ext.risuai).defaultVariables === "string") {
    // The lift built the variables from defaultVariables and they were deleted since: it must not bring them back.
    const { defaultVariables: had, ...rest } = dictOf(ext.risuai);
    if (Object.keys(rest).length) ext.risuai = rest;
    else delete ext.risuai;
    down.rec.add({ step: "down.variables", kind: "info", path: "/data/variables", before: had!, after: undefined, specRef: "App. F.2",
      message: "variables removed in V4; RisuAI's defaultVariables not written" });
  }
}

/**
 * Write RisuAI's defaultVariables from the card's current variables (`text`, "" for none; an existing string is
 * replaced, so a deleted or edited variable doesn't come back). Lines the old string had for other keys are dropped
 * and named in the info Change, which holds both strings.
 */
function setDefaultVariables(down: Down, ext: JsonObject, had: Json | undefined, text: string, vars: JsonObject): void {
  const risu = dictOf(ext.risuai);
  if (text) ext.risuai = { ...risu, defaultVariables: text };
  else if (typeof had === "string") {
    const { defaultVariables: _gone, ...rest } = risu;
    if (Object.keys(rest).length) ext.risuai = rest;
    else delete ext.risuai;
  }
  const lines = text ? text.split("\n").length : 0;
  const dropped = typeof had === "string" ? Object.keys(parseDefaultVariables(had)).filter((k) => !Object.hasOwn(vars, k)) : [];
  if (typeof had === "string" && had === text) return;
  if (!text && typeof had !== "string") return;
  down.rec.add({ step: "down.variables", kind: "info", path: "/data/variables", before: typeof had === "string" ? had : undefined, after: text || undefined, specRef: "App. F.2",
    message: `${lines} variable${lines === 1 ? " was" : "s were"} written as RisuAI's defaultVariables${typeof had === "string" ? `, replacing what it held${dropped.length ? ` (lines for ${dropped.join(", ")} are gone: the card's variables don't have them)` : ""}` : ""}.` });
}

function lorebook(input: JsonObject, down: Down): JsonObject {
  // The reference's entry limit first, as a card's Step 1 holds its book's (packages/CHOICES.md, "Conversion, item
  // limits"): one length, read before anything is built for an entry.
  const entries = isObject(input.data) ? input.data.entries : undefined;
  if (Array.isArray(entries) && entries.length > MAX_LOREBOOK_ENTRIES) throw new WriteError("too-large", `The lorebook can't be exported to V3: ${TOO_MANY_ENTRIES}.`);
  const doc = down.finite(input, false);
  const data = clone(dictOf(doc.data));
  down.priorKept((data.extensions = dictOf(data.extensions)));
  down.plainBook(data, "/data");
  down.place(data);
  return { spec: "lorebook_v3", data };
}

/**
 * A V4 card or lorebook as V3 with 3.1's keys (CHANGES_V4 §12; card_v4.py v4_as_v3 at line 360, extended as phase 3
 * §2 says). What V3 has no place for is kept under extensions.ccedit.v4, keyed by its V4 pointer (info), or left out
 * (loss) with `v4Only: "drop"`. Fingerprints are always left out (info). extensions.ccedit (provenance, kept
 * originals) rides along unchanged. The document passed in is not changed.
 *
 * A card follows the reference export (references/v3-export.md), step by step, with its loss report as `specLosses`;
 * all 15 steps (phase 12 Tasks 1 to 3; a standalone lorebook is not a card and keeps its own path, refused past 50,000 entries or the budget, its changes counted). A card that Step 1 refuses (more
 * than 50,000 lorebook entries or assets, nested deeper than 1000 levels, or not a V4 card) throws WriteError
 * ("too-large", "too-deep", "not-v4") with the reference's reason in its message, as the reference's writers throw
 * CardError; nothing is recorded. So does a loss report past the budget (packages/CHOICES.md, "Loss reports"; "too-large"). `extras` (default on) keeps ccedit's
 * Appendix F forms of scripts and variables.
 */
export function v4AsV3(doc: JsonObject, kind: "card" | "lorebook", options: DownOptions | null = {}): DownResult {
  options ??= {};
  const down = new Down(options.v4Only ?? "keep", options.extras ?? true, kind);
  let out: JsonObject;
  try {
    out = kind === "lorebook" ? lorebook(doc, down) : card(doc, down);
  } catch (e) {
    // The record past its budget refuses the card with the reference's text, as the export's other refusals; past the
    // change counter (the standalone lorebook), with ccedit's own.
    if (isInstance(e, ReadError) && (e.message === TOO_MANY_LOSSES || e.message === TOO_MANY_CHANGES)) {
      throw new WriteError("too-large", `The ${kind === "lorebook" ? "lorebook" : "card"} can't be exported to V3: ${e.message}.`);
    }
    throw e;
  }
  return { doc: out, changes: down.rec.changes, specLosses: kind === "card" ? down.rec.sortedSpecLosses() : [] };
}
