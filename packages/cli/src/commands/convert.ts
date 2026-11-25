import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import {
  applyDecisions, applyGuesses, checkTarget, DecisionsFileError, defaultTarget, FolderError, itemFileName, provenanceOf, OUTPUT_TARGETS,
  outputName, parseDecisionsFile, PatchError, readsDirectly, unpackCard, validate, writeCard, WriteError,
  type Binaries, type Decision, type FolderMeta, type ItemRef, type LiftedFile, type LiftedItem, type OutputFormat, type SpecLoss, type Target as CardTarget,
} from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseConvertArgs, type ConvertArgs } from "../args.ts";
import { pictureRefusal, readImageOption, withImage } from "../image.ts";
import { gatherInputs, readBytes, readFailure, underDir, type InputFile } from "../inputs.ts";
import { itemTitle, reportJson, reportMarkdown, type ReportItem } from "../report.ts";
import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeFolder, writeOutput, type Planned, type Target } from "../safety.ts";

/** What upgrade and export do differently; everything else (guard, two passes, expansion, collisions, report) is
 * this one pipeline. */
export interface ConvertCommand {
  name: "upgrade" | "export" | "unpack";
  help: string;
  /** Pass-1 and pass-2 reading: one entry per item of the file (phase 7 §2.4; most files hold one, `item` null).
   * Throws CardError (or ReadError) to fail that file only; a CardError for a file found by expanding a directory
   * skips it instead (one line, not a failure). */
  read(bytes: Uint8Array, fileName: string): LiftedItem[];
  /** The targets whose output names make a directory-found file an earlier output (with provenance) to skip. */
  earlierTargets(path: string, opts: ConvertArgs): Promise<readonly CardTarget[]>;
}

/** A per-card refusal that isn't a ReadError (export given a card that isn't V4). */
export class CardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardError";
  }
}

/** Pass 1 keeps only what planning needs; the document and binaries are dropped and re-made in the write pass. */
interface Item extends ReportItem {
  under?: string;
  sha256?: string;
  /** "folder": written as a card folder (phase 5 §4), always V4. */
  format?: OutputFormat | "folder";
  target?: CardTarget;
  kind?: "card" | "lorebook";
  /** Judgements the decisions file didn't decide (left to --guesses). */
  open?: string[];
  /** The spec loss report of the item (upgrade --loss-report), taken when the item is written. */
  specLosses?: SpecLoss[];
  /** export: the spec losses of the V3 card, for the report. */
  exportSpecLosses?: SpecLoss[];
}

/** The format a card is written in: lorebooks JSON, else --format, else its own container (APNG as PNG). */
export function chooseFormat(wanted: string, kind: "card" | "lorebook", container: LiftedFile["source"]["container"]): OutputFormat {
  if (kind === "lorebook") return "json";
  if (wanted !== "same") return wanted as OutputFormat;
  return container === "json" ? "json" : container === "charx" ? "charx" : "png";
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The names ccedit gives outputs of these targets: `<base>.<target>.<ext>` (phase 3 §4). */
export const outputNamePattern = (targets: readonly CardTarget[]): RegExp =>
  new RegExp(`\\.(?:${targets.map(escape).join("|")})\\.(?:json|png|charx)$`);
/** Any name ccedit gives an output, of every target and format. */
export const OUTPUT_NAME = outputNamePattern(OUTPUT_TARGETS);

/** The file name without its last extension (as Node's basename(name, extname(name))). */
const stem = (name: string) => basename(name, extname(name));
/** An output's name without `.<target>.<ext>`: the stem of the input it was made from. */
const stemOf = (outputFile: string) => outputFile.replace(outputNamePattern(OUTPUT_TARGETS), "");

/** A card folder's name (phase 5 §4): `<base>.v4`, <base> as outputName computes it. */
export const folderName = (fileName: string): string => outputName(fileName, "card", "json", "v4").slice(0, -".json".length);

/** The name an input's output is made from: the input's own, or for an item of a multi-item file core itemFileName,
 * so the output is `<base>.<item slug>.<target>.<ext>` (a folder `<base>.<item slug>.v4/`). */
export const outputBase = (input: string, item: ItemRef | undefined): string =>
  item ? itemFileName(basename(input), item.label) : basename(input);

/** Whether an output's stem (its name without `.<target>.<ext>`) is one an earlier run gives the input `fileName`:
 * that file's stem, or (an item, with an item id in its provenance) `<stem>.<item slug>`, the slug holding no ".". */
export const earlierStem = (outputStem: string, fileName: string, item: unknown): boolean => {
  const own = stem(fileName);
  return outputStem === own || (typeof item === "string" && outputStem.startsWith(`${own}.`) && !outputStem.slice(own.length + 1).includes("."));
};

/** The container a folder records: the source's, an APNG being a PNG and a RisuAI module (a lorebook) JSON. */
const folderContainer = (container: LiftedFile["source"]["container"]): FolderMeta["container"] =>
  container === "apng" ? "png" : container === "risum" ? "json" : container;

/** The summary line of a FolderError, whose problems are listed one per line under it. */
export const problemCount = (e: FolderError): string => `${e.problems.length} problem${e.problems.length === 1 ? "" : "s"}`;

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** --decisions: read and check the file before anything else happens. A string is why it can't be used. */
async function readDecisions(path: string): Promise<Record<string, Decision> | string> {
  let text: string;
  try {
    text = (await readFile(path, "utf8")).replace(/^\uFEFF/, "");
  } catch (e) {
    const message = readFailure(e);
    if (message === null) throw e;
    return message;
  }
  try {
    return parseDecisionsFile(JSON.parse(text)).decisions;
  } catch (e) {
    if (e instanceof SyntaxError) return "not JSON";
    if (e instanceof DecisionsFileError) return e.message;
    throw e;
  }
}

function checkOptions(opts: ConvertArgs, command: ConvertCommand["name"]): string | undefined {
  if (!opts.positionals.length) return "give at least one file or directory";
  if (!opts.out) return "-o <dir> is required";
  if (opts.target !== undefined && !(OUTPUT_TARGETS as readonly string[]).includes(opts.target)) return `--target ${opts.target} is not one of ${OUTPUT_TARGETS.join(", ")}`;
  if (!["keep", "drop"].includes(opts.v4Only)) return `--v4-only ${opts.v4Only} is not one of keep, drop`;
  if (command === "export" && !["yes", "no"].includes(opts.tidyMacros)) return `--tidy-macros ${opts.tidyMacros} is not one of yes, no`;
  if (!["same", "json", "png", "charx", "folder"].includes(opts.format)) return `--format ${opts.format} is not one of same, json, png, charx, folder`;
  if (opts.format === "folder" && opts.target !== undefined && opts.target !== "v4") return "a folder holds V4; pack it with --target to write V3.1";
  if (command === "upgrade" && !["fail", "accept", "reject"].includes(opts.guesses)) return `--guesses ${opts.guesses} is not one of fail, accept, reject`;
  if (opts.report && ![".json", ".md"].includes(extname(opts.report))) return "--report must end in .json or .md";
  if (opts.lossReport === "") return "--loss-report needs a file or folder name";
  return undefined;
}

export async function convert(command: ConvertCommand, args: readonly string[], io: Io): Promise<number> {
  const opts = parseConvertArgs(args, command.name);
  if (opts.help) {
    io.out(command.help);
    return 0;
  }
  const fail = (m: string) => (io.err(`${command.name}: ${m}\n`), 1);
  const wrong = checkOptions(opts, command.name);
  if (wrong) return fail(wrong);
  let decisions: Record<string, Decision> = {};
  if (opts.decisions !== undefined) {
    const read = await readDecisions(opts.decisions);
    if (typeof read === "string") return fail(`--decisions ${opts.decisions}: ${read}; nothing was written`);
    decisions = read;
  }
  let image: Uint8Array | undefined;
  if (opts.image !== undefined) {
    const read = await readImageOption(opts.image);
    if (typeof read === "string") return fail(`--image ${opts.image}: ${read}; nothing was written`);
    image = read;
  }
  const replay = (lifted: LiftedFile) => applyDecisions(lifted.doc, lifted.report, decisions);
  /** The card's binaries, with the --image picture when one is given. */
  const pictured = (lifted: LiftedFile): { binaries: Binaries; changes: LiftedFile["report"]["changes"] } => {
    if (image === undefined) return { binaries: lifted.binaries, changes: lifted.report.changes };
    const set = withImage(lifted.binaries, image, basename(opts.image!));
    return { binaries: set.binaries, changes: [...lifted.report.changes, set.change] };
  };

  const gathered = await gatherInputs(command.name, opts.positionals, opts.recursive, io);
  if (!gathered) return 1;
  const { problems } = gathered;
  // A directory may hold earlier outputs (an in-place re-run): they are not inputs. Skipped only when the name is
  // one this command's earlier runs give (upgrade: any target; export: the target it writes now) AND the content
  // says ccedit wrote it; a renamed earlier output is a normal input. A file named as an operand always is one,
  // and is protected as one.
  const entries: InputFile[] = [];
  const earlierOutputs: string[] = [];
  const notV4: string[] = [];
  for (const entry of gathered.entries) {
    const earlierTargets = entry.under === undefined ? [] : await command.earlierTargets(entry.path, opts);
    const earlier = earlierTargets.length > 0 && outputNamePattern(earlierTargets).test(basename(entry.path))
      && (await isEarlierOutput(entry.path, "card", (name, item) => typeof name === "string" && earlierStem(stemOf(basename(entry.path)), name, item)));
    if (earlier) {
      earlierOutputs.push(entry.path);
      io.out(`${entry.path}: skipped, an earlier ccedit output\n`);
    } else entries.push(entry);
  }
  // --image is one card's picture: every card file found counts (a directory's too, read or not); the earlier
  // ccedit outputs skipped above don't. A file of several items is refused in pass 1.
  if (image !== undefined && entries.length > 1) return fail("--image sets one card's picture; give one input");
  const files = entries.map((e) => e.path);
  // The decisions and --image files are guarded as inputs too: no output (the report included) may be, replace or
  // link to them.
  const guard = await guardInputs([...files, ...(opts.decisions === undefined ? [] : [opts.decisions]), ...(opts.image === undefined ? [] : [opts.image])]);
  problems.push(...guard.problems);
  const gone = new Set(guard.problems.map((p) => p.path));
  let failed = problems.length > 0;
  for (const p of problems) io.err(`${p.path}: error: ${p.message}\n`);

  // 1. Read every input (reading only) to learn its status, format, target and output name; nothing is held.
  const items: Item[] = problems.map((p) => ({ input: p.path, status: "failed", error: p.message, changes: [], diagnostics: [] }));
  for (const { path: file, under } of entries) {
    if (gone.has(file)) continue;
    let lifts: LiftedItem[];
    try {
      lifts = command.read(await readBytes(file), basename(file));
    } catch (e) {
      if (e instanceof CardError && under !== undefined) {
        notV4.push(file);
        io.out(`${file}: skipped, ${e.message}\n`);
        continue;
      }
      const message = e instanceof CardError || e instanceof WriteError || e instanceof PatchError ? e.message : readFailure(e);
      if (message === null) throw e;
      items.push({ input: file, status: "failed", error: message, changes: [], diagnostics: [] });
      continue;
    }
    if (image !== undefined && lifts.length > 1) {
      items.push({ input: file, status: "failed", error: `--image sets one card's picture; this file holds ${lifts.length} items`, changes: [], diagnostics: [] });
      continue;
    }
    // One item per character or book of the file (phase 7 §2.4); each succeeds, is skipped or fails on its own.
    for (const lifted of lifts) {
      const own = lifted.item ? { item: { id: lifted.item.id, label: lifted.item.label } } : {};
      try {
        const { decided, notApplied } = replay(lifted);
        const open = lifted.report.changes.filter((c) => c.kind === "judgement" && !decided.includes(c.id)).map((c) => c.id);
        const base = { input: file, ...own, form: lifted.report.form, diagnostics: [], ...(opts.decisions === undefined ? {} : { notApplied }) };
        if (open.length && opts.guesses === "fail") {
          items.push({ ...base, status: "skipped", changes: lifted.report.changes, open });
          continue;
        }
        const folder = opts.format === "folder";
        const format = folder ? "folder" : chooseFormat(opts.format, lifted.kind, lifted.source.container);
        const target = format === "folder" ? "v4" : (opts.target as CardTarget | undefined) ?? defaultTarget(format);
        if (format !== "folder") checkTarget(lifted.kind, format, target);
        if (image !== undefined) {
          // A failure, never "skipped": a CardError here would read as "not a V4 card" for a directory-found file.
          // A folder keeps the picture (picture.png), but pack must be able to put it back: it is refused where the
          // container the folder records (what pack's default writes) has no place for it, as for a direct output.
          const container = folderContainer(lifted.source.container);
          const refused = format !== "folder" ? pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, format, target)
            : pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, container, defaultTarget(container))
              ?.replace("use --format png", "use upgrade or export --format png");
          if (refused) {
            items.push({ ...base, status: "failed", error: refused, changes: [] });
            continue;
          }
        }
        items.push({ ...base, status: "written", changes: [], format, target, kind: lifted.kind, sha256: lifted.source.sha256, open, ...(under === undefined ? {} : { under }) });
      } catch (e) {
        const message = e instanceof CardError || e instanceof WriteError || e instanceof PatchError ? e.message : readFailure(e);
        if (message === null) throw e;
        items.push({ input: file, ...own, status: "failed", error: message, changes: [], diagnostics: [] });
      }
    }
  }
  // Nothing left to convert still goes through planning, so a requested report is checked and written.
  const nothing = !items.length;

  // 2. Check every output before writing any (names only). A directory's files keep their folders under -o.
  const ready = items.filter((i) => i.status === "written");
  const targets: Target[] = ready.map((i) => i.format === "folder"
    ? { path: underDir(opts.out!, i.under ?? "", folderName(outputBase(i.input, i.item))), kind: "folder", from: itemTitle(i) }
    : { path: underDir(opts.out!, i.under ?? "", outputName(outputBase(i.input, i.item), i.kind!, i.format!, i.target!)), kind: "card", from: itemTitle(i),
      source: basename(i.input), ...(i.item ? { item: i.item.id } : {}) });
  // --loss-report: one file for one input, else (or when the name is a folder) a folder of <output stem>.losses.json,
  // a directory's files keeping their sub-folders as under -o. Only V1–V4 cards and lorebooks have one: another
  // application's format gets a note instead.
  const lossAt: { item: Item; n: number }[] = [];
  if (opts.lossReport !== undefined) {
    const folder = items.length > 1 || (await stat(opts.lossReport).catch(() => undefined))?.isDirectory() === true;
    const noted = new Set<string>();
    for (const i of ready) {
      if (i.form !== undefined && !readsDirectly(i.form)) {
        if (!noted.has(i.input)) io.err(`${i.input}: no loss report: loss reports cover V1–V4 cards and lorebooks only\n`);
        noted.add(i.input);
        continue;
      }
      const outName = basename(targets[ready.indexOf(i)]!.path);
      const lossStem = i.format === "folder" ? outName : stem(outName);
      lossAt.push({ item: i, n: targets.length });
      targets.push({ path: folder ? underDir(opts.lossReport, i.under ?? "", `${lossStem}.losses.json`) : opts.lossReport, kind: "report", from: `the loss report of ${itemTitle(i)}` });
    }
  }
  if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
  let planned: Planned[];
  try {
    planned = await planOutputs(guard, targets, opts.force);
  } catch (e) {
    if (e instanceof SafetyError) {
      // Only card inputs count: the decisions and --image files are guarded as inputs too, but are never cards to
      // leave out.
      const earlier = e.message.includes("is an input") && files.some((f) => OUTPUT_NAME.test(basename(f)));
      return fail(`refusing to run, nothing was written:\n${e.message}${earlier ? "\nSome inputs are earlier ccedit outputs (named <name>.<target>.<ext>); leave them out of the inputs or use another -o folder." : ""}`);
    }
    const message = readFailure(e);
    if (message === null) throw e;
    return fail(`refusing to run, nothing was written:\n${message}`);
  }

  // 3. Write, one card at a time: re-read, check it is the file pass 1 saw, read again, write, let go. The items of
  // one file are next to each other: the file is read once for them, and let go after its last item.
  let held: { input: string; lifts: LiftedItem[] } | undefined;
  for (const [n, item] of ready.entries()) {
    const plan = planned[n]!;
    try {
      if (held?.input !== item.input) {
        held = undefined;
        const bytes = await readBytes(item.input);
        if (sha256(bytes) !== item.sha256) throw new SafetyError("input changed during the run; not written");
        held = { input: item.input, lifts: command.read(bytes, basename(item.input)) };
      }
      const lifted = held.lifts.find((l) => l.item?.id === item.item?.id);
      if (!lifted) throw new SafetyError("input changed during the run; not written");
      const { binaries, changes } = pictured(lifted);
      item.changes = changes;
      item.specLosses = lifted.report.specLosses;
      const replayed = replay(lifted);
      const doc = applyGuesses(replayed.doc, lifted.report, opts.guesses === "reject" ? "reject" : "accept", new Set(replayed.decided));
      if (item.format === "folder") {
        // The document as upgraded or read, without provenance in it: ccedit-folder.json's source records the input.
        const meta: FolderMeta = {
          container: folderContainer(lifted.source.container),
          ...(opts.provenance ? { source: { fileName: lifted.source.fileName, sha256: lifted.source.sha256 } } : {}),
        };
        // A lorebook has no picture, but a PNG that holds one gives the lift an image: left out, and said so.
        const { image: dropped, ...kept } = binaries;
        if (lifted.kind === "lorebook" && dropped) {
          item.changes = [...item.changes, {
            id: "cli.folder:image", step: "write.binaries", kind: "loss", path: "image", before: "image", after: undefined, specRef: "phase 5 §2",
            message: `The source picture (${dropped.length} bytes) has no place in a lorebook folder and was left out; the original file still has it.`,
          }];
        }
        await writeFolder(plan, unpackCard(doc, lifted.kind, lifted.kind === "lorebook" ? kept : binaries, meta));
        item.output = plan.path;
        item.diagnostics = validate(doc, lifted.kind);
        continue;
      }
      const provenance = opts.provenance
        ? { provenance: provenanceOf({ sha256: lifted.source.sha256, fileName: lifted.source.fileName, form: lifted.report.form, item: lifted.item?.id }) }
        : {};
      const written = writeCard(doc, binaries, item.format as OutputFormat, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance, ...(command.name === "export" && opts.tidyMacros === "yes" ? { tidyMacros: true } : {}) });
      await writeOutput(guard, plan, written.bytes);
      item.output = plan.path;
      item.changes = [...item.changes, ...written.changes];
      if (command.name === "export" && written.specLosses.length) item.exportSpecLosses = written.specLosses;
      item.diagnostics = validate(written.doc, lifted.kind);
    } catch (e) {
      if (e instanceof FolderError) {
        item.status = "failed";
        item.error = `can't be written as a folder (${problemCount(e)})`;
        item.problems = e.problems;
        continue;
      }
      const message = e instanceof WriteError || e instanceof SafetyError || e instanceof CardError || e instanceof PatchError ? e.message : readFailure(e);
      if (message === null) throw e;
      item.status = "failed";
      item.error = message;
    }
  }

  // 4. Report and summary.
  for (const { item, n } of lossAt) {
    if (item.status !== "written") continue;
    try {
      await writeOutput(guard, planned[n]!, new TextEncoder().encode(`${JSON.stringify(item.specLosses ?? [], null, 2)}\n`));
    } catch (e) {
      const message = e instanceof SafetyError ? e.message : readFailure(e);
      if (message === null) throw e;
      failed = true;
      io.err(`${command.name}: the loss report of ${itemTitle(item)} was not written: ${message}\n`);
    }
  }
  const plain: ReportItem[] = items.map(({ under: _u, sha256: _s, specLosses: _l, format: _f, target: _t, kind: _k, open: _o, ...rest }) => rest);
  if (opts.report) {
    const text = opts.report.endsWith(".md") ? reportMarkdown(plain, earlierOutputs, command.name, notV4) : reportJson(plain, earlierOutputs, notV4);
    try {
      await writeOutput(guard, planned.at(-1)!, new TextEncoder().encode(text));
    } catch (e) {
      const message = e instanceof SafetyError ? e.message : readFailure(e);
      if (message === null) throw e;
      failed = true;
      io.err(`${command.name}: the report was not written: ${message}\n`);
    }
  }
  const lines: string[] = nothing
    ? [`${command.name}: nothing to ${command.name} (every card found is an earlier ccedit output${notV4.length ? " or not a V4 card" : ""})`]
    : [];
  for (const item of items) {
    const judgements = item.changes.filter((c) => c.kind === "judgement");
    const open = judgements.filter((c) => item.open?.includes(c.id));
    const unmatched = item.notApplied?.length ? `, ${item.notApplied.length} decision${item.notApplied.length === 1 ? "" : "s"} not applied` : "";
    if (item.status === "written") {
      const decided = judgements.length - open.length;
      const how = [
        ...(decided ? [`${decided} from --decisions`] : []),
        ...(open.length ? [`${open.length} ${opts.guesses === "reject" ? "undone" : "kept"}`] : []),
      ].join(", ");
      lines.push(`${itemTitle(item)} → ${item.output} (${item.changes.length} changes${judgements.length ? `, ${judgements.length} judgements ${decided ? `(${how})` : how}` : ""}${unmatched})`);
      for (const d of item.diagnostics) lines.push(`  ${d.severity} ${d.path} ${d.message} [${d.rule}]`);
    } else if (item.status === "skipped") {
      lines.push(`${itemTitle(item)}: skipped, ${open.length} judgement${open.length === 1 ? "" : "s"} need review${item.notApplied?.length ? `, ${item.notApplied.length} decision${item.notApplied.length === 1 ? "" : "s"} not applied` : ""} (use --guesses accept or reject):`);
      for (const j of open) lines.push(`  ${j.path}: ${j.message}`);
    } else {
      lines.push(`${itemTitle(item)}: failed: ${item.error}`);
      for (const p of item.problems ?? []) lines.push(`  ${p.path}: ${p.message} [${p.code}]`);
    }
  }
  io.out(`${lines.join("\n")}\n`);
  failed ||= items.some((i) => i.status === "failed" || i.diagnostics.some((d) => d.severity === "error"));
  return failed ? 1 : items.some((i) => i.status === "skipped") ? 2 : 0;
}
