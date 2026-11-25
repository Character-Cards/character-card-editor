import { clone, dictOf, isObject, listed, type Json, type JsonObject } from "../json.ts";
import type { Change, SpecLoss } from "../model.ts";
import { pointer } from "../patch.ts";
import { Recorder, ownNamespace } from "../recorder.ts";
import { V4_STANDARD } from "../lift/card.ts";
import { parseDefaultVariables } from "../lift/appendix-f-card.ts";
import { povTags } from "../lift/pov.ts";
import { splitV4 } from "../decorators.ts";
import { risuVariableFits, stForm, writeStSettings } from "./appendix-f.ts";

export interface DownOptions {
  /** What happens to a value V3.1 has no place for: kept under extensions.ccedit.v4 (info), or dropped (loss). */
  v4Only?: "keep" | "drop";
}

export interface DownResult {
  doc: JsonObject;
  /** Kinds "info" and "loss" only. Paths are V4 pointers. */
  changes: Change[];
  /** The reference export's loss report (references/v3-export.md): pointers into the V4 input. Always [] for now;
   * phase 12 Task 1 fills it. */
  specLosses: SpecLoss[];
}

/** 3.1's keys in extensions: a V4 card's own data under one of these names would be read as the field. */
const STANDARD_EXT = [...V4_STANDARD, "localizations", "asset_info"];
/** The keys whose presence makes a card 3.1 (CHANGES_V4 §12; depth_prompt and talkativeness don't count). */
const V31_KEYS = ["localizations", "asset_info", "narration", "user_pov", "rating", "license"];
const CARD_V4_ONLY = ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice"];
const ASSET_V4_ONLY = ["alt", "rating", "credit", "license", "localizations"];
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

class Down {
  readonly rec = new Recorder();
  readonly kept: JsonObject = {};
  readonly mode: "keep" | "drop";
  constructor(mode: "keep" | "drop") {
    this.mode = mode;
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

  /** Card locales for extensions.localizations.locales, their fingerprints left out. */
  locales(locales: JsonObject): JsonObject {
    const out: JsonObject = {};
    for (const [tag, found] of Object.entries(locales)) {
      if (isObject(found) && isObject(found.meta) && Object.hasOwn(found.meta, "base_hashes")) {
        const { base_hashes: hashes, ...meta } = found.meta;
        this.fingerprint(pointer("data", "localizations", tag, "meta", "base_hashes"), hashes!);
        const { meta: _m, ...rest } = found;
        put(out, tag, Object.keys(meta).length ? { ...rest, meta } : rest);
      } else put(out, tag, found);
    }
    return out;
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

function card(doc: JsonObject, down: Down): JsonObject {
  const data = clone(dictOf(doc.data));
  const ext: JsonObject = (data.extensions = dictOf(data.extensions));
  const lang = hasLangMacro(data);
  down.priorKept(ext);
  const derived = takeDerived(ext);

  // card_v4.py:366-369: on a V4 card these are an application's own data, not the fields of that name.
  for (const k of STANDARD_EXT) {
    if (!Object.hasOwn(ext, k)) continue;
    down.noPlace(pointer("data", "extensions", k), ext[k]!, `The application data extensions.${k}`);
    delete ext[k];
  }
  const home: JsonObject = {};
  if (typeof data.language === "string") {
    home.language = data.language;
    delete data.language;
  }
  if (isObject(data.localizations)) {
    home.locales = down.locales(data.localizations);
    delete data.localizations;
  }
  if (Object.keys(home).length) ext.localizations = home;
  for (const key of V4_STANDARD) {
    if (data[key] === undefined || data[key] === null) continue;
    ext[key] = data[key]!;
    delete data[key];
  }

  // The older forms 3.1 keeps beside its keys: the nsfw tag for an adult rating, the point-of-view tags.
  if (Array.isArray(data.tags)) {
    const tags = data.tags;
    const low = new Set(tags.map((t) => (typeof t === "string" ? t.trim().toLowerCase() : "")));
    const added = [...(ext.rating === "adult" ? ["nsfw"] : []), ...povTags(ext.user_pov)].filter((t) => !low.has(t));
    if (added.length) {
      data.tags = [...tags, ...added];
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
  return { spec: "chara_card_v3", spec_version: v31 ? "3.1" : "3.0", data };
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
 * originals) rides along unchanged. The document passed in is not changed. Never throws.
 */
export function v4AsV3(doc: JsonObject, kind: "card" | "lorebook", options: DownOptions = {}): DownResult {
  const down = new Down(options.v4Only ?? "keep");
  const out = kind === "lorebook" ? lorebook(doc, down) : card(doc, down);
  return { doc: out, changes: down.rec.changes, specLosses: [] };
}
