import { CORE_VERSION, type Change, type Diagnostic, type ItemRef, type SourceForm, type SpecLoss } from "@ccedit/core";

/** The commands that write a report. */
export type ReportCommand = "upgrade" | "export" | "unpack" | "pack";
const DONE: Record<ReportCommand, string> = { upgrade: "upgraded", export: "exported", unpack: "unpacked", pack: "packed" };

export interface ReportItem {
  input: string;
  /** For an item of a file that holds several (phase 7 §2.4): which one. Absent for a single-item file. */
  item?: ItemRef;
  status: "written" | "skipped" | "failed";
  output?: string;
  error?: string;
  /** A card folder that can't be packed, or a card that can't be written as a folder: every problem (phase 5 §3);
   * `code` a FolderProblemCode, or the CLI's own "link" / "not-a-file" for what it doesn't read. */
  problems?: { path: string; code: string; message: string }[];
  /** --decisions: keys of decisions that matched no judgement of this card (main §10.1). */
  notApplied?: string[];
  form?: SourceForm;
  changes: Change[];
  /** export: what the V3 card drops, keeps or changes (the reference export's loss report), only when there is any. */
  exportSpecLosses?: SpecLoss[];
  diagnostics: Diagnostic[];
}

/** `earlierOutputs`: files found in a directory that were skipped as earlier ccedit outputs; `notV4`: files found in
 * a directory that export skipped as not V4 (each listed only when any). */
export function reportJson(items: readonly ReportItem[], earlierOutputs: readonly string[] = [], notV4: readonly string[] = []): string {
  const skipped = { ...(earlierOutputs.length ? { skippedEarlierOutputs: earlierOutputs } : {}), ...(notV4.length ? { skippedNotV4: notV4 } : {}) };
  return `${JSON.stringify({ tool: "ccedit", version: CORE_VERSION, items, ...skipped }, null, 2)}\n`;
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** How a report and the summary name an item: its input, and for an item of a multi-item file its label. */
export const itemTitle = (item: Pick<ReportItem, "input" | "item">): string => (item.item ? `${item.input} (${item.item.label})` : item.input);

export function reportMarkdown(items: readonly ReportItem[], earlierOutputs: readonly string[] = [], command: ReportCommand = "upgrade", notV4: readonly string[] = []): string {
  const parts = [`# ccedit ${command} report\n\nccedit ${CORE_VERSION}\n`];
  if (!items.length) parts.push(`Nothing was ${DONE[command]}.\n`);
  if (earlierOutputs.length) {
    parts.push("## Skipped: earlier ccedit outputs\n", ...earlierOutputs.map((p) => `- ${p}`), "");
  }
  if (notV4.length) {
    parts.push("## Skipped: not V4 cards (run ccedit upgrade)\n", ...notV4.map((p) => `- ${p}`), "");
  }
  for (const item of items) {
    parts.push(`## ${itemTitle(item)}\n`);
    parts.push(`- status: ${item.status}${item.output ? ` → ${item.output}` : ""}${item.error ? ` (${item.error})` : ""}`);
    if (item.form) parts.push(`- source form: ${item.form}`);
    for (const p of item.problems ?? []) parts.push(`- problem ${p.path}: ${p.message} [${p.code}]`);
    if (item.notApplied?.length) parts.push(`- decisions not applied: ${item.notApplied.map((k) => `\`${k}\``).join(", ")}`);
    parts.push("");
    if (item.changes.length) {
      parts.push("| kind | step | path | message |", "|---|---|---|---|");
      for (const c of item.changes) parts.push(`| ${c.kind} | ${c.step} | ${cell(c.path)} | ${cell(c.message)} |`);
      parts.push("");
    }
    for (const l of item.exportSpecLosses ?? []) parts.push(`- spec loss ${l.kind} ${l.pointer}: ${l.rule}`);
    if (item.exportSpecLosses?.length) parts.push("");
    for (const d of item.diagnostics) parts.push(`- ${d.severity} ${d.path}: ${d.message} [${d.rule}]`);
    if (item.diagnostics.length) parts.push("");
  }
  return `${parts.join("\n")}\n`;
}
