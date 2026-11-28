import type { Json } from "./json.ts";
import type { PatchOp } from "./patch.ts";

export type SourceForm = "v1" | "v2" | "v3" | "v3+3.1" | "v2-labelled+3.1" | "v4" | "lorebook-v2" | "lorebook-v3" | "lorebook-v4" | "st-world-info"
  | "agnai-character" | "agnai-textgen" | "agnai-memory" | "risu-lorebook" | "risu-module" | "voxta-character" | "voxta-book" | "aicc-card";
export type ChangeKind = "mechanical" | "judgement" | "loss" | "info";

/** Another value a judgement can take. `alternatives[0]` is what "reject" applies. */
export interface Candidate {
  label: string;
  apply: PatchOp[];
}

export interface Change {
  id: string;
  step: string;
  kind: ChangeKind;
  /**
   * Usually a JSON Pointer into the V4 document. Exceptions:
   * - step "unknown-keys" (loss): the SOURCE pointer of a top-level key V4 has no place for ("/name", "/create_date");
   * - step "lift.not-finite" (loss): the SOURCE pointer of a number that is not finite, read as absent;
   * - step "container": "" (the file as a whole: ignored payloads, damaged or repeated chunks, bytes after IEND);
   * - step "write.binaries": not a pointer but the binary's key, as `Binaries.assets` holds it ("embeded://…",
   *   "__asset:…"), or "image" for the source picture.
   */
  path: string;
  before: Json | undefined;
  after: Json | undefined;
  specRef: string;
  message: string;
  alternatives?: Candidate[];
}

/** One entry of the spec's loss report (character-card-specs fixtures/README.md): a pointer into the INPUT. */
export interface SpecLoss { pointer: string; kind: "dropped" | "kept" | "changed"; rule: string }

export interface UpgradeReport {
  form: SourceForm;
  specVersion: [number, number] | null;
  changes: Change[];
  /** The spec's loss report: V1–V4 cards and lorebooks only; [] for other applications' formats, whose pointers would
   * not point into the input. */
  specLosses: SpecLoss[];
}

/** What a card object can't hold but PNG/CHARX output needs (spec §4.2). */
export interface Binaries {
  /** The source PNG/APNG with every card and legacy asset chunk removed; image data untouched. */
  image?: Uint8Array;
  /**
   * Asset files by URI: `embeded://path` from CHARX, `__asset:path` from legacy PNG chunks, in the file's order. A map,
   * not an object (phase 19): V8 hashes a property name longer than 16,383 characters by its length alone, so an
   * object of many long names costs their number squared. The readers give a NameMap (name-map.ts), where a name costs
   * its length; a caller may pass any map, and the writers read it once, in order.
   */
  assets: ReadonlyMap<string, Uint8Array>;
}

export type Severity = "error" | "warning" | "info";
export interface Diagnostic {
  rule: string;
  severity: Severity;
  path: string;
  message: string;
  specRef?: string;
}
