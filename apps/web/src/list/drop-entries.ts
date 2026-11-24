/** §3: the files of a drop that holds folders, through the read-only drop entries API (webkitGetAsEntry and directory
 * readers). Nothing here can write: entries are only read. */

export interface FolderFile { path: string; file: File }
export interface FolderFailure { fileName: string; reason: string }

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Every entry of a directory: readEntries hands them out a few at a time until it gives an empty list. */
function readAll(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const reader = dir.createReader();
    const all: FileSystemEntry[] = [];
    const next = () => reader.readEntries((part) => {
      if (part.length === 0) resolve(all);
      else { all.push(...part); next(); }
    }, reject);
    next();
  });
}

const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((resolve, reject) => entry.file(resolve, reject));

/** What a walk reports and obeys: `onFile` gets the number of files read so far; once `cancelled()` is true the walk
 * reads no further entry. */
export interface WalkHooks { onFile?: ((count: number) => void) | undefined; cancelled?: (() => boolean) | undefined }

async function walk(entry: FileSystemEntry, out: { files: FolderFile[]; failed: FolderFailure[] }, hooks: WalkHooks): Promise<void> {
  if (hooks.cancelled?.()) return;
  const path = entry.fullPath.replace(/^\/+/, "") || entry.name;
  if (entry.isDirectory) {
    let children: FileSystemEntry[];
    try {
      children = await readAll(entry as FileSystemDirectoryEntry);
    } catch (e) {
      out.failed.push({ fileName: path, reason: `the folder couldn't be read: ${message(e)}` });
      return;
    }
    for (const child of children) await walk(child, out, hooks);
  } else if (entry.isFile) {
    try {
      out.files.push({ path, file: await fileOf(entry as FileSystemFileEntry) });
      hooks.onFile?.(out.files.length);
    } catch (e) {
      out.failed.push({ fileName: path, reason: `it couldn't be read: ${message(e)}` });
    }
  }
}

/** The dropped items as entries, taken while the drop event lasts (the list is emptied after it). */
export function dropEntries(items: DataTransferItemList | undefined): { entry: FileSystemEntry | null; name: string }[] | undefined {
  const list = [...(items ?? [])].filter((i) => i.kind === "file");
  if (list.length === 0 || list.some((i) => typeof i.webkitGetAsEntry !== "function")) return undefined;
  return list.map((i) => ({ entry: i.webkitGetAsEntry(), name: i.getAsFile()?.name ?? "A dropped item" }));
}

/** Walk the dropped entries (folders at any depth); an item with no entry is "not a file or folder this browser can read".
 * `hooks` report progress and let the caller stop the walk (what was read so far is returned). */
export async function readDropped(entries: readonly { entry: FileSystemEntry | null; name: string }[], hooks: WalkHooks = {}): Promise<{ files: FolderFile[]; failed: FolderFailure[] }> {
  const out = { files: [] as FolderFile[], failed: [] as FolderFailure[] };
  for (const { entry, name } of entries) {
    if (hooks.cancelled?.()) break;
    if (entry === null) out.failed.push({ fileName: name, reason: "not a file or folder this browser can read" });
    else await walk(entry, out, hooks);
  }
  return out;
}
