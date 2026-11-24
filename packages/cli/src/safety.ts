import type { Stats } from "node:fs";
import { constants } from "node:fs";
import { copyFile, link, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { isObject, unpack, type FolderFiles } from "@ccedit/core";
import { underDir } from "./inputs.ts";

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
  /** Folders read as inputs (pack): nothing may be written onto or inside them. */
  folders?: readonly Identity[];
}

/** Identify every input (files, and the folders pack reads). One that can't be examined goes to `problems` instead
 * of aborting the run. */
export async function guardInputs(inputs: readonly string[], folders: readonly string[] = []): Promise<Guard> {
  const guard: { inputs: Identity[]; problems: { path: string; message: string }[]; folders: Identity[] } = { inputs: [], problems: [], folders: [] };
  for (const [path, list] of [...inputs.map((p) => [p, guard.inputs] as const), ...folders.map((p) => [p, guard.folders] as const)]) {
    try {
      const s = await stat(path);
      list.push({ dev: s.dev, ino: s.ino, real: await realpath(path), path });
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
  /** A card or lorebook file, the report, or a card folder (phase 5 §4: never replaced when not empty; no --force).
   * Decides what counts as "an earlier ccedit output". */
  kind: "card" | "report" | "folder";
  /** What would be written here (the input, or "the report"); names both sides of a collision. */
  from?: string;
  /** Cards: the input's file name. --force replaces an existing file only when its provenance names this file. */
  source?: string;
  /** Cards from an item of a multi-item file: the item id, which the provenance must name too (phase 7 §2.4). */
  item?: string;
}

export interface Planned {
  path: string;
  /** What --force will replace: the entry's identity as the plan saw it. Absent when nothing is there. */
  replaces?: { dev: number; ino: number };
  /** Set when this one output must not be written (the rest of the run goes on). */
  blocked?: string;
}

const decoder = new TextDecoder();

/** A spec loss report written by upgrade --loss-report: a non-empty array of exactly { pointer, kind, rule } with the
 * spec's kinds and rule forms. An empty report `[]` is not one (its content can't be told apart from a user's own
 * file), but planOutputs lets --force replace a file that is exactly `[]` or `[]\n`: an empty array holds no data. */
export function isLossReport(parsed: unknown): boolean {
  return Array.isArray(parsed) && parsed.length > 0 && parsed.every((l) => {
    if (!isObject(l)) return false;
    const keys = Object.keys(l).sort();
    return keys.length === 3 && keys[0] === "kind" && keys[1] === "pointer" && keys[2] === "rule"
      && (l.kind === "dropped" || l.kind === "kept" || l.kind === "changed")
      && typeof l.rule === "string" && /^(§13\.[234]( step \d+)?|Appendix D)$/.test(l.rule)
      && typeof l.pointer === "string" && (l.pointer === "" || l.pointer.startsWith("/"));
  });
}

/** Whether the file at `path` is something an earlier run of ccedit wrote (so --force may replace it). A `source`
 * file name must be the provenance's, and then `item` (absent for a single-item file) must be its item id too; a
 * function gets the provenance's fileName and item. */
export async function isEarlierOutput(path: string, kind: "card" | "report", source?: string | ((fileName: unknown, item: unknown) => boolean), item?: string): Promise<boolean> {
  try {
    if (!(await stat(path)).isFile()) return false;
    const bytes = new Uint8Array(await readFile(path));
    if (kind === "report") {
      const text = decoder.decode(bytes);
      if (/^# ccedit (?:upgrade|export|unpack|pack) report\n/.test(text)) return true;
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return isLossReport(parsed);
      return isObject(parsed) && parsed.tool === "ccedit" && Array.isArray(parsed.items);
    }
    const doc = unpack(bytes).chosen.json;
    if (!isObject(doc) || !isObject(doc.data) || !isObject(doc.data.extensions)) return false;
    const own = doc.data.extensions.ccedit;
    if (!isObject(own) || !isObject(own.source)) return false;
    // A document made in the editor records an origin and no fileName (phase 4 §2.5): it is no input's output.
    if (typeof own.source.fileName !== "string") return false;
    if (source === undefined) return true;
    return typeof source === "function" ? source(own.source.fileName, own.source.item) : own.source.fileName === source && own.source.item === item;
  } catch {
    return false;
  }
}

/** Whether the file's bytes are exactly `[]` or `[]\n` (what an empty loss report is): any other spacing or content
 * is refused like any file that isn't an earlier output. */
async function isEmptyArrayFile(path: string): Promise<boolean> {
  try {
    const text = decoder.decode(new Uint8Array(await readFile(path)));
    return text === "[]" || text === "[]\n";
  } catch {
    return false;
  }
}

/** Where `p` will really be: the nearest existing ancestor is resolved (a ".." through a link goes where the system
 * takes it), the missing rest is appended. Creates nothing. */
async function resolveTarget(p: string): Promise<string> {
  let dir = dirname(isAbsolute(p) ? p : underDir(process.cwd(), p));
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
 * write time). Throws SafetyError listing every problem that refuses the whole run: an output that is an input, links
 * to one or holds one, or that lies inside a folder being packed or a folder this run writes. Two targets that
 * resolve to one path don't refuse the run: each of them is blocked, naming what would have been written there.
 * A folder target that is a link, not a folder, or a folder that isn't empty is blocked (--force never applies). */
export async function planOutputs(guard: Guard, targets: readonly (Target | string)[], force: boolean): Promise<Planned[]> {
  const problems: string[] = [];
  const planned: Planned[] = [];
  const seen = new Map<string, { plan: Planned; from: string }[]>();
  for (const t of targets) {
    const { path: p, kind, from, source, item } = typeof t === "string" ? { path: t, kind: "card" as const, from: undefined, source: undefined, item: undefined } : t;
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
    const packed = guard.folders?.find((f) => full === f.real || full.startsWith(f.real + sep));
    if (packed) {
      problems.push(`${full}: is inside a folder being packed (${packed.path})`);
      continue;
    }
    const entry = await lstat(full).catch(() => undefined);
    if (kind === "folder") {
      const held = guard.inputs.find((i) => i.real.startsWith(full + sep));
      if (held) {
        problems.push(`${full}: holds an input (${held.path})`);
        continue;
      }
      // A link is blocked below, but one that leads to (or into) an input's place refuses the whole run.
      const leads = entry?.isSymbolicLink() ? await realpath(full).catch(() => undefined) : undefined;
      const linked = leads === undefined ? undefined : guard.inputs.find((i) => i.real === leads || i.real.startsWith(leads + sep));
      if (linked) {
        problems.push(`${full}: is a link to a folder holding an input (${linked.path})`);
        continue;
      }
    }
    if (!entry) continue;
    if (kind === "folder") {
      if (entry.isSymbolicLink()) plan.blocked = `${full}: is a link; a folder is never written through a link`;
      else if (!entry.isDirectory()) plan.blocked = `${full}: exists and is not a folder; not replaced`;
      else if ((await readdir(full)).length) plan.blocked = `${full}: exists and is not empty; a folder is never replaced (--force does not apply)`;
      continue;
    }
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
    // An empty array (an empty loss report, or a user's own `[]`) holds no data, so replacing it loses none.
    if ((await isEarlierOutput(full, kind as "card" | "report", source, item)) || (kind === "report" && (await isEmptyArrayFile(full)))) {
      plan.replaces = { dev: entry.dev, ino: entry.ino };
    } else plan.blocked = `${full} exists and is not an earlier ccedit output${source === undefined ? "" : ` of ${source}${item === undefined ? "" : ` (item ${item})`}`}; not replaced`;
  }
  const folders = targets.flatMap((t, n) => (typeof t !== "string" && t.kind === "folder" ? [planned[n]!.path] : []));
  for (const p of planned) {
    const outer = folders.find((f) => p.path.startsWith(f + sep));
    if (outer) problems.push(`${p.path}: is inside the folder ${outer} that this run writes`);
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

/** Folder-file paths writeFolder accepts: relative POSIX, no empty, "." or ".." segment, no backslash. */
const plainRelative = (p: string) => !p.includes("\\") && p.split("/").every((s) => s !== "" && s !== "." && s !== "..");

/**
 * Write a card folder at a planned path (phase 5 §4). Every file goes into a new temporary folder beside the target
 * (exclusive creation throughout); the folder is renamed into place only when complete, and only while the target is
 * still absent or an empty folder (rename fails on a folder that isn't empty, and on a link or file). The temporary
 * folder is removed when anything fails.
 */
export async function writeFolder(plan: Planned, files: FolderFiles): Promise<void> {
  if (plan.blocked) throw new SafetyError(plan.blocked);
  const full = plan.path;
  const dir = dirname(full);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${basename(full)}.${randomBytes(6).toString("hex")}.tmp`);
  await mkdir(tmp);
  let placed = false;
  const appeared = () => new SafetyError(`${full}: appeared after the run was checked; not replaced`);
  try {
    for (const path of [...files.keys()].sort()) {
      if (!plainRelative(path)) throw new SafetyError(`${full}: ${path} is not a plain relative path; nothing was written`);
      const names = path.split("/");
      let inside = tmp;
      for (const name of names.slice(0, -1)) {
        inside = join(inside, name);
        await mkdir(inside).catch((e: NodeJS.ErrnoException) => {
          if (e.code !== "EEXIST") throw e;
        });
        // Whatever is there must be a real folder made by this run: never a file or a link put in the way.
        if (!(await lstat(inside)).isDirectory()) throw new SafetyError(`${full}: ${path} needs a folder where "${relative(tmp, inside).split(sep).join("/")}" is not one; nothing was written`);
      }
      // The lstat above and this write are not atomic. The folder has a random name inside the output directory, so
      // swapping something into the gap needs write access to that directory already; the final rename is re-checked.
      await writeFile(join(inside, names.at(-1)!), files.get(path)!, { flag: "wx" });
    }
    const entry = await lstat(full).catch(() => undefined);
    if (entry && (entry.isSymbolicLink() || !entry.isDirectory() || (await readdir(full)).length)) throw appeared();
    try {
      await rename(tmp, full);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOTEMPTY" || code === "EEXIST" || code === "ENOTDIR" || code === "EISDIR") throw appeared();
      throw e;
    }
    placed = true;
  } finally {
    if (!placed) await rm(tmp, { recursive: true, force: true });
  }
}
