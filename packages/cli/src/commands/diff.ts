import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { diff, FolderError, NameMap, NameSet, ReadError, liftFile, packFolder, type Binaries, type DiffEntry, type Json, type JsonObject } from "@ccedit/core";
import type { Io } from "../io.ts";
import { readFolder } from "../folder.ts";
import { isCardFolder, readBytes, readFailure } from "../inputs.ts";

const HELP = `ccedit diff <a> <b> [--json]

Compares two V4 cards or lorebooks, each a card file or a card folder (a folder holding ccedit-folder.json):
field by field (lorebook entries matched by id), and the picture and embedded files by their sha256. Writes nothing.
Exit status: 0 the same, 1 different, 2 an error (a side that isn't V4, or a folder with problems).

  --json                           { "same", "entries": [{ "path", "before", "after" }], "files": [{ "path", "change" }] }
`;

/** One side: the document, its kind, and the sha256 of each binary under its folder path (picture.png, assets/…). */
interface Side {
  doc: JsonObject;
  kind: "card" | "lorebook";
  files: NameMap<string>;
}

interface FileChange {
  path: string;
  change: "added" | "removed" | "changed";
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** A binary's path in a card folder (phase 5 §2): the picture, `embeded://p` → `assets/p`, `__asset:p` → `assets/__asset/p`. */
const filePath = (key: string): string =>
  key.startsWith("embeded://") ? `assets/${key.slice("embeded://".length)}` : key.startsWith("__asset:") ? `assets/__asset/${key.slice("__asset:".length)}` : key;

// Paths come from the file (asset names), so they are kept in a NameMap and a NameSet (core's name-map.ts): V8 hashes a
// string longer than 16,383 characters by its length alone, and a plain Map of many such paths costs their number squared.
function hashes(binaries: Binaries): NameMap<string> {
  const files = new NameMap<string>();
  if (binaries.image) files.set("picture.png", sha256(binaries.image));
  for (const [key, bytes] of binaries.assets) files.set(filePath(key), sha256(bytes));
  return files;
}

/** Reads one side (read only), or says why it can't be compared: every problem of a folder, one line each. */
async function readSide(path: string): Promise<Side | string[]> {
  try {
    if ((await stat(path)).isDirectory()) {
      if (!(await isCardFolder(path))) return [`${path}: not a card folder (no ccedit-folder.json)`];
      const { files, problems } = await readFolder(path);
      // Links and the like are reported on their own: packing what was read would only add "missing" for each of them.
      if (problems.length) return problems.map((p) => `${path}: ${p.path}: ${p.message} [${p.code}]`);
      try {
        const packed = packFolder(files);
        return { doc: packed.doc, kind: packed.kind, files: hashes(packed.binaries) };
      } catch (e) {
        if (e instanceof FolderError) return e.problems.map((p) => `${path}: ${p.path}: ${p.message} [${p.code}]`);
        return [`${path}: ${e instanceof Error ? e.message : String(e)}`];
      }
    }
    const lifted = liftFile(await readBytes(path), basename(path));
    if (lifted.report.form !== "v4" && lifted.report.form !== "lorebook-v4") return [`${path}: not a V4 card; run ccedit upgrade`];
    return { doc: lifted.doc, kind: lifted.kind, files: hashes(lifted.binaries) };
  } catch (e) {
    const message = readFailure(e);
    if (message === null) throw e;
    // No V4 file holds several items: a package's characters and books are upgraded first.
    const items = e instanceof ReadError && e.code === "multiple" ? /holds (\d+) items/.exec(message)?.[1] : undefined;
    return [`${path}: ${items === undefined ? message : `this file holds ${items} items; run ccedit upgrade first`}`];
  }
}

/** Every file of either side that is added, removed or has other contents, sorted by path. */
function fileChanges(a: NameMap<string>, b: NameMap<string>): FileChange[] {
  const paths = [...new NameSet([...a.keys(), ...b.keys()])].sort();
  return paths.flatMap((path): FileChange[] => {
    const before = a.get(path);
    const after = b.get(path);
    if (before === after) return [];
    return [{ path, change: before === undefined ? "added" : after === undefined ? "removed" : "changed" }];
  });
}

const MAX = 80;
/** A value as one line of JSON, cut to 80 characters (code points) with "…". */
const show = (v: Json): string => {
  const text = [...JSON.stringify(v)];
  return text.length > MAX ? `${text.slice(0, MAX - 1).join("")}…` : text.join("");
};

function line(e: DiffEntry): string {
  if (e.before === undefined) return `+ ${e.path}: ${show(e.after!)}`;
  if (e.after === undefined) return `- ${e.path}: ${show(e.before)}`;
  return `~ ${e.path}: ${show(e.before)} → ${show(e.after)}`;
}

const FILE_LINE: Record<FileChange["change"], (p: string) => string> = {
  added: (p) => `+ ${p}`,
  removed: (p) => `- ${p}`,
  changed: (p) => `~ ${p} (contents differ)`,
};

export async function diffCommand(args: readonly string[], io: Io): Promise<number> {
  let values: { json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({ args: [...args], allowPositionals: true, options: { json: { type: "boolean" }, help: { type: "boolean", short: "h" } } }));
  } catch (e) {
    io.err(`diff: ${(e as Error).message}\n`);
    return 2;
  }
  if (values.help) {
    io.out(HELP);
    return 0;
  }
  if (positionals.length !== 2) {
    io.err(`diff: give two cards or card folders\n${HELP}`);
    return 2;
  }
  const [a, b] = await Promise.all(positionals.map(readSide));
  const errors = [a, b].flatMap((s) => (Array.isArray(s) ? s : []));
  if (errors.length) {
    io.err(errors.map((m) => `diff: ${m}\n`).join(""));
    return 2;
  }
  const left = a as Side;
  const right = b as Side;
  // A card and a lorebook: different, in one line (their fields have nothing to match).
  const entries: DiffEntry[] = left.kind !== right.kind ? [{ path: "", before: left.kind, after: right.kind }] : diff(left.doc, right.doc);
  const files = left.kind !== right.kind ? [] : fileChanges(left.files, right.files);
  const same = !entries.length && !files.length;
  if (values.json) io.out(`${JSON.stringify({ same, entries, files }, null, 2)}\n`);
  else {
    const lines = left.kind !== right.kind ? [`~ kind: ${left.kind} → ${right.kind}`] : [...entries.map(line), ...files.map((f) => FILE_LINE[f.change](f.path))];
    if (lines.length) io.out(`${lines.join("\n")}\n`);
  }
  return same ? 0 : 1;
}
