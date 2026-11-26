import { clone, dictOf, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer, setOrRemove, type PatchOp } from "../patch.ts";
import { keepOriginal, markDerived, type Recorder } from "../recorder.ts";
import { decoratorName, decoratorValue, escapeItem, gatherV3, joinContent, joinList, leadingRun, splitList, splitV4 } from "../decorators.ts";
import { hasLineEnd, readSecondary } from "./entry.ts";
import { atDepthLines, derivesDecorators, PLACEMENT, wholeNumber } from "./st-settings.ts";

export { PLACEMENT, ROLES, ST_SETTINGS, wholeNumber, type StSetting } from "./st-settings.ts";

/** Appendix F.1: what of SillyTavern's own settings of each entry §13.4 leaves to a converter that follows the
 * appendix (step 6 already converted the at-depth, probability and word-matching settings, step 5 the second keys,
 * step 7 the translations' second keys): `extensions.position` 0 and 1 (read before the field), the positions with
 * no V4 equivalent (the field's line removed), a field `position` that isn't before_char/after_char (read as
 * SillyTavern reads it), `exclude_recursion`, `prevent_recursion` and `delay`, the entry's own translations'
 * `additional_keys` under selectiveLogic 1, 2 or 3, and the settings of steps 5 and 6 written as numeric text
 * (`selectiveLogic: "2"`, `position: "4"`, `depth: "3"`, `role: "1"`, `probability: "50"`), which §13.4 reads as
 * absent and SillyTavern reads as numbers. `rows` are the source entries (objects only, in the order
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
    // The ccedit record as §13 left it, captured before anything below keeps an original or marks a derivation; a
    // rejected judgement puts it back.
    const cceditBefore = isObject(entry.extensions) && Object.hasOwn(entry.extensions, "ccedit") ? clone(entry.extensions.ccedit!) : undefined;
    const { run, body } = leadingRun(plain);
    const next = [...run];
    const notes: string[] = [];
    const info: string[] = [];
    let moved = false;
    const has = (...names: string[]) => next.some((l) => names.includes(decoratorName(l) ?? ""));
    const authorRun = gatherV3(typeof raw.content === "string" ? raw.content : "").run;
    const authorPlaces = authorRun.some((l) => PLACEMENT.has(decoratorName(l) ?? ""));

    // A numeric text the §13 path read as absent, as SillyTavern reads it (a number).
    const fromText = (v: Json | undefined): number | undefined => (typeof v === "string" ? wholeNumber(v) : undefined);

    // Second keys under a selectiveLogic written as text: §13.4 step 5 read it as absent and wrote @@additional_keys.
    const logic = wholeNumber(ext.selectiveLogic);
    const textLogic = fromText(ext.selectiveLogic);
    // Keys holding a line end were dropped by step 5 ("Step 5, line ends"), so they are left out here too.
    const secondary = readSecondary(raw.secondary_keys).filter((k) => !hasLineEnd(k));
    if ((textLogic === 1 || textLogic === 2 || textLogic === 3) && raw.selective === true && entry.use_regex !== true && secondary.length) {
      const at = next.indexOf(`@@additional_keys ${joinList(secondary)}`);
      if (at >= 0) {
        next.splice(at, 1);
        const named = (name: string) => next.findIndex((l) => decoratorName(l) === name);
        if (textLogic === 2 && named("exclude_keys") >= 0) {
          const j = named("exclude_keys");
          next[j] = `@@exclude_keys ${joinList([...splitList(decoratorValue(next[j]!) ?? ""), ...secondary])}`;
        } else if (textLogic === 1 && named("exclude_keys_all") >= 0) {
          keepOriginal(entry, "/secondary_keys", raw.secondary_keys!);
        } else {
          next.splice(at, 0, ...(textLogic === 3 ? secondary.map((k) => `@@additional_keys ${escapeItem(k)}`)
            : [`@@${textLogic === 1 ? "exclude_keys_all" : "exclude_keys"} ${joinList(secondary)}`]));
        }
        notes.push(`selectiveLogic ${JSON.stringify(ext.selectiveLogic)} was read as ${textLogic}`);
      }
    }

    // Translations' second keys under selectiveLogic 1, 2 or 3 would join the first @@additional_keys (§13.4 step
    // 7's reason), so they are kept aside: the entry's own `additional_keys`, and, for a logic written as text, the
    // `secondary_keys` §13.4 step 7 renamed.
    if ((logic === 1 || logic === 2 || logic === 3) && isObject(entry.localizations)) {
      const locales: JsonObject = {};
      const fromExt = dictOf(ext.localizations);
      for (const [tag, loc] of Object.entries(entry.localizations)) {
        const own0 = isObject(raw.localizations) ? raw.localizations[tag] : undefined;
        const ext0 = fromExt[tag];
        const source = textLogic !== undefined && isObject(ext0) && "secondary_keys" in ext0 ? pointer("extensions", "localizations", tag, "secondary_keys")
          : isObject(own0) && "additional_keys" in own0 ? pointer("localizations", tag, "additional_keys") : undefined;
        if (isObject(loc) && "additional_keys" in loc && source !== undefined) {
          const { additional_keys: keys, ...rest } = loc;
          keepOriginal(entry, source, keys!);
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
    } else if (!authorPlaces && stPosition === 4) {
      // At depth, with the position, depth or role written as text: §13.4 step 6 read those as absent.
      const authorRole = authorRun.some((l) => decoratorName(l) === "role");
      const lines = (from: JsonObject) => atDepthLines(from).filter((l) => !(authorRole && decoratorName(l) === "role"));
      const want = lines({ ...ext, depth: fromText(ext.depth) ?? ext.depth ?? null, role: fromText(ext.role) ?? ext.role ?? null });
      const had = ext.position === 4 ? lines(ext) : [];
      if (JSON.stringify(want) !== JSON.stringify(had)) {
        // Step 3 wrote the field's line when the position was text; SillyTavern reads extensions.position first.
        if (ext.position !== 4 && fieldLine !== undefined && next.includes(fieldLine)) next.splice(next.indexOf(fieldLine), 1);
        let at = -1;
        for (const line of had) {
          const j = next.indexOf(line);
          if (j < 0) continue;
          if (at < 0) at = j;
          next.splice(j, 1);
        }
        next.splice(at >= 0 ? at : next.length, 0, ...want);
        notes.push(`extensions.position ${JSON.stringify(ext.position)}, depth ${JSON.stringify(ext.depth ?? null)} and role ${JSON.stringify(ext.role ?? null)} were read as ${want.join(", ")}`);
      }
    }

    // The settings §13.4 leaves to this appendix (F.1 table).
    const add = (line: string, note: string, ...names: string[]) => {
      if (has(...names)) return;
      next.push(line);
      notes.push(note);
    };
    const textProbability = fromText(ext.probability);
    if (ext.useProbability === true && textProbability !== undefined && textProbability < 100 && !authorRun.some((l) => decoratorName(l) === "probability")) {
      add(`@@probability ${Math.max(0, textProbability)}`, `probability ${JSON.stringify(ext.probability)} was read as @@probability ${Math.max(0, textProbability)}`, "probability");
    }
    if (ext.exclude_recursion === true) add("@@no_recursive_search", "exclude_recursion became @@no_recursive_search", "no_recursive_search");
    if (ext.prevent_recursion === true) add("@@unrecursive", "prevent_recursion became @@unrecursive", "unrecursive", "recursive");
    const delay = wholeNumber(ext.delay);
    if (delay !== undefined && delay > 0) add(`@@activate_only_after ${delay}`, `delay became @@activate_only_after ${delay}`, "activate_only_after");

    const content = joinContent(next, body);
    // §2 (phase 8): the run is built from these settings (now, or already when the content came from a V3.1
    // export), so v4AsV3 writes them from it. The record is made before any return below; a rejected judgement
    // takes it away again.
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
    else {
      // A kept original (the second keys beside the author's @@exclude_keys_all) or the derived record.
      const cceditNow = isObject(entry.extensions) && Object.hasOwn(entry.extensions, "ccedit") ? entry.extensions.ccedit : undefined;
      if (JSON.stringify(cceditNow) !== JSON.stringify(cceditBefore)) apply.push(setOrRemove(`${path}/extensions/ccedit`, cceditBefore));
    }
    rec.add({
      step: "appendix-f.sillytavern-entry", kind: "judgement", path, before: plain, after: entry.content, specRef: "App. F.1",
      message: `SillyTavern's settings of this entry were read: ${[...notes, ...info].join("; ")}.`,
      alternatives: [{ label: "Use the plain V4 conversion (§13.4)", apply }],
    });
  });
}
