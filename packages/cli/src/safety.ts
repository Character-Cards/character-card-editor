import type { Stats } from "node:fs";
import { constants } from "node:fs";
import { copyFile, link, lstat, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { isObject, unpack } from "@ccedit/core";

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
  /** Inputs that could not be examined (for example, vanished after expansion). */
  problems: { path: string; message: string }[];
}

/** Identify every input. One that can't be examined goes to `problems` instead of aborting the run. */
export async function guardInputs(inputs: readonly string[]): Promise<Guard> {
  const guard: { inputs: Identity[]; problems: { path: string; message: string }[] } = { inputs: [], problems: [] };
  for (const path of inputs) {
    try {
      const s = await stat(path);
      guard.inputs.push({ dev: s.dev, ino: s.ino, real: await realpath(path), path });
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (typeof err.code !== "string") throw e;
      guard.problems.push({ path, message: err.message });
    }
  }
  return guard;
}

const sameFile = (g: Guard, s: Stats | undefined) => (s ? g.inputs.find((i) => i.dev === s.dev && i.ino === s.ino) : undefined);

export interface Target {
  path: string;
  /** A card or lorebook file, or the upgrade report. Decides what counts as "an earlier ccedit output". */
  kind: "card" | "report";
  /** What would be written here (the input, or "the report"); names both sides of a collision. */
  from?: string;
  /** Cards: the input's file name. --force replaces an existing file only when its provenance names this file. */
  source?: string;
}

export interface Planned {
  path: string;
  /** What --force will replace: the entry's identity as the plan saw it. Absent when nothing is there. */
  replaces?: { dev: number; ino: number };
  /** Set when this one output must not be written (the rest of the run goes on). */
  blocked?: string;
}

const decoder = new TextDecoder();

/** Whether the file at `path` is something an earlier run of ccedit wrote (so --force may replace it). */
export async function isEarlierOutput(path: string, kind: Target["kind"], source?: string | ((fileName: unknown) => boolean)): Promise<boolean> {
  try {
    if (!(await stat(path)).isFile()) return false;
    const bytes = new Uint8Array(await readFile(path));
    if (kind === "report") {
      const text = decoder.decode(bytes);
      if (/^# ccedit (?:upgrade|export) report\n/.test(text)) return true;
      const parsed: unknown = JSON.parse(text);
      return isObject(parsed) && parsed.tool === "ccedit" && Array.isArray(parsed.items);
    }
    const doc = unpack(bytes).chosen.json;
    if (!isObject(doc) || !isObject(doc.data) || !isObject(doc.data.extensions)) return false;
    const own = doc.data.extensions.ccedit;
    if (!isObject(own) || !isObject(own.source)) return false;
    // A document made in the editor records an origin and no fileName (phase 4 §2.5): it is no input's output.
    if (typeof own.source.fileName !== "string") return false;
    if (source === undefined) return true;
    return typeof source === "function" ? source(own.source.fileName) : own.source.fileName === source;
  } catch {
    return false;
  }
}

/** Where `p` will really be: the nearest existing ancestor is resolved, the missing rest is appended. Creates nothing. */
async function resolveTarget(p: string): Promise<string> {
  let dir = resolve(dirname(p));
  const rest: string[] = [];
  for (;;) {
    try {
      if (!(await stat(dir)).isDirectory()) throw new SafetyError(`${dir}: exists and is not a directory`);
      break;
    } catch (e) {
      if (e instanceof SafetyError) throw e;
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOTDIR") throw new SafetyError(`${dir}: a part of this path is not a directory`);
      if (code !== "ENOENT") throw e;
      const parent = dirname(dir);
      if (parent === dir) throw e;
      rest.unshift(basename(dir));
      dir = parent;
    }
  }
  return join(await realpath(dir), ...rest, basename(p));
}

/** Resolve every output path and check it against the inputs. Writes and creates nothing (directories are made at
 * write time). Throws SafetyError listing every problem that refuses the whole run. Two targets that resolve to
 * one path don't refuse the run: each of them is blocked, naming what would have been written there. */
export async function planOutputs(guard: Guard, targets: readonly (Target | string)[], force: boolean): Promise<Planned[]> {
  const problems: string[] = [];
  const planned: Planned[] = [];
  const seen = new Map<string, { plan: Planned; from: string }[]>();
  for (const t of targets) {
    const { path: p, kind, from, source } = typeof t === "string" ? { path: t, kind: "card" as const, from: undefined, source: undefined } : t;
    let full: string;
    try {
      full = await resolveTarget(p);
    } catch (e) {
      if (!(e instanceof SafetyError)) throw e;
      problems.push(e.message);
      planned.push({ path: p });
      continue;
    }
    const plan: Planned = { path: full };
    planned.push(plan);
    const sharing = seen.get(full) ?? [];
    sharing.push({ plan, from: from ?? p });
    seen.set(full, sharing);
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
    if (!force) {
      problems.push(`${full}: exists (use --force to replace an earlier output)`);
      continue;
    }
    if (await isEarlierOutput(full, kind, source)) plan.replaces = { dev: entry.dev, ino: entry.ino };
    else plan.blocked = `${full} exists and is not an earlier ccedit output${source === undefined ? "" : ` of ${source}`}; not replaced`;
  }
  if (problems.length) throw new SafetyError(problems.join("\n"));
  for (const [full, sharing] of seen) {
    if (sharing.length < 2) continue;
    const names = sharing.map((s) => s.from).join(", ");
    for (const { plan } of sharing) plan.blocked = `${full}: more than one output would be written here (from ${names}); none of them was written`;
  }
  return planned;
}

/** The calls writeOutput makes to put a new file into place (tests inject failures). */
export interface PlaceOps {
  link(existing: string, created: string): Promise<void>;
  copyExclusive(from: string, to: string): Promise<void>;
}

const defaultOps: PlaceOps = {
  link: (a, b) => link(a, b),
  copyExclusive: (a, b) => copyFile(a, b, constants.COPYFILE_EXCL),
};

/** link() failures that mean "this filesystem can't make hard links here", not "something is in the way". */
const NO_LINKS = new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "EXDEV", "ENOSYS", "EMLINK", "EINVAL"]);

/** Put the temp file's bytes at `full`, failing if anything is there: a hard link, or (where the filesystem has no
 * hard links) an exclusive copy. Never a write that could replace something. */
async function placeExclusive(tmp: string, full: string, ops: PlaceOps): Promise<void> {
  const appeared = () => new SafetyError(`${full}: appeared after the run was checked; not replaced`);
  try {
    await ops.link(tmp, full);
    return;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EEXIST") throw appeared();
    if (typeof code !== "string" || !NO_LINKS.has(code)) throw e;
  }
  try {
    await ops.copyExclusive(tmp, full);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EEXIST") throw appeared();
    throw new SafetyError(`${full}: not written; this filesystem supports neither hard links nor exclusive creation of a copy (${code ?? String(e)})`);
  }
}

/**
 * Write a new file at a planned path. The bytes go to an exclusive temp file beside the target first, so nothing
 * truncated ever sits under a real output name. Without a planned replacement the target must still be absent
 * (the temp file is linked into place, which fails if anything appeared). With one, the entry must still be the one
 * the plan checked, and it is replaced by rename (a link is replaced, never its target). The temp file is always removed.
 * On a filesystem without hard links the temp file is copied into place exclusively instead (COPYFILE_EXCL).
 */
export async function writeOutput(guard: Guard, plan: Planned, bytes: Uint8Array, ops: PlaceOps = defaultOps): Promise<void> {
  if (plan.blocked) throw new SafetyError(plan.blocked);
  const full = plan.path;
  const dir = dirname(full);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${basename(full)}.${randomBytes(6).toString("hex")}.tmp`);
  await writeFile(tmp, bytes, { flag: "wx" });
  try {
    const entry = await lstat(full).catch(() => undefined);
    if (!plan.replaces) {
      if (entry) throw new SafetyError(`${full}: appeared after the run was checked; not replaced`);
      await placeExclusive(tmp, full, ops);
      return;
    }
    if (!entry || entry.dev !== plan.replaces.dev || entry.ino !== plan.replaces.ino) {
      throw new SafetyError(`${full}: changed after the run was checked; not replaced`);
    }
    const hit = sameFile(guard, entry) ?? (entry.isSymbolicLink() ? sameFile(guard, await stat(full).catch(() => undefined)) : undefined);
    if (hit) throw new SafetyError(`${full}: is an input (${hit.path})`);
    await rename(tmp, full);
  } finally {
    await unlink(tmp).catch(() => undefined);
  }
}
