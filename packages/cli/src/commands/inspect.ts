import { basename } from "node:path";
import { liftFile, ReadError, type ChangeKind, type JsonObject, type LiftedFile } from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseReadOnlyArgs } from "../args.ts";
import { expandInputs, readBytes, readFailure, type ExpandProblem } from "../inputs.ts";

const HELP = `ccedit inspect <file|dir>… [--json] [-r]

Shows what each file holds and what an upgrade to V4 would change. Writes nothing.
`;

const KINDS: ChangeKind[] = ["mechanical", "judgement", "loss", "info"];

function nameOf(lifted: LiftedFile): string {
  const data = lifted.doc.data as JsonObject;
  return typeof data.name === "string" ? data.name : "";
}

function summary(file: string, lifted: LiftedFile) {
  const counts = Object.fromEntries(KINDS.map((k) => [k, lifted.report.changes.filter((c) => c.kind === k).length]));
  return {
    file,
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
  const problems: ExpandProblem[] = [];
  const files = await expandInputs(opts.positionals, opts.recursive, problems);
  for (const p of problems) {
    failed = true;
    results.push({ file: p.path, error: p.message });
    lines.push(p.path, `  error: ${p.message}`);
  }
  if (!files.length && !problems.length) {
    io.err("inspect: no card files found\n");
    return 1;
  }
  for (const file of files) {
    try {
      const s = summary(file, liftFile(await readBytes(file), basename(file)));
      results.push(s);
      const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
      lines.push(
        file,
        `  container  ${s.container}; payloads: ${s.payloads.map((p) => `${p.location}${p.chosen ? " (chosen)" : ""}${p.readable ? "" : " (unreadable)"}`).join(", ")}`,
        `  form       ${s.form}${s.specVersion ? ` (spec_version ${s.specVersion.join(".")})` : ""}`,
        `  name       ${s.name}`,
        `  upgrade    ${KINDS.map((k) => plural(s.changes[k] ?? 0, k)).join(", ")}`,
      );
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
