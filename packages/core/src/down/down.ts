import { clone, dictOf, isObject, listed, type Json, type JsonObject } from "../json.ts";
import type { Change, SpecLoss } from "../model.ts";
import { pointer } from "../patch.ts";
import { Recorder, ownNamespace } from "../recorder.ts";
import { WriteError } from "../errors.ts";
import { MAX_JSON_DEPTH, nestedTooDeep } from "../container/safe.ts";
import { parseDefaultVariables } from "../lift/appendix-f-card.ts";
import { povTags } from "../lift/pov.ts";
import { splitV4 } from "../decorators.ts";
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
   * `V3X step N`, sorted and de-duplicated. Steps 1 to 7 report today (phase 12 Task 1). */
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

/** Whether a text outside extensions (and outside scripts and variables, the applications' own forms) holds {{lang}}. */
function hasLangMacro(value: Json, key = ""): boolean {
  if (key === "extensions" || key === "scripts" || key === "variables") return false;
  if (typeof value === "string") return /\{\{lang\}\}/i.test(value);
  if (Array.isArray(value)) return value.some((v) => hasLangMacro(v));
  if (isObject(value)) return Object.entries(value).some(([k, v]) => hasLangMacro(v, k));
  return false;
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
  readonly rec = new Recorder();
  readonly kept: JsonObject = {};
  readonly mode: "keep" | "drop";
  readonly extras: boolean;
  constructor(mode: "keep" | "drop", extras: boolean) {
    this.mode = mode;
    this.extras = extras;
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

  fingerprint(at: string, value: Json): void {
    this.rec.add({ step: "down.fingerprints", kind: "info", path: at, before: value, after: undefined, specRef: SPEC_REF,
      message: "Fingerprints of the base text have no place in V3 and were left out." });
  }

  /** The book's own localizations and each entry's translations (card_v4.py:388-392); `at` points at the book. */
  book(book: JsonObject, at: string): void {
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
    if (!Object.keys(this.kept).length) return;
    ownNamespace(holder).v4 = this.kept;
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

/** V3X step 3: the fields V3 has with the same name, type and meaning, with V4's defaults. Returns the tags. */
function copied(src: JsonObject, data: JsonObject, down: Down): string[] {
  for (const k of COPIED_TEXT) data[k] = down.str(get(src, k), `/data/${k}`, 3) ?? "";
  const tags = down.strList(get(src, "tags"), "/data/tags", 3) ?? [];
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
    const clamped = (talk < 0 ? 0 : talk > 1 ? 1 : talk) + 0; // + 0: -0 is written 0
    if (clamped !== talk) {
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
  const depth = found === undefined ? 4 : found < 0 ? 0 : Math.floor(found) + 0; // + 0: -0 is written 0
  if (found !== undefined && depth !== found) {
    down.rec.add({ step: "down.depth_prompt", kind: "info", path: "/data/depth_prompt/depth", before: found, after: depth, specRef: "§5.2",
      message: `depth_prompt.depth ${found} is written ${depth}, as V4 reads it.` });
  }
  const r = get(dp, "role");
  const role = r === "system" || r === "user" || r === "assistant" ? r : "system";
  if (role !== r && present(r)) down.drop("/data/depth_prompt/role", r, 7, "/data/depth_prompt/role, which is not system, user or assistant,");
  down.others(dp, ["prompt", "depth", "role"], "/data/depth_prompt", 7);
  ext.depth_prompt = inOrder({ prompt, depth, role }, dp);
}

/** V3X step 1 (a card only; references/v3-export.md): the depth first, then the frame. Throws WriteError. */
function check(doc: JsonObject): JsonObject {
  if (nestedTooDeep(doc)) throw new WriteError("too-deep", `The card can't be exported to V3: nested deeper than ${MAX_JSON_DEPTH} levels.`);
  if (!isObject(doc) || get(doc, "spec") !== "chara_card_v4" || !isObject(get(doc, "data"))) {
    throw new WriteError("not-v4", "The card can't be exported to V3: not a V4 card.");
  }
  return doc.data as JsonObject;
}

function card(doc: JsonObject, down: Down): JsonObject {
  const src = check(doc);
  const data: JsonObject = {};
  frame(doc, src, data, down);
  const tags = copied(src, data, down);
  const { ext, derived } = extensionsOf(src, down);
  data.extensions = ext;
  languages(src, ext, down);
  standardKeys(src, ext, down);
  depthPrompt(src, ext, down);

  // Steps 8 to 15 as ccedit wrote them before phase 12 (Tasks 2 and 3 bring them to the reference): they read these
  // keys from `data`, and the rating as the card has it.
  const lang = hasLangMacro(src);
  for (const k of ["assets", "character_book", "scripts", "variables", ...CARD_V4_ONLY]) if (Object.hasOwn(src, k)) put(data, k, clone(src[k]!));
  if (present(get(src, "rating"))) ext.rating = clone(src.rating!);
  // 3.1's keys after the card's own, in the order ccedit has always written them.
  for (const k of ["narration", "user_pov", "depth_prompt", "rating", "license", "talkativeness"]) {
    if (!Object.hasOwn(ext, k)) continue;
    const v = ext[k]!;
    delete ext[k];
    ext[k] = v;
  }

  // The older forms 3.1 keeps beside its keys: the nsfw tag for an adult rating, the point-of-view tags.
  {
    const low = new Set(tags.map((t) => t.trim().toLowerCase()));
    const added = [...(ext.rating === "adult" ? ["nsfw"] : []), ...povTags(ext.user_pov)].filter((t) => !low.has(t));
    data.tags = added.length ? [...tags, ...added] : tags;
    if (added.length) {
      down.rec.add({ step: "down.tags", kind: "info", path: "/data/tags", before: tags, after: data.tags, specRef: SPEC_REF,
        message: `Tags were added so a 3.1 reader sees the rating and who the card is written for: ${added.join(", ")}.` });
    }
  }

  const info: Json[] = [];
  listed(data.assets).forEach((asset, i) => {
    if (!isObject(asset)) return;
    const at = pointer("data", "assets", i);
    if (asset.type === "inline") {
      asset.type = "x-risu-asset";
      down.rec.add({ step: "down.assets", kind: "info", path: `${at}/type`, before: "inline", after: "x-risu-asset", specRef: SPEC_REF,
        message: "The asset type inline is written x-risu-asset, its name in V3." });
    }
    for (const k of ASSET_V4_ONLY) {
      if (!Object.hasOwn(asset, k)) continue;
      down.noPlace(`${at}/${k}`, asset[k]!, `An asset's ${k}`);
      delete asset[k];
    }
    const about: JsonObject = { type: asset.type ?? null, name: asset.name ?? null };
    let any = false;
    for (const k of ["lang", "variant_of"]) {
      if (typeof asset[k] !== "string") continue;
      about[k] = asset[k];
      delete asset[k];
      any = true;
    }
    if (any) info.push(about);
  });
  if (info.length) ext.asset_info = info;

  if (isObject(data.character_book)) down.book(data.character_book, "/data/character_book");

  if (Array.isArray(data.scripts) && data.scripts.length) {
    const forms: Json[] = [];
    data.scripts.forEach((script, i) => {
      const form = Array.isArray(ext.regex_scripts) || ext.regex_scripts === undefined ? stForm(script) : undefined;
      if (form) forms.push(form);
      else down.noPlace(pointer("data", "scripts", i), script, `Script ${i + 1}, which SillyTavern's form can't carry exactly,`);
    });
    if (forms.length) {
      ext.regex_scripts = [...forms, ...listed(ext.regex_scripts)]; // before the card's own, so a re-upgrade lists these first
      down.rec.add({ step: "down.scripts", kind: "info", path: "/data/scripts", before: undefined, after: undefined, specRef: "App. F.3",
        message: `${forms.length} script${forms.length === 1 ? " was" : "s were"} written in SillyTavern's form (extensions.regex_scripts).` });
    }
    delete data.scripts;
  } else if (data.scripts !== undefined) {
    down.noPlace("/data/scripts", data.scripts, Array.isArray(data.scripts) ? "An empty scripts list" : "scripts");
    delete data.scripts;
  }

  if (isObject(data.variables) && !Object.keys(data.variables).length) {
    down.noPlace("/data/variables", data.variables, "An empty variables object");
    // No variables left: an earlier defaultVariables (kept by the lift) must not bring them back.
    if (typeof dictOf(ext.risuai).defaultVariables === "string") setDefaultVariables(down, ext, dictOf(ext.risuai).defaultVariables, "", {});
    delete data.variables;
  } else if (data.variables !== undefined) {
    const vars = data.variables;
    const risu = ext.risuai;
    const had = dictOf(risu).defaultVariables;
    // An existing defaultVariables string (kept by the lift, or the file's own) is rewritten from the current variables;
    // any other kind of value is taken.
    const room = (risu === undefined || isObject(risu)) && (had === undefined || typeof had === "string");
    const lines: string[] = [];
    if (isObject(vars) && room) {
      for (const [name, value] of Object.entries(vars)) {
        if (risuVariableFits(name, value)) lines.push(`${name}=${value}`);
        else down.noPlace(pointer("data", "variables", name), value, `The variable ${JSON.stringify(name)}, which RisuAI's form can't carry,`);
      }
      setDefaultVariables(down, ext, had, lines.join("\n"), vars);
    } else {
      const why = !isObject(vars) ? "variables is not an object"
        : risu !== undefined && !isObject(risu) ? "extensions.risuai is not an object"
        : "extensions.risuai.defaultVariables is taken";
      down.noPlace("/data/variables", vars, `variables (${why})`);
    }
    delete data.variables;
  } else if (derived.includes("variables") && typeof dictOf(ext.risuai).defaultVariables === "string") {
    // The lift built the variables from defaultVariables and they were deleted since: it must not bring them back.
    const { defaultVariables: had, ...rest } = dictOf(ext.risuai);
    if (Object.keys(rest).length) ext.risuai = rest;
    else delete ext.risuai;
    down.rec.add({ step: "down.variables", kind: "info", path: "/data/variables", before: had!, after: undefined, specRef: "App. F.2",
      message: "variables removed in V4; RisuAI's defaultVariables not written" });
  }

  for (const k of CARD_V4_ONLY) {
    if (!Object.hasOwn(data, k)) continue;
    down.noPlace(pointer("data", k), data[k]!, k);
    delete data[k];
  }
  down.place(data);
  const v31 = lang || V31_KEYS.some((k) => Object.hasOwn(ext, k))
    || listed(dictOf(data.character_book).entries).some((e) => isObject(e) && Object.hasOwn(dictOf(e.extensions), "localizations"));
  return { spec: "chara_card_v3", spec_version: v31 ? "3.1" : "3.0", data: inOrder(data, src) };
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

function lorebook(doc: JsonObject, down: Down): JsonObject {
  const data = clone(dictOf(doc.data));
  down.priorKept((data.extensions = dictOf(data.extensions)));
  down.book(data, "/data");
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
 * steps 1 to 7 today (phase 12 Task 1), the later steps as before. A card that Step 1 refuses (not a V4 card, or
 * nested deeper than 1000 levels) throws WriteError ("not-v4", "too-deep") with the reference's reason in its
 * message, as the reference's writers throw CardError; nothing is recorded. `extras` (default on) keeps ccedit's
 * Appendix F forms of scripts and variables.
 */
export function v4AsV3(doc: JsonObject, kind: "card" | "lorebook", options: DownOptions = {}): DownResult {
  const down = new Down(options.v4Only ?? "keep", options.extras ?? true);
  const out = kind === "lorebook" ? lorebook(doc, down) : card(doc, down);
  return { doc: out, changes: down.rec.changes, specLosses: kind === "card" ? down.rec.sortedSpecLosses() : [] };
}
