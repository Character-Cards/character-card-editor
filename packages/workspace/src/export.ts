import { zipEntries, type ZipEntry } from "./zip.ts";
import { STORED } from "./backup.ts";
import { authoredProvenance, baseNameFor, isObject, itemFileName, NameSet, outputName, planCard, provenanceOf, writeCard, type Binaries, type Change, type WriteCardOptions, type JsonObject, type OutputFormat, type Provenance, type Target } from "@ccedit/core";
import { authoredForm, type CardId, type OriginalRecord } from "./types.ts";
import type { ExportResult } from "./workspace.ts";

export const EXPORT_ZIP = "ccedit-export.zip";

export interface ExportItem {
  id: CardId;
  /** Shown in the failure list. */
  name: string;
  kind: "card" | "lorebook";
  card: JsonObject;
  binaries: Binaries;
  /** The imported file; undefined for a record made in the editor ("new" or "extracted"), named after its card. */
  original: OriginalRecord | undefined;
  /** For a record without an original: what its provenance records. */
  origin?: "new" | "extracted";
}

/** What an export records as the item's source: the original's, or (made in the editor) its origin and no file name. */
function provenanceOfItem(item: ExportItem): Provenance {
  return item.original ? provenanceOf({ ...item.original, item: item.original.item?.id }) : authoredProvenance(item.origin ?? "new", authoredForm(item.kind));
}

/** The base an item's output name is built from: the original's file name (for an item of a multi-item file, with the
 * item's label: core itemFileName), or the card's name (core baseNameFor, "untitled" when it has none) for a record
 * made in the editor. */
function baseOf(item: ExportItem): string {
  if (item.original) return item.original.item ? itemFileName(item.original.fileName, item.original.item.label) : item.original.fileName;
  const data = isObject(item.card.data) ? item.card.data : {};
  return baseNameFor(typeof data.name === "string" ? data.name : "");
}

/** The names uniqueName has given: a Set or, for names that may be long, a NameSet. */
export interface TakenNames {
  has(name: string): boolean;
  add(name: string): unknown;
}

/** `name`, or `name` with -2, -3, … before its extension, whichever is not yet in `taken` (which it joins). */
export function uniqueName(name: string, taken: TakenNames): string {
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
  /** Tidy {{User}}-style macro spellings in the written files (core WriteOptions.tidyMacros). Default off. */
  tidyMacros?: boolean;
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
    ...(options.provenance ? { provenance: provenanceOfItem(item) } : {}),
    ...(options.tidyMacros ? { tidyMacros: true } : {}),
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
  // An original's file name isn't length-capped (a crafted backup's card.json): a Set hashes a name longer than 16,383
  // characters by its length alone, so the names are kept in a name set (phase 19).
  const taken = new NameSet();
  for (const item of items) {
    const { format, target } = itemOutput(item.kind, options.format, options.target ?? "v4");
    try {
      const { bytes } = writeCard(item.card, item.binaries, format, cardOptions(item, target, options));
      written.push({ name: uniqueName(outputName(baseOf(item), item.kind, format, target), taken), bytes });
    } catch (e) {
      failed.push({ id: item.id, name: item.name, reason: reason(e) });
    }
  }
  if (requested <= 1 || written.length === 0) return { files: written, failed };
  // PNG and CHARX files are compressed already: stored (level 0), JSON deflated.
  // Written from a list (zipEntries): fflate's zipSync truncates the end record's 16-bit counts past 65,535 files.
  const entries = written.map((f): ZipEntry => [f.name, f.bytes, f.name.endsWith(".json") ? undefined : STORED.level]);
  return { files: [{ name: EXPORT_ZIP, bytes: zipEntries(entries) }], failed };
}
