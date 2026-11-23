import type { Binaries, Json, JsonObject, PayloadSummary, SourceForm, UpgradeReport } from "@ccedit/core";

export type CardId = string;

/** The imported file, exactly as it arrived. Written once at import; deleted only with its card. */
export interface OriginalRecord {
  fileName: string;
  sha256: string;
  bytes: Uint8Array;
  container: "json" | "png" | "apng" | "charx";
  form: SourceForm;
  specVersion: [number, number] | null;
  payloads: PayloadSummary[];
  converter: string;
  importedAt: string;
}

export type Decision = { kind: "accept" } | { kind: "reject" } | { kind: "edit"; value: Json };

/** What the import still has to say: the lift's report, the judgements not yet decided and the decisions made. */
export interface UpgradeSidecar {
  report: UpgradeReport;
  pending: string[];
  decisions: Record<string, Decision>;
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
}

export interface CardRecord {
  id: CardId;
  kind: "card" | "lorebook";
  card: JsonObject;
  upgrade?: UpgradeSidecar;
  summary: CardSummary;
}

export interface StoredCard {
  record: CardRecord;
  original: OriginalRecord;
  binaries: Binaries;
}

export type SaveState = "saved" | "pending" | "failed";
export type StorageMode = "idb" | "memory";
