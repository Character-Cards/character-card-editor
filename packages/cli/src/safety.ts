import type { Stats } from "node:fs";
import { lstat, mkdir, realpath, stat, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";

/** Spec goal 8: no output may be, replace or write through to an input. */
export class SafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafetyError";
  }
}

interface Identity {
  dev: number;
  ino: number;
  real: string;
  path: string;
}

export interface Guard {
  inputs: readonly Identity[];
}

export async function guardInputs(inputs: readonly string[]): Promise<Guard> {
  return {
    inputs: await Promise.all(inputs.map(async (path) => {
      const s = await stat(path);
      return { dev: s.dev, ino: s.ino, real: await realpath(path), path };
    })),
  };
}

const sameFile = (g: Guard, s: Stats | undefined) => (s ? g.inputs.find((i) => i.dev === s.dev && i.ino === s.ino) : undefined);

export const outputName = (input: string, target: string, ext: string): string =>
  `${basename(input, extname(input))}.${target}.${ext}`;

/** Resolve every output path and check it against the inputs. Nothing is written except missing directories.
 * Throws SafetyError listing every problem. */
export async function planOutputs(guard: Guard, paths: readonly string[], force: boolean): Promise<string[]> {
  const problems: string[] = [];
  const planned: string[] = [];
  const seen = new Set<string>();
  for (const p of paths) {
    const dir = resolve(dirname(p));
    await mkdir(dir, { recursive: true });
    const full = join(await realpath(dir), basename(p));
    planned.push(full);
    if (seen.has(full)) problems.push(`${full}: more than one output would be written here`);
    seen.add(full);
    const asInput = guard.inputs.find((i) => i.real === full);
    if (asInput) {
      problems.push(`${full}: is an input (${asInput.path})`);
      continue;
    }
    const entry = await lstat(full).catch(() => undefined);
    if (!entry) continue;
    if (entry.isSymbolicLink()) {
      const target = await realpath(full).catch(() => undefined);
      const hit = guard.inputs.find((i) => i.real === target) ?? sameFile(guard, await stat(full).catch(() => undefined));
      if (hit) {
        problems.push(`${full}: is a link to an input (${hit.path})`);
        continue;
      }
    }
    const hard = sameFile(guard, entry);
    if (hard) {
      problems.push(`${full}: is an input (${hard.path}, the same file under another name)`);
      continue;
    }
    if (!force) problems.push(`${full}: exists (use --force to replace an earlier output)`);
  }
  if (problems.length) throw new SafetyError(problems.join("\n"));
  return planned;
}

/** Write a new file at a planned path. An earlier output there (allowed only with --force) is unlinked first, so
 * a link is replaced and its target never written. */
export async function writeOutput(guard: Guard, full: string, bytes: Uint8Array): Promise<void> {
  const entry = await lstat(full).catch(() => undefined);
  if (entry) {
    const target = await stat(full).catch(() => undefined);
    const hit = sameFile(guard, entry) ?? (entry.isSymbolicLink() ? sameFile(guard, target) : undefined);
    if (hit) throw new SafetyError(`${full}: is an input (${hit.path})`);
    await unlink(full);
  }
  await writeFile(full, bytes, { flag: "wx" });
}
