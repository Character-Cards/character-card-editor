import { CORE_VERSION, applyPatch, liftFile, liftFileItems, ReadError, takeDiff, type Binaries, type DiffEntry, type JsonObject, type LiftedFile, type LiftedItem, type PatchOp } from "@ccedit/core";
import { summarize } from "./summary.ts";
import { summaryItemOf, type CardId, type CardRecord, type OriginalRecord, type UpgradeSidecar } from "./types.ts";

/** A sidecar only while the import has something to say: any change other than info (main §4.2). */
export function sidecarOf(lifted: LiftedFile): UpgradeSidecar | undefined {
  const { report } = lifted;
  if (!report.changes.some((c) => c.kind !== "info")) return undefined;
  return { report, pending: report.changes.filter((c) => c.kind === "judgement").map((c) => c.id), decisions: {} };
}

/** The OriginalRecord of an imported file (or of one item of it): its exact bytes, the whole file, and what the lift
 * found; `item` only for an item of a multi-item file. */
export function originalOf(lifted: LiftedFile & { item?: LiftedItem["item"] }, bytes: Uint8Array, importedAt: string): OriginalRecord {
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
    ...(lifted.item ? { item: { id: lifted.item.id, label: lifted.item.label } } : {}),
  };
}

/** The card record and binaries of a lift, under `id`; an item of a multi-item file lists its item (summaryItemOf). */
export function recordOf(id: CardId, lifted: LiftedFile & { item?: LiftedItem["item"] }, updatedAt: string): { record: CardRecord; binaries: Binaries } {
  const upgrade = sidecarOf(lifted);
  const base = { id, kind: lifted.kind, card: lifted.doc, ...(upgrade ? { upgrade } : {}) };
  const item = summaryItemOf({ fileName: lifted.source.fileName, ...(lifted.item ? { item: lifted.item } : {}) });
  const summary = summarize(base, { form: lifted.report.form, hasImage: lifted.binaries.image !== undefined, updatedAt, ...(item ? { item } : {}) });
  return { record: { ...base, summary }, binaries: lifted.binaries };
}

/** Lift a stored original again with the running core: for an item of a multi-item file, that item (by its id) out
 * of the whole file. Throws ReadError like an import would, and when the file no longer gives the item. */
export function liftOriginal(original: OriginalRecord): LiftedItem {
  const wanted = original.item;
  if (!wanted) return { ...liftFile(original.bytes, original.fileName), item: null };
  const found = liftFileItems(original.bytes, original.fileName).find((l) => l.item?.id === wanted.id);
  if (!found) throw new ReadError("no-card", `${original.fileName} no longer holds the item ${wanted.label} (${wanted.id}).`);
  return found;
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
