import { detect, unpack, validate as validateDoc, type Diagnostic } from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseReadOnlyArgs } from "../args.ts";
import { expandInputs, readBytes, readFailure, type ExpandProblem } from "../inputs.ts";

const HELP = `ccedit validate <file|dir>… [--json] [-r]

Checks V4 files against the Card V4 schema and lint rules, as they are in the file. Exit 1 on any error.
`;

export async function validate(args: readonly string[], io: Io): Promise<number> {
  const opts = parseReadOnlyArgs(args);
  if (opts.help) {
    io.out(HELP);
    return 0;
  }
  if (!opts.positionals.length) {
    io.err(`validate: give at least one file\n${HELP}`);
    return 1;
  }
  let failed = false;
  const results: { file: string; form?: string; diagnostics: Diagnostic[]; error?: string }[] = [];
  const problems: ExpandProblem[] = [];
  const files = await expandInputs(opts.positionals, opts.recursive, problems);
  for (const p of problems) {
    failed = true;
    results.push({ file: p.path, diagnostics: [], error: p.message });
  }
  if (!files.length && !problems.length) {
    io.err("validate: no card files found\n");
    return 1;
  }
  for (const file of files) {
    try {
      const json = unpack(await readBytes(file)).chosen.json;
      const d = detect(json);
      if (d.form !== "v4" && d.form !== "lorebook-v4") {
        failed = true;
        results.push({ file, form: d.form, diagnostics: [], error: `not a V4 file (it is ${d.form}); run ccedit upgrade first` });
        continue;
      }
      const diagnostics = validateDoc(json, d.kind);
      if (diagnostics.some((x) => x.severity === "error")) failed = true;
      results.push({ file, form: d.form, diagnostics });
    } catch (e) {
      const message = readFailure(e);
      if (message === null) throw e;
      failed = true;
      results.push({ file, diagnostics: [], error: message });
    }
  }
  if (opts.json) io.out(`${JSON.stringify(results, null, 2)}\n`);
  else {
    const lines = results.flatMap((r) =>
      r.error ? [`${r.file}: ${r.error}`]
      : r.diagnostics.length ? r.diagnostics.map((x) => `${r.file}: ${x.severity} ${x.path} ${x.message} [${x.rule}]`)
      : [`${r.file}: ok`],
    );
    io.out(`${lines.join("\n")}\n`);
  }
  return failed ? 1 : 0;
}
