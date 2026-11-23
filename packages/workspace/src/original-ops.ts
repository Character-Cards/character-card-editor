import { CORE_VERSION, applyPatch, liftFile, takeDiff, type Binaries, type DiffEntry, type JsonObject, type LiftedFile, type PatchOp } from "@ccedit/core";
import { summarize } from "./summary.ts";
import type { CardId, CardRecord, OriginalRecord, UpgradeSidecar } from "./types.ts";

/** A sidecar only while the import has something to say: any change other than info (main §4.2). */
export function sidecarOf(lifted: LiftedFile): UpgradeSidecar | undefined {
  const { report } = lifted;
  if (!report.changes.some((c) => c.kind !== "info")) return undefined;
  return { report, pending: report.changes.filter((c) => c.kind === "judgement").map((c) => c.id), decisions: {} };
}

/** The OriginalRecord of an imported file: its exact bytes and what the lift found. */
export function originalOf(lifted: LiftedFile, bytes: Uint8Array, importedAt: string): OriginalRecord {
  return {
    fileName: lifted.source.fileName,
    sha256: lifted.source.sha256,
    bytes,
    container: lifted.source.container,
    form: lifted.report.form,
    specVersion: lifted.report.specVersion,
    payloads: lifted.source.payloads,
    converter: CORE_VERSION,
    importedAt,
  };
}

/** The card record and binaries of a lift, under `id`. */
export function recordOf(id: CardId, lifted: LiftedFile, updatedAt: string): { record: CardRecord; binaries: Binaries } {
  const upgrade = sidecarOf(lifted);
  const base = { id, kind: lifted.kind, card: lifted.doc, ...(upgrade ? { upgrade } : {}) };
  const summary = summarize(base, { form: lifted.report.form, hasImage: lifted.binaries.image !== undefined, updatedAt });
  return { record: { ...base, summary }, binaries: lifted.binaries };
}

/** Lift a stored original again with the running core. Throws ReadError like an import would. */
export function liftOriginal(original: OriginalRecord): LiftedFile {
  return liftFile(original.bytes, original.fileName);
}

/** Ops that take each re-upgrade entry, computed in turn against the document as the earlier ones leave it. */
export function takeOps(card: JsonObject, entries: readonly DiffEntry[]): PatchOp[] {
  const ops: PatchOp[] = [];
  let doc = card;
  for (const entry of entries) {
    const step = takeDiff(doc, entry);
    doc = applyPatch(doc, step);
    ops.push(...step);
  }
  return ops;
}
