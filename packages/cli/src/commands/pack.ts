import { basename, extname, join } from "node:path";
import {
  checkTarget, defaultTarget, planCard, FolderError, folderDigest, OUTPUT_TARGETS, outputName, packFolder, PatchError, provenanceOf, validate,
  writeCard, WriteError, type Binaries, type Change, type FolderFiles, type OutputFormat, type Target as CardTarget,
} from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseConvertArgs, type ConvertArgs } from "../args.ts";
import { findFolders, folderBase, readFolder, type FoundFolder } from "../folder.ts";
import { pictureRefusal, readImageOption, withImage } from "../image.ts";
import { readFailure, underDir } from "../inputs.ts";
import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
import { guardInputs, planOutputs, SafetyError, writeOutput, type Planned, type Target } from "../safety.ts";
import { chooseFormat } from "./convert.ts";

const HELP = `ccedit pack <folder>… -o <dir> [options]

Rebuilds cards from card folders (written by ccedit unpack or --format folder) as new files named
<name>.<target>.<ext>, <name> being the folder's name without a trailing ".v4" (kaylee.v4/ → kaylee.v4+v31.png,
the name export gives kaylee.png). The folders are never written, renamed or deleted, and nothing is written inside them.
A folder with problems (a stray or missing file, a bad marker, …) is not packed; every problem is listed.

  -o, --out <dir>                  where to write (required; created if missing; never inside a folder being packed)
  --format same|json|png|charx     container to write (default same: the one the folder records; lorebooks are json)
  --target v4|v4+v31|v31           what to write (default: v4+v31 for PNG and CHARX, v4 for JSON)
  --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                   extensions.ccedit.v4 (default) or dropped (listed as a loss)
  --image <file.png>               the picture of the one card written (a PNG; read only, never written)
  --report <file.json|file.md>     write the report
  --no-provenance                  leave out extensions.ccedit.source (the folder's name and digest)
  -r, --recursive                  pack every card folder (holding ccedit-folder.json) under the folders given
  --force                          replace earlier outputs of the same folder (never inputs)
`;

/** A folder's read and pack: the card, or every problem. Links and dot entries are never read (folder.ts). */
async function packAt(path: string): Promise<{ files: FolderFiles; packed: ReturnType<typeof packFolder> } | { problems: NonNullable<ReportItem["problems"]> }> {
  const { files, problems } = await readFolder(path);
  try {
    const packed = packFolder(files);
    return problems.length ? { problems } : { files, packed };
  } catch (e) {
    if (e instanceof FolderError) return { problems: [...problems, ...e.problems] };
    throw e;
  }
}

/** pack's output base (phase 5 §4 as ruled): the folder's name with one trailing ".v4" left out, so a folder unpack
 * wrote packs to the name a direct export gives. Provenance keeps the whole folder name. */
export const packBase = (folderName: string): string => folderName.replace(/(?<=.)\.v4$/, "");

/** Pass 1 keeps only what planning needs; the folder is read again in the write pass. */
interface Item extends ReportItem {
  under?: string;
  name: string;
  sha256?: string;
  format?: OutputFormat;
  target?: CardTarget;
  kind?: "card" | "lorebook";
}

function checkOptions(opts: ConvertArgs): string | undefined {
  if (!opts.positionals.length) return "give at least one folder";
  if (!opts.out) return "-o <dir> is required";
  if (opts.target !== undefined && !(OUTPUT_TARGETS as readonly string[]).includes(opts.target)) return `--target ${opts.target} is not one of ${OUTPUT_TARGETS.join(", ")}`;
  if (!["keep", "drop"].includes(opts.v4Only)) return `--v4-only ${opts.v4Only} is not one of keep, drop`;
  if (!["same", "json", "png", "charx"].includes(opts.format)) return `--format ${opts.format} is not one of same, json, png, charx`;
  if (opts.report && ![".json", ".md"].includes(extname(opts.report))) return "--report must end in .json or .md";
  return undefined;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export async function pack(args: readonly string[], io: Io): Promise<number> {
  const opts = parseConvertArgs(args, "export"); // pack takes export's options
  if (opts.help) {
    io.out(HELP);
    return 0;
  }
  const fail = (m: string) => (io.err(`pack: ${m}\n`), 1);
  const wrong = checkOptions(opts);
  if (wrong) return fail(wrong);
  let image: Uint8Array | undefined;
  if (opts.image !== undefined) {
    const read = await readImageOption(opts.image);
    if (typeof read === "string") return fail(`--image ${opts.image}: ${read}; nothing was written`);
    image = read;
  }
  const pictured = (binaries: Binaries): { binaries: Binaries; changes: Change[] } => {
    if (image === undefined) return { binaries, changes: [] };
    const set = withImage(binaries, image, basename(opts.image!));
    return { binaries: set.binaries, changes: [set.change] };
  };

  const found = await findFolders(opts.positionals, opts.recursive);
  if (image !== undefined && found.folders.length > 1) return fail("--image sets one card's picture; give one input");

  // 1. Read and pack every folder (reading only) to learn its kind, format, target and digest; nothing is held.
  const items: Item[] = found.problems.map((p) => ({ input: p.path, name: folderBase(p.path), status: "failed", error: p.message, changes: [], diagnostics: [] }));
  /** Every file pass 1 read: guarded as inputs, with the folders themselves. */
  const read: string[] = [];
  const at = new Map<Item, FoundFolder>();
  for (const folder of found.folders) {
    const item: Item = { input: folder.path, name: folderBase(folder.path), status: "failed", changes: [], diagnostics: [], ...(folder.under === undefined ? {} : { under: folder.under }) };
    items.push(item);
    at.set(item, folder);
    try {
      const result = await packAt(folder.path);
      if ("problems" in result) {
        item.error = `the folder has ${plural(result.problems.length, "problem")}`;
        item.problems = result.problems;
        continue;
      }
      const { doc, kind, binaries, meta } = result.packed;
      read.push(...[...result.files.keys()].map((p) => underDir(folder.path, ...p.split("/"))));
      const format = chooseFormat(opts.format, kind, meta.container);
      const target = (opts.target as CardTarget | undefined) ?? defaultTarget(format);
      checkTarget(kind, format, target);
      if (image !== undefined || binaries.image !== undefined) {
        // A picture is never dropped silently: the folder's own picture.png too must have a place in the output.
        const refused = image !== undefined
          ? pictureRefusal(doc, kind, pictured(binaries).binaries, format, target)
          : planCard(doc, binaries, format, { target }).changes.some((c) => c.step === "write.binaries" && c.path === "image")
            ? `the folder's picture.png has no place in ${format} output; use --format png`
            : undefined;
        if (refused) {
          item.error = refused;
          continue;
        }
      }
      Object.assign(item, { status: "written", form: kind === "lorebook" ? "lorebook-v4" : "v4", format, target, kind, sha256: await folderDigest(result.files) });
    } catch (e) {
      const message = e instanceof WriteError ? e.message : readFailure(e);
      if (message === null) throw e;
      item.error = message;
    }
  }

  // 2. Check every output before writing any: never an input, never inside a folder being packed.
  const guard = await guardInputs([...read, ...(opts.image === undefined ? [] : [opts.image])], found.folders.map((f) => f.path));
  const ready = items.filter((i) => i.status === "written");
  const targets: Target[] = ready.map((i) => ({ path: underDir(opts.out!, i.under ?? "", outputName(`${packBase(i.name)}.x`, i.kind!, i.format!, i.target!)), kind: "card", from: i.input, source: i.name }));
  if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
  let planned: Planned[];
  try {
    planned = await planOutputs(guard, targets, opts.force);
  } catch (e) {
    if (e instanceof SafetyError) return fail(`refusing to run, nothing was written:\n${e.message}`);
    const message = readFailure(e);
    if (message === null) throw e;
    return fail(`refusing to run, nothing was written:\n${message}`);
  }

  // 3. Write, one card at a time: read and pack the folder again, check it is the folder pass 1 saw, write, let go.
  for (const [n, item] of ready.entries()) {
    const plan = planned[n]!;
    try {
      const result = await packAt(at.get(item)!.path);
      if ("problems" in result || (await folderDigest(result.files)) !== item.sha256) throw new SafetyError("folder changed during the run; not written");
      const { doc, kind } = result.packed;
      const { binaries, changes } = pictured(result.packed.binaries);
      const provenance = opts.provenance ? { provenance: provenanceOf({ sha256: item.sha256!, fileName: item.name, form: item.form! }) } : {};
      const written = writeCard(doc, binaries, item.format!, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance });
      await writeOutput(guard, plan, written.bytes);
      item.output = plan.path;
      item.changes = [...changes, ...written.changes];
      item.diagnostics = validate(written.doc, kind);
    } catch (e) {
      const message = e instanceof WriteError || e instanceof SafetyError || e instanceof PatchError ? e.message : readFailure(e);
      if (message === null) throw e;
      item.status = "failed";
      item.error = message;
    }
  }

  // 4. Report and summary.
  let failed = false;
  const plain: ReportItem[] = items.map(({ under: _u, name: _n, sha256: _s, format: _f, target: _t, kind: _k, ...rest }) => rest);
  if (opts.report) {
    const text = opts.report.endsWith(".md") ? reportMarkdown(plain, [], "pack") : reportJson(plain);
    try {
      await writeOutput(guard, planned.at(-1)!, new TextEncoder().encode(text));
    } catch (e) {
      const message = e instanceof SafetyError ? e.message : readFailure(e);
      if (message === null) throw e;
      failed = true;
      io.err(`pack: the report was not written: ${message}\n`);
    }
  }
  const lines: string[] = [];
  for (const item of items) {
    if (item.status === "written") {
      lines.push(`${item.input} → ${item.output} (${plural(item.changes.length, "change")})`);
      for (const d of item.diagnostics) lines.push(`  ${d.severity} ${d.path} ${d.message} [${d.rule}]`);
    } else {
      lines.push(`${item.input}: failed: ${item.error}`);
      for (const p of item.problems ?? []) lines.push(`  ${p.path}: ${p.message} [${p.code}]`);
    }
  }
  io.out(`${lines.join("\n")}\n`);
  failed ||= items.some((i) => i.status === "failed" || i.diagnostics.some((d) => d.severity === "error"));
  return failed ? 1 : 0;
}
