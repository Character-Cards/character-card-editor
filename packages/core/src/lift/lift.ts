import { clone, dictOf, isObject, listed, type Json, type JsonObject } from "../json.ts";
import { refuseWrongItems, refuseWrongKeys } from "./wrong-items.ts";
import type { SourceForm, UpgradeReport } from "../model.ts";
import { keepOriginal, Recorder } from "../recorder.ts";
import { ReadError } from "../errors.ts";
import { finiteCopy, keptText, TOO_MANY_NON_FINITE } from "../finite.ts";
import { unsafeEmbeddedUri } from "../asset-path.ts";
import { checkItems } from "../container/safe.ts";
import { detect } from "../detect.ts";
import { convertBook } from "./book.ts";
import { applySillyTavernEntries } from "./appendix-f-entries.ts";
import { applyAppendixFCard } from "./appendix-f-card.ts";
import { appendixDWith, keepTopLevel, readV4, v3AsV4 } from "./card.ts";
import { tidyBrokenMacros, tidyDocMacros } from "../macro-tidy.ts";
import { tidyOwnNamespaces } from "./namespace.ts";
import { restoreKeptV4 } from "./kept-v4.ts";
import { dropRefused } from "./schema-drops.ts";
import { worldInfoAsV3 } from "./world-info.ts";
import { agnaiCharacterAsV3, agnaiMemoryAsV2, agnaiTextgenAsV3 } from "./agnai.ts";
import { risuLorebookAsV2 } from "./risu-lorebook.ts";
import { risuModuleAsV2 } from "./risu-module.ts";
import { aiccFirstStep } from "./aicc.ts";
import { voxtaBookAsV3, voxtaCharacterAsV3 } from "./voxta.ts";

export interface LiftOptions {
  /** The readings beyond the spec: Appendix F's judgements (SillyTavern and RisuAI settings), the point-of-view
   * tags and the macro tidy. Default true; false is the spec's base path. */
  extras?: boolean;
  /** The source file's name: a World Info book with no name of its own is named from it. */
  fileName?: string;
}

export interface LiftResult {
  kind: "card" | "lorebook";
  doc: JsonObject;
  report: UpgradeReport;
}

/** A form that is first read as another form's shape (§2.3): the source as the V2/V3 card or V2 lorebook its own
 * application would export, and the form the steps below then treat it as. */
export type FirstStep = (json: JsonObject, rec: Recorder, options: LiftOptions) => { read: JsonObject; form: SourceForm };

/** The forms the steps below read directly; every other form has a first step. */
type ReadDirectly = "v1" | "v2" | "v3" | "v3+3.1" | "v2-labelled+3.1" | "v4" | "lorebook-v2" | "lorebook-v3" | "lorebook-v4";

const FIRST_STEPS: Record<Exclude<SourceForm, ReadDirectly>, FirstStep> = {
  // World Info and an Agnai character are first read as the reference's app readers read them
  // (character-card-specs references/app-readers.md): the lorebook_v3 file and the V3 card.
  "st-world-info": (json, rec, options) => ({ read: worldInfoAsV3(json, rec, options.fileName), form: "lorebook-v3" }),
  "agnai-character": (json, rec, options) => ({ read: agnaiCharacterAsV3(json, rec, options.extras !== false), form: "v3" }),
  "agnai-textgen": (json, rec) => ({ read: agnaiTextgenAsV3(json, rec), form: "v3" }),
  "agnai-memory": (json, rec) => ({ read: agnaiMemoryAsV2(json, rec), form: "lorebook-v2" }),
  // RisuAI's lorebook files and modules are first read as the V2 lorebook RisuAI's own V3 export writes.
  "risu-lorebook": (json, rec, options) => ({ read: risuLorebookAsV2(json, rec, options.fileName), form: "lorebook-v2" }),
  "risu-module": (json, rec, options) => ({ read: risuModuleAsV2(json, rec, options.fileName), form: "lorebook-v2" }),
  // A Voxta character or memory book is first read as a V3 card or lorebook (phase 7 §5).
  "voxta-character": (json, rec) => ({ read: voxtaCharacterAsV3(json, rec), form: "v3" }),
  "voxta-book": (json, rec) => ({ read: voxtaBookAsV3(json, rec), form: "lorebook-v3" }),
  // An AICC card is first read as the V3 card it describes (phase 13 §3–§4).
  "aicc-card": (json, rec, options) => aiccFirstStep(json, rec, options.extras !== false),
};

/** The card forms toV4 reads as V1, V2 or V3 (the early string-list budget). */
const CARD_FORMS = new Set<SourceForm>(["v1", "v2", "v2-labelled+3.1", "v3", "v3+3.1"]);

const hasFirstStep =(form: SourceForm): form is Exclude<SourceForm, ReadDirectly> => Object.hasOwn(FIRST_STEPS, form);

/** Whether the spec's steps read `form` directly (a V1–V4 card or lorebook): only those have a spec loss report,
 * whose pointers point into the input. */
export const readsDirectly = (form: SourceForm): boolean => !hasFirstStep(form);

function liftLorebook(src: JsonObject, form: SourceForm, rec: Recorder, extras: boolean): JsonObject {
  const wrapped = form !== "lorebook-v2";
  const book = wrapped ? clone(dictOf(src.data)) : clone(src);
  if (form !== "lorebook-v4") {
    rec.add({ step: "label", kind: "mechanical", path: "/spec", before: src.spec ?? null, after: "lorebook_v4", specRef: "§8, §13.4",
      message: "The lorebook is labelled lorebook_v4, spec_version 4.0." });
  }
  const data = convertBook(book, rec, "/data", form === "lorebook-v4", wrapped ? "/data" : "", extras, extras);
  if (form === "lorebook-v3" && src.data !== undefined && src.data !== null && !isObject(src.data)) {
    // packages/CHOICES.md, "Step 3, schema": a data that is no object is of the wrong type, read as absent and reported
    // dropped (§2.3; RESULT.audit7 V3). The value is kept.
    keepOriginal(data, "/data", clone(src.data));
    rec.specLoss("/data", "dropped", "§2.3");
    rec.add({ step: "nulls-and-types", kind: "loss", path: "/data", before: src.data, after: {}, specRef: "§2.3",
      message: "The lorebook's data wasn't an object and was read as empty. The value is kept in extensions.ccedit." }, { paired: true });
  }
  // packages/CHOICES.md, "Top-level keys": on a lorebook_v3 file each other key is dropped and reported, rule §13.4.
  if (wrapped) keepTopLevel(src, data, rec, form === "lorebook-v3" ? "§13.4" : undefined, true);
  return { spec: "lorebook_v4", spec_version: "4.0", data };
}

/** An asset uri the writers refuse is kept as read (permissive reading); an info note names it. */
function noteUnsafeAssetUris(doc: JsonObject, rec: Recorder): void {
  const assets = dictOf(doc.data).assets;
  if (!Array.isArray(assets)) return;
  assets.forEach((a, i) => {
    const uri = isObject(a) ? a.uri : undefined;
    const why = unsafeEmbeddedUri(uri);
    if (why === null) return;
    rec.add({ step: "lift.assets", kind: "info", path: `/data/assets/${i}/uri`, before: uri as string, after: uri as string, specRef: "§4.3",
      message: `The asset uri ${JSON.stringify(uri)} ${why}. It is kept, but writing the card refuses it until it is changed or the asset removed; a V3 export leaves the asset out.` });
  });
}

/** packages/CHOICES.md, "Conversion, numbers": each number that is not finite (NaN, an infinity; JSON `1e400`) is
 * read as absent, as `null` is, and reported dropped at its own pointer by §2.3; an array keeps its places. More
 * than 1,000, or pointers to them past 1,000,000 characters, refuse the input (ReadError). The pointers point
 * into the input. */
function readFinite(json: unknown, rec: Recorder): { json: unknown; found: [string, number][] } {
  const found: [string, number][] = [];
  const read = finiteCopy(json, (at, n) => found.push([at, n]));
  if (read === undefined) throw new ReadError("bad-json", `The file's JSON holds ${TOO_MANY_NON_FINITE}, so it was not read.`);
  for (const [at, n] of found) {
    rec.specLoss(at, "dropped", "§2.3");
    rec.add({ step: "lift.not-finite", kind: "loss", path: at, before: keptText(n), after: null, specRef: "§2.3",
      message: `A number that is not finite (${keptText(n)}) has no JSON form and was read as absent; it is kept in extensions.ccedit.original as the text ${JSON.stringify(keptText(n))}.` }, { paired: true });
  }
  return { json: read, found };
}

/** Any card or lorebook JSON as a V4 document, with the changes that made it. */
export function liftJson(input: unknown, options: LiftOptions = {}): LiftResult {
  // packages/CHOICES.md, "Conversion, item limits": before anything is built for an item, and before the numbers that
  // aren't finite are looked for (the depth is measured where JSON text is parsed, after this check too).
  checkItems(input);
  // "Loss reports": the record refuses past the loss budget as it records; with extras on, the repair notes count too.
  const rec = new Recorder({ budget: true, countChanges: options.extras !== false });
  const { json, found } = readFinite(input, rec);
  const detected = detect(json);
  // "Loss reports": a card whose tags, a greeting list or an entry's keys alone holds more wrong items than a report
  // holds is refused before it is copied and before a loss is built, as toV4 refuses it (RESULT.audit7 P4).
  if (CARD_FORMS.has(detected.form)) refuseWrongItems(json as Json, false);
  else if (detected.form === "lorebook-v3") refuseWrongKeys(dictOf(json as Json).data, false);
  // Another application's file is first read as the shape that application exports; the steps below take it from
  // there, as the form `form` (the report keeps the detected form).
  const { read, form } = hasFirstStep(detected.form)
    ? FIRST_STEPS[detected.form](json as JsonObject, rec, options)
    : { read: json as JsonObject, form: detected.form };
  const src = tidyOwnNamespaces(read, detected.kind, form, rec);
  let doc: JsonObject;
  if (detected.kind === "lorebook") doc = liftLorebook(src, form, rec, options.extras !== false);
  else if (form === "v4") doc = readV4(src, detected.specVersion, rec, options.extras !== false);
  else {
    // V1 and V2 cards come out of Appendix D with group_only_greetings, which V4 would have defaulted last.
    const groupLast = form === "v1" || form === "v2" || form === "v2-labelled+3.1";
    doc = v3AsV4(appendixDWith(src, form, rec), rec, form === "v1" ? "" : "/data", options.extras !== false, groupLast);
  }
  const fromV4 = form === "v4" || form === "lorebook-v4";
  // Case fixes first, so Appendix F's alternatives restore case-fixed text; broken ones after it, on the texts no
  // judgement of Appendix F patches (phase 9 §8). Documents that are already V4 are not rewritten.
  if (!fromV4 && options.extras !== false) tidyDocMacros(doc, detected.kind, rec, "lift");
  if (options.extras !== false && !fromV4) {
    const sourceBook = detected.kind === "lorebook"
      ? (form === "lorebook-v2" ? src : dictOf(src.data))
      : dictOf(dictOf(src.data).character_book);
    const rows = listed(sourceBook.entries).filter(isObject);
    const book = detected.kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    if (Array.isArray(book.entries)) {
      applySillyTavernEntries(rows, book.entries as JsonObject[], detected.kind === "lorebook" ? "/data/entries" : "/data/character_book/entries", rec);
    }
  }
  if (options.extras !== false && detected.kind === "card" && form !== "v4") {
    applyAppendixFCard(doc.data as JsonObject, rec);
  }
  if (!fromV4 && options.extras !== false) tidyBrokenMacros(doc, detected.kind, rec);
  // packages/CHOICES.md, "Step 3, schema": what V4 refuses is dropped and kept, after every repair (schema-drops.ts).
  // Before restoreKeptV4: what this editor kept of a V4 card it wrote as V3 goes back as that card had it.
  dropRefused(doc, detected.kind, rec, options.extras !== false, !fromV4, new Set(found.map(([at]) => at)));
  // Last, so kept scripts go back between the ones Appendix F read from SillyTavern's form.
  if (!fromV4) restoreKeptV4(doc, detected.kind, rec);
  // The originals, keyed by their pointer from the source root (recorder.ts, keepOriginal).
  if (isObject(doc.data)) for (const [at, n] of found) keepOriginal(doc.data, at, keptText(n));
  noteUnsafeAssetUris(doc, rec);
  return { kind: detected.kind, doc, report: { form: detected.form, specVersion: detected.specVersion, changes: rec.changes,
    // The steps' pointers point into what the first step made, not into another application's file.
    specLosses: hasFirstStep(detected.form) ? [] : rec.sortedSpecLosses() } };
}
