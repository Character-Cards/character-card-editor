import { basename } from "node:path";
import { liftFileItems, ReadError, type ChangeKind, type JsonObject, type LiftedFile, type LiftedItem } from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseReadOnlyArgs } from "../args.ts";
import { gatherInputs, readBytes, readFailure } from "../inputs.ts";

const HELP = `ccedit inspect <file|dir>… [--json] [-r]

Shows what each file holds and what an upgrade to V4 would change. Writes nothing. A file holding several items
(a Voxta package's characters and books) lists each item.
`;

const KINDS: ChangeKind[] = ["mechanical", "judgement", "loss", "info"];

function nameOf(lifted: LiftedFile): string {
  const data = lifted.doc.data as JsonObject;
  return typeof data.name === "string" ? data.name : "";
}

function summary(file: string, lifted: LiftedItem) {
  const counts = Object.fromEntries(KINDS.map((k) => [k, lifted.report.changes.filter((c) => c.kind === k).length]));
  return {
    file,
    ...(lifted.item ? { item: { id: lifted.item.id, label: lifted.item.label } } : {}),
    kind: lifted.kind,
    container: lifted.source.container,
    payloads: lifted.source.payloads,
    form: lifted.report.form,
    specVersion: lifted.report.specVersion,
    name: nameOf(lifted),
    changes: counts,
  };
}

export async function inspect(args: readonly string[], io: Io): Promise<number> {
  const opts = parseReadOnlyArgs(args);
  if (opts.help) {
    io.out(HELP);
    return 0;
  }
  if (!opts.positionals.length) {
    io.err(`inspect: give at least one file\n${HELP}`);
    return 1;
  }
  const results: unknown[] = [];
  const lines: string[] = [];
  let failed = false;
  const gathered = await gatherInputs("inspect", opts.positionals, opts.recursive, io);
  if (!gathered) return 1;
  const { files, problems } = gathered;
  for (const p of problems) {
    failed = true;
    results.push({ file: p.path, error: p.message });
    lines.push(p.path, `  error: ${p.message}`);
  }
  const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w === "loss" ? "losses" : `${w}s`}`;
  for (const file of files) {
    try {
      const items = liftFileItems(await readBytes(file), basename(file));
      const several = items.some((i) => i.item !== null);
      lines.push(file);
      if (several) lines.push(`  items      ${items.length}`);
      for (const [n, lifted] of items.entries()) {
        const s = summary(file, lifted);
        results.push(s);
        // An item's lines sit under its own heading, two spaces further in.
        const pad = several ? "    " : "  ";
        if (lifted.item) lines.push(`  ${`item ${n + 1}`.padEnd(10)} ${lifted.item.label} (${lifted.item.id})`);
        lines.push(
          `${pad}container  ${s.container}; payloads: ${s.payloads.map((p) => `${p.location}${p.chosen ? " (chosen)" : ""}${p.readable ? "" : " (unreadable)"}`).join(", ")}`,
          `${pad}form       ${s.form}${s.specVersion ? ` (spec_version ${s.specVersion.join(".")})` : ""}`,
          `${pad}name       ${s.name}`,
          `${pad}upgrade    ${KINDS.map((k) => plural(s.changes[k] ?? 0, k)).join(", ")}`,
        );
      }
    } catch (e) {
      const message = readFailure(e);
      if (message === null) throw e;
      failed = true;
      results.push({ file, error: message, ...(e instanceof ReadError ? { code: e.code } : {}) });
      lines.push(file, `  error: ${message}`);
    }
  }
  io.out(opts.json ? `${JSON.stringify(results, null, 2)}\n` : `${lines.join("\n")}\n`);
  return failed ? 1 : 0;
}
