import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { extname, join } from "node:path";

export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx"]);

/** Files as given; a directory's card files (sorted; subdirectories only when recursive); each real file once. */
export async function expandInputs(paths: readonly string[], recursive: boolean): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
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
      if (e.isDirectory()) {
        if (recursive) await walk(p);
      } else if (e.isFile() && CARD_EXTENSIONS.has(extname(e.name).toLowerCase())) await add(p);
    }
  };
  for (const p of paths) {
    if ((await stat(p)).isDirectory()) await walk(p);
    else await add(p);
  }
  return out;
}

/** A file's bytes as a plain Uint8Array (not a Buffer, whose slice() shares memory). Read only. */
export async function readBytes(path: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path));
}
