import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { ReadError } from "@ccedit/core";
import type { Io } from "./io.ts";

export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx"]);

export interface ExpandProblem {
  path: string;
  message: string;
}

/** Why a per-file read or lift failed, or null for a programmer error (which must propagate). */
export function readFailure(e: unknown): string | null {
  if (e instanceof ReadError) return e.message;
  const err = e as NodeJS.ErrnoException;
  if (e instanceof Error && typeof err.code === "string" && typeof err.syscall === "string") return err.message;
  return null;
}

/**
 * Files as given; a directory's card files (sorted; subdirectories only when recursive; symlinked files followed,
 * symlinked directories not); each real file once. An operand or entry that can't be examined goes to `problems`
 * and the rest carry on.
 */
export async function expandInputs(paths: readonly string[], recursive: boolean, problems?: ExpandProblem[]): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
  const fail = (path: string, e: unknown) => {
    const message = readFailure(e);
    if (message === null || !problems) throw e;
    problems.push({ path, message });
  };
  const add = async (p: string) => {
    const real = await realpath(p);
    if (seen.has(real)) return;
    seen.add(real);
    out.push(p);
  };
  const walk = async (dir: string): Promise<void> => {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const p = join(dir, e.name);
      try {
        if (e.isDirectory()) {
          if (recursive) await walk(p);
        } else if (CARD_EXTENSIONS.has(extname(e.name).toLowerCase()) && (e.isFile() || (e.isSymbolicLink() && (await stat(p)).isFile()))) await add(p);
      } catch (err) {
        fail(p, err);
      }
    }
  };
  for (const p of paths) {
    try {
      if ((await stat(p)).isDirectory()) await walk(p);
      else await add(p);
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
export async function gatherInputs(command: string, operands: readonly string[], recursive: boolean, io: Io): Promise<{ files: string[]; problems: ExpandProblem[] } | null> {
  const problems: ExpandProblem[] = [];
  const files = await expandInputs(operands, recursive, problems);
  if (!files.length && !problems.length) {
    io.err(`${command}: no card files found\n`);
    return null;
  }
  return { files, problems };
}
