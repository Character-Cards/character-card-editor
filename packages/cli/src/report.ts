import { CORE_VERSION, type Change, type Diagnostic, type SourceForm } from "@ccedit/core";

export interface ReportItem {
  input: string;
  status: "written" | "skipped" | "failed";
  output?: string;
  error?: string;
  form?: SourceForm;
  changes: Change[];
  diagnostics: Diagnostic[];
}

/** `earlierOutputs`: files found in a directory that were skipped as earlier ccedit outputs (listed only when any). */
export function reportJson(items: readonly ReportItem[], earlierOutputs: readonly string[] = []): string {
  const skipped = earlierOutputs.length ? { skippedEarlierOutputs: earlierOutputs } : {};
  return `${JSON.stringify({ tool: "ccedit", version: CORE_VERSION, items, ...skipped }, null, 2)}\n`;
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function reportMarkdown(items: readonly ReportItem[], earlierOutputs: readonly string[] = []): string {
  const parts = [`# ccedit upgrade report\n\nccedit ${CORE_VERSION}\n`];
  if (!items.length) parts.push("Nothing was upgraded.\n");
  if (earlierOutputs.length) {
    parts.push("## Skipped: earlier ccedit outputs\n", ...earlierOutputs.map((p) => `- ${p}`), "");
  }
  for (const item of items) {
    parts.push(`## ${item.input}\n`);
    parts.push(`- status: ${item.status}${item.output ? ` → ${item.output}` : ""}${item.error ? ` (${item.error})` : ""}`);
    if (item.form) parts.push(`- source form: ${item.form}`);
    parts.push("");
    if (item.changes.length) {
      parts.push("| kind | step | path | message |", "|---|---|---|---|");
      for (const c of item.changes) parts.push(`| ${c.kind} | ${c.step} | ${cell(c.path)} | ${cell(c.message)} |`);
      parts.push("");
    }
    for (const d of item.diagnostics) parts.push(`- ${d.severity} ${d.path}: ${d.message} [${d.rule}]`);
    if (item.diagnostics.length) parts.push("");
  }
  return `${parts.join("\n")}\n`;
}
