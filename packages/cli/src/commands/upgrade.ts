import { createHash } from "node:crypto";
import { basename, extname, join } from "node:path";
import {
  applyGuesses, CORE_VERSION, liftFile, outputName, validate, writeV4, WriteError,
  type LiftedFile, type OutputFormat,
} from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseUpgradeArgs } from "../args.ts";
import { gatherInputs, readBytes, readFailure, type InputFile } from "../inputs.ts";
import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeOutput, type Planned, type Target } from "../safety.ts";

const HELP = `ccedit upgrade <file|dir>… -o <dir> [options]

Converts cards to Card V4 and writes them as new files named <name>.v4.<ext>. The input files are never
written, replaced, renamed or deleted.

  -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder).
                                   Files found in a directory keep their sub-folders under <dir>; earlier
                                   ccedit outputs found there (named *.v4.* and carrying provenance) are
                                   skipped, not read as inputs
  --target v4                      what to write (v4+v31 and v31 are not available yet)
  --format same|json|png|charx     container to write (default same; lorebooks are always json)
  --guesses fail|accept|reject     cards with judgement changes: skip them (default), keep the readings, or undo them
  --report <file.json|file.md>     write the upgrade report
  --no-provenance                  leave out extensions.ccedit.source
  -r, --recursive                  read directories recursively
  --force                          replace earlier outputs (never inputs)
`;

/** Pass 1 keeps only what planning needs; the document and binaries are dropped and re-made in the write pass. */
interface Item extends ReportItem {
  under?: string;
  sha256?: string;
  format?: OutputFormat;
  kind?: "card" | "lorebook";
}

function chooseFormat(wanted: string, lifted: LiftedFile): OutputFormat {
  if (lifted.kind === "lorebook") return "json";
  if (wanted !== "same") return wanted as OutputFormat;
  return lifted.source.container === "json" ? "json" : lifted.source.container === "charx" ? "charx" : "png";
}

/** The names upgrade gives its outputs: `<base>.v4.<ext>` for every format it writes (lorebooks are .v4.json). */
const OUTPUT_NAME = /\.v4\.(json|png|charx)$/;

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export async function upgrade(args: readonly string[], io: Io): Promise<number> {
  const opts = parseUpgradeArgs(args);
  if (opts.help) {
    io.out(HELP);
    return 0;
  }
  const fail = (m: string) => (io.err(`upgrade: ${m}\n`), 1);
  if (!opts.positionals.length) return fail("give at least one file or directory");
  if (!opts.out) return fail("-o <dir> is required");
  if (opts.target !== "v4") return fail(`--target ${opts.target} is not available yet; this version writes v4`);
  if (opts.decisions !== undefined) return fail("--decisions is not available yet");
  if (!["same", "json", "png", "charx"].includes(opts.format)) return fail(`--format ${opts.format} is not one of same, json, png, charx`);
  if (!["fail", "accept", "reject"].includes(opts.guesses)) return fail(`--guesses ${opts.guesses} is not one of fail, accept, reject`);
  if (opts.report && ![".json", ".md"].includes(extname(opts.report))) return fail("--report must end in .json or .md");

  const gathered = await gatherInputs("upgrade", opts.positionals, opts.recursive, io);
  if (!gathered) return 1;
  const { problems } = gathered;
  // A directory may hold earlier outputs (an in-place re-run): they are not inputs. Skipped only when the name is
  // one upgrade gives outputs AND the content says ccedit wrote it; a renamed earlier output is a normal input.
  // A file named as an operand always is one, and is protected as one.
  const entries: InputFile[] = [];
  const earlierOutputs: string[] = [];
  for (const entry of gathered.entries) {
    const earlier = entry.under !== undefined && OUTPUT_NAME.test(basename(entry.path)) && (await isEarlierOutput(entry.path, "card"));
    if (earlier) {
      earlierOutputs.push(entry.path);
      io.out(`${entry.path}: skipped, an earlier ccedit output\n`);
    } else entries.push(entry);
  }
  // Nothing left to upgrade still goes through planning, so a requested report is checked and written.
  const nothing = !entries.length && !problems.length;
  const files = entries.map((e) => e.path);
  const guard = await guardInputs(files);
  problems.push(...guard.problems);
  const gone = new Set(guard.problems.map((p) => p.path));
  let failed = problems.length > 0;
  for (const p of problems) io.err(`${p.path}: error: ${p.message}\n`);

  // 1. Lift every input (reading only) to learn its status, format and output name; nothing is held.
  const items: Item[] = problems.map((p) => ({ input: p.path, status: "failed", error: p.message, changes: [], diagnostics: [] }));
  for (const { path: file, under } of entries) {
    if (gone.has(file)) continue;
    try {
      const lifted = liftFile(await readBytes(file), basename(file));
      const judgements = lifted.report.changes.some((c) => c.kind === "judgement");
      const base = { input: file, form: lifted.report.form, diagnostics: [] };
      if (judgements && opts.guesses === "fail") {
        items.push({ ...base, status: "skipped", changes: lifted.report.changes });
        continue;
      }
      items.push({ ...base, status: "written", changes: [], format: chooseFormat(opts.format, lifted), kind: lifted.kind, sha256: lifted.source.sha256, ...(under === undefined ? {} : { under }) });
    } catch (e) {
      const message = readFailure(e);
      if (message === null) throw e;
      items.push({ input: file, status: "failed", error: message, changes: [], diagnostics: [] });
    }
  }

  // 2. Check every output before writing any (names only). A directory's files keep their folders under -o.
  const ready = items.filter((i) => i.status === "written");
  const targets: Target[] = ready.map((i) => ({ path: join(opts.out!, i.under ?? "", outputName(basename(i.input), i.kind!, i.format!)), kind: "card", from: i.input }));
  if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
  let planned: Planned[];
  try {
    planned = await planOutputs(guard, targets, opts.force);
  } catch (e) {
    if (e instanceof SafetyError) {
      const earlier = e.message.includes("is an input") && guard.inputs.some((i) => /\.v4\.[^.]+$/.test(basename(i.path)));
      return fail(`refusing to run, nothing was written:\n${e.message}${earlier ? "\nSome inputs are earlier .v4 outputs; leave them out of the inputs or use another -o folder." : ""}`);
    }
    const message = readFailure(e);
    if (message === null) throw e;
    return fail(`refusing to run, nothing was written:\n${message}`);
  }

  // 3. Write, one card at a time: re-read, check it is the file pass 1 saw, lift, write, let go.
  for (const [n, item] of ready.entries()) {
    const plan = planned[n]!;
    try {
      const bytes = await readBytes(item.input);
      if (sha256(bytes) !== item.sha256) throw new SafetyError("input changed during the run; not written");
      const lifted = liftFile(bytes, basename(item.input));
      item.changes = lifted.report.changes;
      const doc = applyGuesses(lifted.doc, lifted.report, opts.guesses === "reject" ? "reject" : "accept");
      const provenance = opts.provenance
        ? { provenance: { sha256: lifted.source.sha256, fileName: lifted.source.fileName, form: lifted.report.form, converter: CORE_VERSION } }
        : {};
      const written = writeV4(doc, lifted.binaries, item.format!, provenance);
      await writeOutput(guard, plan, written.bytes);
      item.output = plan.path;
      item.changes = [...item.changes, ...written.changes];
      item.diagnostics = validate(written.doc, lifted.kind);
    } catch (e) {
      const message = e instanceof WriteError || e instanceof SafetyError ? e.message : readFailure(e);
      if (message === null) throw e;
      item.status = "failed";
      item.error = message;
    }
  }

  // 4. Report and summary.
  const plain: ReportItem[] = items.map(({ under: _u, sha256: _s, format: _f, kind: _k, ...rest }) => rest);
  if (opts.report) {
    const text = opts.report.endsWith(".md") ? reportMarkdown(plain, earlierOutputs) : reportJson(plain, earlierOutputs);
    try {
      await writeOutput(guard, planned.at(-1)!, new TextEncoder().encode(text));
    } catch (e) {
      const message = e instanceof SafetyError ? e.message : readFailure(e);
      if (message === null) throw e;
      failed = true;
      io.err(`upgrade: the report was not written: ${message}\n`);
    }
  }
  const lines: string[] = nothing ? ["upgrade: nothing to upgrade (every card found is an earlier ccedit output)"] : [];
  for (const item of items) {
    const judgements = item.changes.filter((c) => c.kind === "judgement");
    if (item.status === "written") {
      lines.push(`${item.input} → ${item.output} (${item.changes.length} changes${judgements.length ? `, ${judgements.length} judgements ${opts.guesses === "reject" ? "undone" : "kept"}` : ""})`);
      for (const d of item.diagnostics) lines.push(`  ${d.severity} ${d.path} ${d.message} [${d.rule}]`);
    } else if (item.status === "skipped") {
      lines.push(`${item.input}: skipped, ${judgements.length} judgement${judgements.length === 1 ? "" : "s"} need review (use --guesses accept or reject):`);
      for (const j of judgements) lines.push(`  ${j.path}: ${j.message}`);
    } else lines.push(`${item.input}: failed: ${item.error}`);
  }
  io.out(`${lines.join("\n")}\n`);
  failed ||= items.some((i) => i.status === "failed" || i.diagnostics.some((d) => d.severity === "error"));
  return failed ? 1 : items.some((i) => i.status === "skipped") ? 2 : 0;
}
