import { clone, dictOf, isObject, listed, type JsonObject } from "../json.ts";
import type { SourceForm, UpgradeReport } from "../model.ts";
import { Recorder } from "../recorder.ts";
import { detect } from "../detect.ts";
import { convertBook } from "./book.ts";
import { applySillyTavernEntries } from "./appendix-f-entries.ts";
import { applyAppendixFCard } from "./appendix-f-card.ts";
import { keepTopLevel, readV4, v1AsV3, v3AsV4 } from "./card.ts";
import { tidyOwnNamespaces } from "./namespace.ts";
import { restoreKeptV4 } from "./kept-v4.ts";
import { worldInfoAsV2 } from "./world-info.ts";

export interface LiftOptions {
  /** Apply the Appendix F readings (SillyTavern and RisuAI settings) as judgements. Default true. */
  appendixF?: boolean;
  /** The source file's name: a World Info book with no name of its own is named from it. */
  fileName?: string;
}

export interface LiftResult {
  kind: "card" | "lorebook";
  doc: JsonObject;
  report: UpgradeReport;
}

function liftLorebook(src: JsonObject, form: SourceForm, rec: Recorder): JsonObject {
  const wrapped = form !== "lorebook-v2";
  const book = wrapped ? clone(dictOf(src.data)) : clone(src);
  if (form !== "lorebook-v4") {
    rec.add({ step: "label", kind: "mechanical", path: "/spec", before: src.spec ?? null, after: "lorebook_v4", specRef: "§8, §13.4",
      message: "The lorebook is labelled lorebook_v4, spec_version 4.0." });
  }
  const data = convertBook(book, rec, "/data", form === "lorebook-v4");
  if (wrapped) keepTopLevel(src, data, rec);
  return { spec: "lorebook_v4", spec_version: "4.0", data };
}

/** Any card or lorebook JSON as a V4 document, with the changes that made it. */
export function liftJson(json: unknown, options: LiftOptions = {}): LiftResult {
  const detected = detect(json);
  const rec = new Recorder();
  // World Info is first read as the V2 lorebook SillyTavern would make of it; the steps below take it from there.
  const worldInfo = detected.form === "st-world-info";
  const form: SourceForm = worldInfo ? "lorebook-v2" : detected.form;
  const read = worldInfo ? worldInfoAsV2(json as JsonObject, rec, options.fileName) : (json as JsonObject);
  const src = tidyOwnNamespaces(read, detected.kind, form, rec);
  let doc: JsonObject;
  if (detected.kind === "lorebook") doc = liftLorebook(src, form, rec);
  else if (detected.form === "v4") doc = readV4(src, detected.specVersion, rec);
  else {
    if (detected.form === "v2") {
      rec.add({ step: "v2-to-v3", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "App. D",
        message: "A V2 card: read as V3 (group_only_greetings and use_regex get their defaults)." });
    }
    doc = detected.form === "v1" ? v3AsV4(v1AsV3(src, rec), rec, "") : v3AsV4(src, rec);
  }
  if (options.appendixF !== false && detected.form !== "v4" && detected.form !== "lorebook-v4") {
    const sourceBook = detected.kind === "lorebook"
      ? (form === "lorebook-v2" ? src : dictOf(src.data))
      : dictOf(dictOf(src.data).character_book);
    const rows = listed(sourceBook.entries).filter(isObject);
    const book = detected.kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    if (Array.isArray(book.entries)) {
      applySillyTavernEntries(rows, book.entries as JsonObject[], detected.kind === "lorebook" ? "/data/entries" : "/data/character_book/entries", rec);
    }
  }
  if (options.appendixF !== false && detected.kind === "card" && detected.form !== "v4") {
    applyAppendixFCard(doc.data as JsonObject, rec);
  }
  // Last, so kept scripts go back between the ones Appendix F read from SillyTavern's form.
  if (detected.form !== "v4" && detected.form !== "lorebook-v4") restoreKeptV4(doc, detected.kind, rec);
  return { kind: detected.kind, doc, report: { form: detected.form, specVersion: detected.specVersion, changes: rec.changes } };
}
