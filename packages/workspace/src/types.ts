import type { Binaries, Decision, ItemRef, Json, JsonObject, PayloadSummary, SourceForm, UpgradeReport } from "@ccedit/core";

export type CardId = string;

/** The imported file, exactly as it arrived. Written once at import; deleted only with its card. */
export interface OriginalRecord {
  fileName: string;
  sha256: string;
  bytes: Uint8Array;
  container: "json" | "png" | "apng" | "charx" | "risum";
  form: SourceForm;
  specVersion: [number, number] | null;
  payloads: PayloadSummary[];
  converter: string;
  importedAt: string;
  /** For an item of a file that holds several (phase 7 §2.4): which one this record is. `bytes` is still the whole
   * file; re-upgrade and reset pick this item out of it again. Absent for a single-item file. */
  item?: ItemRef;
}

/** The item a list row comes from, and the file holding it (phase 7 §2.4: the list shows "from ‹file›"). */
export interface SummaryItem extends ItemRef {
  fileName: string;
}

/** The list row's item for an original: present only when the original is an item of its file. */
export function summaryItemOf(original: Pick<OriginalRecord, "fileName" | "item"> | undefined): SummaryItem | undefined {
  return original?.item ? { id: original.item.id, label: original.item.label, fileName: original.fileName } : undefined;
}

/** A judgement's decision; core's, so a decisions file means the same to the CLI. */
export type { Decision };

/** What the import still has to say: the lift's report, the judgements not yet decided and the decisions made. */
export interface UpgradeSidecar {
  report: UpgradeReport;
  pending: string[];
  decisions: Record<string, Decision>;
}

/** Where a record came from: an imported file (which the workspace keeps as its original), a blank document made
 * in the editor, or a card's lorebook extracted as a lorebook of its own. Only an imported record has an original. */
export type Origin = "imported" | "new" | "extracted";

/** A record's or summary's origin: absent (every record stored before phase 4, and every import) reads as "imported". */
export function originOf(r: { origin?: Origin | undefined }): Origin {
  return r.origin ?? "imported";
}

/** The source form a record made in the editor is listed (and its provenance recorded) with: V4 from the start. */
export function authoredForm(kind: "card" | "lorebook"): "v4" | "lorebook-v4" {
  return kind === "lorebook" ? "lorebook-v4" : "v4";
}

export interface CardSummary {
  id: CardId;
  kind: "card" | "lorebook";
  name: string;
  creator: string;
  form: SourceForm;
  pending: number;
  errors: number;
  updatedAt: string;
  hasImage: boolean;
  /** Bumped each time the card's binaries are replaced (reset, restore "replace"), so thumbnails reload then and
   * only then. Absent (summaries stored before it existed, fresh imports) reads as 0. */
  imageRev?: number;
  /** The record's origin; absent reads as "imported" (originOf). */
  origin?: Origin;
  /** For an item of a multi-item file: the item and the file (summaryItemOf). Absent otherwise. */
  item?: SummaryItem;
}

export interface CardRecord {
  id: CardId;
  kind: "card" | "lorebook";
  card: JsonObject;
  upgrade?: UpgradeSidecar;
  summary: CardSummary;
  /** Binary keys the Assets tab wrote or let go of (added, replaced, removed). One that no asset of the card refers to
   * stays in the workspace (so undo can bring its asset back) but is left out of exports, as a listed loss. */
  assetFiles?: string[];
  /** Absent reads as "imported" (originOf). "new" and "extracted" records have no original. */
  origin?: Origin;
  /** The card a lorebook was extracted from, as it was named then; for display only (nothing follows the link). */
  extractedFrom?: { id: CardId; name: string };
}

export interface StoredCard {
  record: CardRecord;
  /** Present exactly when the record's origin is "imported". */
  original?: OriginalRecord;
  binaries: Binaries;
}

export type SaveState = "saved" | "pending" | "failed";
export type StorageMode = "idb" | "memory";
