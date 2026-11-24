import { clone, dictOf, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer, setOrRemove, type PatchOp } from "../patch.ts";
import { keepOriginal, markDerived, type Recorder } from "../recorder.ts";
import { decoratorName, gatherV3, joinContent, leadingRun, splitV4 } from "../decorators.ts";
import { derivesDecorators, PLACEMENT, wholeNumber } from "./st-settings.ts";

export { PLACEMENT, ROLES, ST_SETTINGS, wholeNumber, type StSetting } from "./st-settings.ts";

/** Appendix F.1: what of SillyTavern's own settings of each entry §13.4 leaves to a converter that follows the
 * appendix (step 6 already converted the at-depth, probability and word-matching settings, step 5 the second keys,
 * step 7 the translations' second keys): `extensions.position` 0 and 1 (read before the field), the positions with
 * no V4 equivalent (the field's line removed), a field `position` that isn't before_char/after_char (read as
 * SillyTavern reads it), `exclude_recursion`, `prevent_recursion` and `delay`, and the entry's own translations'
 * `additional_keys` under selectiveLogic 1, 2 or 3. `rows` are the source entries (objects only, in the order
 * convertBook kept them); `entries` the converted ones, changed in place (they are the conversion's own copies). Each
 * changed entry gets one judgement; rejecting it restores the plain §13 entry. */
export function applySillyTavernEntries(rows: readonly JsonObject[], entries: JsonObject[], entriesPath: string, rec: Recorder): void {
  rows.forEach((raw, i) => {
    const entry = entries[i];
    if (!entry || typeof entry.content !== "string") return;
    const path = `${entriesPath}/${i}`;
    const ext = dictOf(raw.extensions);
    const plain = entry.content;
    const before = { localizations: clone(entry.localizations), extensions: clone(entry.extensions) };
    const { run, body } = leadingRun(plain);
    const next = [...run];
    const notes: string[] = [];
    const info: string[] = [];
    let moved = false;
    const has = (...names: string[]) => next.some((l) => names.includes(decoratorName(l) ?? ""));
    const authorRun = gatherV3(typeof raw.content === "string" ? raw.content : "").run;
    const authorPlaces = authorRun.some((l) => PLACEMENT.has(decoratorName(l) ?? ""));

    // The entry's own translations' second keys: under selectiveLogic 1, 2 or 3 they would join the first
    // @@additional_keys (§13.4 step 7's reason), so they are kept aside.
    const logic = wholeNumber(ext.selectiveLogic);
    if ((logic === 1 || logic === 2 || logic === 3) && isObject(entry.localizations) && isObject(raw.localizations)) {
      const locales: JsonObject = {};
      for (const [tag, loc] of Object.entries(entry.localizations)) {
        const own0 = raw.localizations[tag];
        if (isObject(loc) && "additional_keys" in loc && isObject(own0) && "additional_keys" in own0) {
          const { additional_keys: keys, ...rest } = loc;
          keepOriginal(entry, pointer("localizations", tag, "additional_keys"), keys!);
          own(locales, tag, rest);
          moved = true;
        } else own(locales, tag, loc);
      }
      if (moved) {
        entry.localizations = locales;
        notes.push("its translations' second keys have no V4 place for this logic and were kept aside");
      }
    }

    // Placement: extensions.position other than 4 (§13.4 step 6 converted that one).
    const field = raw.position;
    const fieldLine = field === "before_char" || field === "after_char" ? `@@position ${field}` : undefined;
    const stPosition = wholeNumber(ext.position);
    if (!authorPlaces && stPosition !== undefined && stPosition !== 4) {
      const place = stPosition === 0 ? "before_char" : "after_char";
      const agrees = (stPosition === 0 || stPosition === 1) && fieldLine === `@@position ${place}` && next.includes(fieldLine);
      const at = fieldLine && !agrees ? next.indexOf(fieldLine) : -1;
      if (at >= 0) next.splice(at, 1);
      if (agrees) {
        // §13 already wrote this line from the field: nothing to change.
      } else if (stPosition === 0 || stPosition === 1) {
        next.push(`@@position ${place}`);
        notes.push(`extensions.position ${stPosition} became @@position ${place}`);
      } else {
        info.push(`extensions.position ${stPosition} has no V4 equivalent; the entry goes where the application places lorebook text by default`);
      }
    } else if (!authorPlaces && stPosition === undefined && fieldLine === undefined && (typeof field === "number" || typeof field === "string")) {
      next.push("@@position after_char");
      notes.push(`position ${JSON.stringify(field)} is read as SillyTavern reads it: after the character's definitions`);
    }

    // The settings §13.4 leaves to this appendix (F.1 table).
    const add = (line: string, note: string, ...names: string[]) => {
      if (has(...names)) return;
      next.push(line);
      notes.push(note);
    };
    if (ext.exclude_recursion === true) add("@@no_recursive_search", "exclude_recursion became @@no_recursive_search", "no_recursive_search");
    if (ext.prevent_recursion === true) add("@@unrecursive", "prevent_recursion became @@unrecursive", "unrecursive", "recursive");
    const delay = wholeNumber(ext.delay);
    if (delay !== undefined && delay > 0) add(`@@activate_only_after ${delay}`, `delay became @@activate_only_after ${delay}`, "activate_only_after");

    const content = joinContent(next, body);
    // §2 (phase 8): the run is built from these settings (now, or already when the content came from a V3.1
    // export), so v4AsV3 writes them from it. The record is made before any return below; a rejected judgement
    // takes it away again.
    const cceditBefore = isObject(entry.extensions) && Object.hasOwn(entry.extensions, "ccedit") ? clone(entry.extensions.ccedit!) : undefined;
    // Only when the run carries every setting's lines: a setting the author's own run overrode was not derived.
    const derives = derivesDecorators(ext, splitV4(content).run);
    if (derives) markDerived(entry, "decorators");
    if (content === plain && !moved) {
      // Nothing changed (SillyTavern's settings agree with §13): say only what has no V4 place.
      if (info.length) {
        rec.add({ step: "appendix-f.sillytavern-entry", kind: "info", path, before: undefined, after: undefined, specRef: "App. F.1",
          message: `SillyTavern's settings of this entry: ${info.join("; ")}.` });
      }
      return;
    }
    entry.content = content;
    // The judgement owns only the paths it changed.
    const apply: PatchOp[] = [{ op: "add", path: `${path}/content`, value: plain }];
    if (moved) apply.push(setOrRemove(`${path}/localizations`, before.localizations), setOrRemove(`${path}/extensions`, before.extensions));
    // (a reject leaves `extensions: {}` on an entry that had none: the §13 conversion always creates extensions)
    else if (derives) apply.push(setOrRemove(`${path}/extensions/ccedit`, cceditBefore));
    rec.add({
      step: "appendix-f.sillytavern-entry", kind: "judgement", path, before: plain, after: entry.content, specRef: "App. F.1",
      message: `SillyTavern's settings of this entry were read: ${[...notes, ...info].join("; ")}.`,
      alternatives: [{ label: "Use the plain V4 conversion (§13.4)", apply }],
    });
  });
}
