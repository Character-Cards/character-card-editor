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

export function reportJson(items: readonly ReportItem[]): string {
  return `${JSON.stringify({ tool: "ccedit", version: CORE_VERSION, items }, null, 2)}\n`;
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function reportMarkdown(items: readonly ReportItem[]): string {
  const parts = [`# ccedit upgrade report\n\nccedit ${CORE_VERSION}\n`];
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
