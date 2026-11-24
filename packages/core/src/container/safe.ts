import { unzipSync } from "fflate";
import { ReadError } from "../errors.ts";

/** JSON nested deeper than this is refused when a file is read: the later steps recurse over it. */
export const MAX_JSON_DEPTH = 1000;

/** Throws ReadError("bad-json") when `value` is nested deeper than MAX_JSON_DEPTH levels. Iterative, so a very deep
 * value can't overflow the stack here. */
export function checkDepth<T>(value: T): T {
  const stack: [unknown, number][] = [[value, 1]];
  while (stack.length) {
    const [v, depth] = stack.pop()!;
    if (typeof v !== "object" || v === null) continue;
    if (depth > MAX_JSON_DEPTH) throw new ReadError("bad-json", `The file's JSON is nested deeper than ${MAX_JSON_DEPTH} levels.`);
    for (const child of Object.values(v)) if (typeof child === "object" && child !== null) stack.push([child, depth + 1]);
  }
  return value;
}

/** A zip's members by path, in archive order, refusing an archive that expands beyond `maxExpanded` (§4.4), one
 * that repeats a member name, and one with a member named `__proto__` (fflate would drop either silently). */
export function unzipMembers(bytes: Uint8Array, maxExpanded: number, onError: () => ReadError = badZip): Map<string, Uint8Array> {
  let files: Record<string, Uint8Array>;
  let expanded = 0;
  const names = new Set<string>();
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        expanded += f.originalSize;
        if (expanded > maxExpanded) throw new ReadError("too-large", "The archive expands to more than the limit.");
        if (f.name === "__proto__" || names.has(f.name)) {
          throw new ReadError("bad-zip", `The archive has ${f.name === "__proto__" ? "a member named" : "more than one member named"} "${f.name}", which can't be read without losing a file.`);
        }
        names.add(f.name);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ReadError) throw e;
    throw onError();
  }
  return new Map(Object.entries(files));
}

const badZip = (): ReadError => new ReadError("bad-zip", "The file is not a readable CHARX (zip) archive.");
