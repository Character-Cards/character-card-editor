import { zipSync, type Zippable } from "fflate";
import { STORED } from "./backup.ts";
import { outputName, planCard, writeCard, type Binaries, type Change, type WriteCardOptions, type JsonObject, type OutputFormat, type Target } from "@ccedit/core";
import type { CardId, OriginalRecord } from "./types.ts";
import type { ExportResult } from "./workspace.ts";

export const EXPORT_ZIP = "ccedit-export.zip";

export interface ExportItem {
  id: CardId;
  /** Shown in the failure list. */
  name: string;
  kind: "card" | "lorebook";
  card: JsonObject;
  binaries: Binaries;
  original: OriginalRecord;
}

/** `name`, or `name` with -2, -3, … before its extension, whichever is not yet in `taken` (which it joins). */
export function uniqueName(name: string, taken: Set<string>): string {
  let out = name;
  if (taken.has(out)) {
    const dot = name.lastIndexOf(".");
    const cut = dot > 0 ? dot : name.length;
    for (let n = 2; taken.has(out); n++) out = `${name.slice(0, cut)}-${n}${name.slice(cut)}`;
  }
  taken.add(out);
  return out;
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface ExportOptions {
  format: OutputFormat;
  provenance: boolean;
  /** Default "v4". */
  target?: Target;
  /** What a V3.1 target does with V4-only data (core v4AsV3); default "keep". */
  v4Only?: "keep" | "drop";
}

/** The format and target an item is written with: a lorebook is JSON only, and has no V4 + V3.1 form (it gets V4). */
export function itemOutput(kind: "card" | "lorebook", format: OutputFormat, target: Target): { format: OutputFormat; target: Target } {
  if (kind === "card") return { format, target };
  return { format: "json", target: target === "v4+v31" ? "v4" : target };
}

/** The core write options for one item: what exportCards and previewChanges both pass, so they can't differ. */
function cardOptions(item: ExportItem, target: Target, options: ExportOptions): WriteCardOptions {
  return {
    target,
    ...(options.v4Only ? { v4Only: options.v4Only } : {}),
    ...(options.provenance
      ? { provenance: { sha256: item.original.sha256, fileName: item.original.fileName, form: item.original.form, converter: item.original.converter } }
      : {}),
  };
}

/** The changes exportCards records for this item (core planCard: the same layout and down-conversion, no bytes).
 * Throws what the write throws. */
export function previewChanges(item: ExportItem, options: ExportOptions): Change[] {
  const { format, target } = itemOutput(item.kind, options.format, options.target ?? "v4");
  return planCard(item.card, item.binaries, format, cardOptions(item, target, options)).changes;
}

/**
 * Files for the items in the chosen target: `<base>.<target>.<ext>` each (lorebooks always JSON). One requested card
 * gives its file; several give one zip. A card that can't be written (WriteError or anything else) is listed in
 * `failed`; the rest export.
 */
export function exportCards(items: readonly ExportItem[], requested: number, options: ExportOptions): ExportResult {
  const written: { name: string; bytes: Uint8Array }[] = [];
  const failed: ExportResult["failed"] = [];
  const taken = new Set<string>();
  for (const item of items) {
    const { format, target } = itemOutput(item.kind, options.format, options.target ?? "v4");
    try {
      const { bytes } = writeCard(item.card, item.binaries, format, cardOptions(item, target, options));
      written.push({ name: uniqueName(outputName(item.original.fileName, item.kind, format, target), taken), bytes });
    } catch (e) {
      failed.push({ id: item.id, name: item.name, reason: reason(e) });
    }
  }
  if (requested <= 1 || written.length === 0) return { files: written, failed };
  // PNG and CHARX files are compressed already: stored (level 0), JSON deflated.
  const entries: Zippable = Object.fromEntries(written.map((f) => [f.name, f.name.endsWith(".json") ? f.bytes : [f.bytes, STORED]]));
  return { files: [{ name: EXPORT_ZIP, bytes: zipSync(entries) }], failed };
}
