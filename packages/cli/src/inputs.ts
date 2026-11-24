import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { dirname, extname, join, relative, sep } from "node:path";
import { FOLDER_META, ReadError } from "@ccedit/core";
import type { Io } from "./io.ts";

/** Files a directory walk picks up: cards, lorebooks, RisuAI modules (.risum) and Voxta packages (.voxpkg). A Voxta
 * .zip export is read when named as an operand (a directory's other zips are not cards). */
export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx", ".risum", ".voxpkg"]);

export interface ExpandProblem {
  path: string;
  message: string;
}

export interface InputFile {
  path: string;
  /** For a file found by expanding a directory operand: its folder relative to that operand ("" at the top).
   * Absent for a file given as an operand itself. */
  under?: string;
}

/** `dir` and the names under it, joined as text: unlike path.join it keeps a ".." where it is, so the system (not a
 * string) decides which folder it means when that folder is reached through a link. Use it for every output path. */
export function underDir(dir: string, ...names: string[]): string {
  return names.filter((n) => n !== "").reduce((path, name) => (path.endsWith(sep) ? path + name : path + sep + name), dir);
}

/** Whether `dir` is a card folder (phase 5 §2): it holds a ccedit-folder.json (any kind of entry). */
export const isCardFolder = (dir: string): Promise<boolean> => lstat(underDir(dir, FOLDER_META)).then(() => true, () => false);

/** Why a per-file read or lift failed, or null for a programmer error (which must propagate). */
export function readFailure(e: unknown): string | null {
  if (e instanceof ReadError) return e.message;
  const err = e as NodeJS.ErrnoException;
  if (e instanceof Error && typeof err.code === "string" && typeof err.syscall === "string") return err.message;
  return null;
}

/**
 * Files as given; a directory's card files (sorted; subdirectories only when recursive, and never a card folder's,
 * whose files are a folder's parts, not cards; symlinked files followed, symlinked directories not); each real file once. An operand or entry that can't be examined goes to `problems`
 * and the rest carry on.
 */
export async function expandInputs(paths: readonly string[], recursive: boolean, problems?: ExpandProblem[]): Promise<string[]> {
  return (await expandInputFiles(paths, recursive, problems)).map((f) => f.path);
}

/** expandInputs, keeping where each directory-found file sits under its operand. */
export async function expandInputFiles(paths: readonly string[], recursive: boolean, problems?: ExpandProblem[]): Promise<InputFile[]> {
  const out: InputFile[] = [];
  /** Real path → index in `out`. */
  const seen = new Map<string, number>();
  const fail = (path: string, e: unknown) => {
    const message = readFailure(e);
    if (message === null || !problems) throw e;
    problems.push({ path, message });
  };
  const add = async (p: string, operand?: string) => {
    const real = await realpath(p);
    const at = seen.get(real);
    if (at !== undefined) {
      // A file named as an operand (directly or through a link) always wins, whatever the operand order: it is
      // never "directory-found", so it is never skipped as an earlier output and is always guarded as an input.
      if (operand === undefined && out[at]!.under !== undefined) out[at] = { path: p };
      return;
    }
    seen.set(real, out.length);
    out.push(operand === undefined ? { path: p } : { path: p, under: relative(operand, dirname(p)) });
  };
  const walk = async (dir: string, operand: string): Promise<void> => {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const p = join(dir, e.name);
      try {
        if (e.isDirectory()) {
          // Dot folders (.git, a leftover .<name>.<hex>.tmp from an interrupted unpack) are not searched.
          if (recursive && !e.name.startsWith(".") && !(await isCardFolder(p))) await walk(p, operand);
        } else if (CARD_EXTENSIONS.has(extname(e.name).toLowerCase()) && (e.isFile() || (e.isSymbolicLink() && (await stat(p)).isFile()))) await add(p, operand);
      } catch (err) {
        fail(p, err);
      }
    }
  };
  for (const p of paths) {
    try {
      if ((await stat(p)).isDirectory()) {
        // A card folder's files are its parts, not cards: reading them would lift a hollow card.
        if (await isCardFolder(p)) problems?.push({ path: p, message: "a card folder; use ccedit pack (or ccedit diff)" });
        else await walk(p, p);
      } else await add(p);
    } catch (err) {
      fail(p, err);
    }
  }
  return out;
}

/** A file's bytes as a plain Uint8Array (not a Buffer, whose slice() shares memory). Read only. */
export async function readBytes(path: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path));
}

/**
 * The shared start of every command: expand the operands, and report "no card files found" (stderr) when there is
 * nothing at all to work on. Returns null when the command should stop with exit 1.
 */
export async function gatherInputs(command: string, operands: readonly string[], recursive: boolean, io: Io): Promise<{ files: string[]; entries: InputFile[]; problems: ExpandProblem[] } | null> {
  const problems: ExpandProblem[] = [];
  const entries = await expandInputFiles(operands, recursive, problems);
  if (!entries.length && !problems.length) {
    io.err(`${command}: no card files found\n`);
    return null;
  }
  return { files: entries.map((e) => e.path), entries, problems };
}
