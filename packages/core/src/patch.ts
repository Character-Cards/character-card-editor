import { clone, isObject, type Json } from "./json.ts";

/** RFC 6902 subset. `remove` of a missing key is a no-op (a deviation, so candidates can restore "absent"). */
export type PatchOp = { op: "add" | "replace"; path: string; value: Json } | { op: "remove"; path: string };

export class PatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PatchError";
  }
}

/** RFC 6901: build a pointer from segments. */
export const pointer = (...segments: (string | number)[]): string =>
  segments.map((s) => "/" + String(s).replace(/~/g, "~0").replace(/\//g, "~1")).join("");

export function parsePointer(path: string): string[] {
  if (path === "") return [];
  if (!path.startsWith("/")) throw new PatchError(`Not a JSON Pointer: ${path}`);
  return path.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function getAt(doc: Json, path: string): Json | undefined {
  let cur: Json | undefined = doc;
  for (const seg of parsePointer(path)) {
    if (Array.isArray(cur)) cur = cur[Number(seg)];
    else if (isObject(cur)) cur = Object.hasOwn(cur, seg) ? cur[seg] : undefined;
    else return undefined;
  }
  return cur;
}

/** A patch op that makes `path` hold `value`, or removes it when `value` is undefined. */
export const setOrRemove = (path: string, value: Json | undefined): PatchOp =>
  value === undefined ? { op: "remove", path } : { op: "add", path, value };

export function applyPatch<T extends Json>(doc: T, ops: readonly PatchOp[]): T {
  const out = clone(doc);
  for (const op of ops) {
    const segs = parsePointer(op.path);
    const last = segs.pop();
    if (last === undefined) throw new PatchError("A patch cannot replace the whole document");
    let parent: Json | undefined = out;
    for (const seg of segs) {
      if (Array.isArray(parent)) parent = parent[Number(seg)];
      else if (isObject(parent) && Object.hasOwn(parent, seg)) parent = parent[seg];
      else parent = undefined;
    }
    if (last === "__proto__" && op.op !== "remove") throw new PatchError(`Refusing to set __proto__ in ${op.path}`);
    if (Array.isArray(parent)) {
      const index = last === "-" ? parent.length : Number(last);
      if (!Number.isInteger(index) || index < 0 || index > parent.length) throw new PatchError(`Bad index in ${op.path}`);
      if (op.op === "add") parent.splice(index, 0, op.value);
      else if (op.op === "replace") {
        if (index >= parent.length) throw new PatchError(`${op.path} does not exist`);
        parent[index] = op.value;
      } else if (index < parent.length) parent.splice(index, 1);
    } else if (isObject(parent)) {
      if (op.op === "replace" && !Object.hasOwn(parent, last)) throw new PatchError(`${op.path} does not exist`);
      if (op.op === "remove") delete parent[last];
      else parent[last] = op.value;
    } else {
      throw new PatchError(`The parent of ${op.path} does not exist`);
    }
  }
  return out;
}
