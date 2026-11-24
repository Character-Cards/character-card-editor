import { detect, unpackItems, validate as validateDoc, type Diagnostic } from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseReadOnlyArgs } from "../args.ts";
import { gatherInputs, readBytes, readFailure } from "../inputs.ts";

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
  const gathered = await gatherInputs("validate", opts.positionals, opts.recursive, io);
  if (!gathered) return 1;
  const { files, problems } = gathered;
  for (const p of problems) {
    failed = true;
    results.push({ file: p.path, diagnostics: [], error: p.message });
  }
  for (const file of files) {
    try {
      // No V4 file holds several items (phase 7 §2.4): a Voxta package's characters and books are upgraded first.
      const items = unpackItems(await readBytes(file));
      if (items.length > 1) {
        failed = true;
        results.push({ file, diagnostics: [], error: `not a V4 file (it holds ${items.length} items: characters and books); run ccedit upgrade first` });
        continue;
      }
      const json = items[0]!.chosen.json;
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
