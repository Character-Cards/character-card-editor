import { clone, dictOf, type JsonObject } from "../json.ts";
import type { SourceForm, UpgradeReport } from "../model.ts";
import { Recorder } from "../recorder.ts";
import { detect } from "../detect.ts";
import { convertBook } from "./book.ts";
import { keepTopLevel, readV4, v1AsV3, v3AsV4 } from "./card.ts";

export interface LiftOptions {
  /** Apply the Appendix F readings (SillyTavern and RisuAI settings) as judgements. Default true. */
  appendixF?: boolean;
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
  if (wrapped) keepTopLevel(src, data, "/data/extensions", rec);
  return { spec: "lorebook_v4", spec_version: "4.0", data };
}

/** Any card or lorebook JSON as a V4 document, with the changes that made it. */
export function liftJson(json: unknown, _options: LiftOptions = {}): LiftResult {
  const detected = detect(json);
  const src = json as JsonObject;
  const rec = new Recorder();
  let doc: JsonObject;
  if (detected.kind === "lorebook") doc = liftLorebook(src, detected.form, rec);
  else if (detected.form === "v4") doc = readV4(src, detected.specVersion, rec);
  else {
    if (detected.form === "v2") {
      rec.add({ step: "v2-to-v3", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "App. D",
        message: "A V2 card: read as V3 (group_only_greetings and use_regex get their defaults)." });
    }
    doc = v3AsV4(detected.form === "v1" ? v1AsV3(src, rec) : src, rec);
  }
  return { kind: detected.kind, doc, report: { form: detected.form, specVersion: detected.specVersion, changes: rec.changes } };
}
