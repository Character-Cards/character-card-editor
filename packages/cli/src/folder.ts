import { constants, realpathSync } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { FolderFiles } from "@ccedit/core";
import { isCardFolder, readFailure, underDir } from "./inputs.ts";

/** A part of a card folder the CLI doesn't read: a link (never followed) or something that is neither file nor folder. */
export interface ReadProblem {
  path: string;
  code: "link" | "not-a-file";
  message: string;
}

/** A card folder to read, and (for one found under a directory operand with -r) its folder relative to that operand. */
export interface FoundFolder {
  path: string;
  under?: string;
}

/** O_NOFOLLOW where the platform has it: the file read is the one the walk saw, never a link put there since. */
const NO_FOLLOW = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);

async function readNoFollow(path: string): Promise<Uint8Array> {
  const handle = await open(path, NO_FOLLOW);
  try {
    return new Uint8Array(await handle.readFile());
  } finally {
    await handle.close();
  }
}

/**
 * A card folder's files as FolderFiles (relative POSIX paths). Entries whose name starts with "." (`.git/`,
 * `.DS_Store`, swap files) are not read: core ignores them anyway. A link is never followed, inside or out of the
 * folder: it is a problem, as is anything that is neither a file nor a folder.
 */
export async function readFolder(dir: string): Promise<{ files: FolderFiles; problems: ReadProblem[] }> {
  const files = new Map<string, Uint8Array>();
  const problems: ReadProblem[] = [];
  const walk = async (at: string, rel: string): Promise<void> => {
    const entries = (await readdir(at, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const path = rel === "" ? e.name : `${rel}/${e.name}`;
      const full = underDir(at, e.name);
      if (e.isSymbolicLink()) problems.push({ path, code: "link", message: `${path} is a link; links in a card folder are not followed (put the file itself there)` });
      else if (e.isDirectory()) await walk(full, path);
      else if (e.isFile()) files.set(path, await readNoFollow(full));
      else problems.push({ path, code: "not-a-file", message: `${path} is neither a file nor a folder` });
    }
  };
  await walk(dir, "");
  return { files, problems };
}

/** A folder's own name (phase 5 §4: pack's output base and provenance fileName), also for "." or a trailing "/". */
export function folderBase(dir: string): string {
  try {
    return basename(realpathSync.native(dir)); // a ".." through a link names the folder the system reaches
  } catch {
    return basename(resolve(dir)); // gone or unreadable: the name as given
  }
}

/**
 * pack's operands: each folder given (not a link), or with `recursive` the operand when it is a card folder, else
 * every card folder under it (dot folders and links not entered; a card folder's own sub-folders not searched).
 * Each real folder once. An operand that can't be used goes to `problems`, and the rest carry on.
 */
export async function findFolders(operands: readonly string[], recursive: boolean): Promise<{ folders: FoundFolder[]; problems: { path: string; message: string }[] }> {
  const folders: FoundFolder[] = [];
  const problems: { path: string; message: string }[] = [];
  const seen = new Set<string>();
  const add = async (path: string, under?: string) => {
    const real = await realpath(path);
    if (seen.has(real)) return;
    seen.add(real);
    folders.push(under === undefined ? { path } : { path, under });
  };
  const walk = async (dir: string, operand: string): Promise<number> => {
    let found = 0;
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.name.startsWith(".") || !e.isDirectory()) continue;
      const p = underDir(dir, e.name);
      if (await isCardFolder(p)) {
        await add(p, relative(operand, dirname(p)));
        found++;
      } else found += await walk(p, operand);
    }
    return found;
  };
  for (const operand of operands) {
    try {
      // A trailing "/." would let a link pass (lstat follows it there), so it is cut off; a ".." stays for the system to resolve.
      const entry = await lstat(operand.replace(/(?:\/\.?)+$/, "") || "/");
      if (entry.isSymbolicLink()) problems.push({ path: operand, message: "a link; give the folder itself" });
      else if (!entry.isDirectory()) problems.push({ path: operand, message: "not a folder (pack reads card folders; ccedit export reads card files)" });
      else if (!recursive || (await isCardFolder(operand))) await add(operand);
      else if (!(await walk(operand, operand))) problems.push({ path: operand, message: "no card folder (holding ccedit-folder.json) found under it" });
    } catch (e) {
      const message = readFailure(e);
      if (message === null) throw e;
      problems.push({ path: operand, message });
    }
  }
  return { folders, problems };
}
