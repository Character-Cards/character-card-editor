import { zipSync, type Zippable } from "fflate";
import { STORED } from "./backup.ts";
import { outputName, writeV4, type Binaries, type JsonObject, type OutputFormat } from "@ccedit/core";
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

/**
 * V4 files for the items: `<base>.v4.<ext>` each (lorebooks always JSON). One requested card gives its file; several
 * give one zip. A card that can't be written (WriteError or anything else) is listed in `failed`; the rest export.
 */
export function exportCards(items: readonly ExportItem[], requested: number, options: { format: OutputFormat; provenance: boolean }): ExportResult {
  const written: { name: string; bytes: Uint8Array }[] = [];
  const failed: ExportResult["failed"] = [];
  const taken = new Set<string>();
  for (const item of items) {
    const format: OutputFormat = item.kind === "lorebook" ? "json" : options.format;
    try {
      const { bytes } = writeV4(item.card, item.binaries, format, options.provenance
        ? { provenance: { sha256: item.original.sha256, fileName: item.original.fileName, form: item.original.form, converter: item.original.converter } }
        : {});
      written.push({ name: uniqueName(outputName(item.original.fileName, item.kind, format), taken), bytes });
    } catch (e) {
      failed.push({ id: item.id, name: item.name, reason: reason(e) });
    }
  }
  if (requested <= 1 || written.length === 0) return { files: written, failed };
  // PNG and CHARX files are compressed already: stored (level 0), JSON deflated.
  const entries: Zippable = Object.fromEntries(written.map((f) => [f.name, f.name.endsWith(".json") ? f.bytes : [f.bytes, STORED]]));
  return { files: [{ name: EXPORT_ZIP, bytes: zipSync(entries) }], failed };
}
