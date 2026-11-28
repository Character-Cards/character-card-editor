// Maps and sets keyed on names a file gives (a ZIP member's path, an asset's path), as the reference's names.ts
// (cbab27a). V8 hashes a string longer than 16,383 characters by its length alone, so in a `Map` or a `Set` such
// names of one length all share a bucket, and each lookup compares its name with all of them: 3,000 member names of
// 16,400 characters took ccedit's zip reader 5 s. A lookup alone costs as much, in a small or an empty `Set` too, and
// so does a name used as a property key (`object[name]`, `Object.hasOwn`): V8 puts the string in its table of names,
// which is keyed the same way. Comparing (`===`, `includes` on an array, sorting) does not. Here a long name is looked
// up through a key derived from it: the name is cut into pieces of `PIECE` characters, short enough to be hashed
// whole, each piece is given a number the first time it is seen, and the key is the list of the numbers. Two names
// have one key only when they are the same name, so nothing else changes: the order is the order of first insertion,
// and no name is too long.

const PIECE = 4096;

/** The keys of one map or set. */
class Keys {
  private readonly pieces = new Map<string, number>();

  /**
   * The key of a name: a short name is its own key. `add` is false for a lookup, which gives no number to a new
   * piece: a name with one is in no map, and the result is undefined.
   */
  of(name: string, add: boolean): string | undefined {
    // A key of a long name is U+0000 and digits; a short name that starts with U+0000 is given a second one.
    if (name.length <= PIECE) return name.charCodeAt(0) === 0 ? "\u0000" + name : name;
    let key = "\u0000";
    for (let at = 0; at < name.length; at += PIECE) {
      const piece = name.slice(at, at + PIECE);
      let id = this.pieces.get(piece);
      if (id === undefined) {
        if (!add) return undefined;
        id = this.pieces.size;
        this.pieces.set(piece, id);
      }
      key += id + ",";
    }
    return key;
  }
}

/** A `Map` keyed on names. Iterates as a `Map` does, in insertion order, and can stand where a ReadonlyMap is read. */
export class NameMap<V> implements ReadonlyMap<string, V> {
  private readonly derived = new Keys();
  private readonly items = new Map<string, [string, V]>();

  constructor(entries: Iterable<readonly [string, V]> = []) {
    for (const [name, value] of entries) this.set(name, value);
  }

  get size(): number {
    return this.items.size;
  }

  has(name: string): boolean {
    const k = this.derived.of(name, false);
    return k !== undefined && this.items.has(k);
  }

  get(name: string): V | undefined {
    const k = this.derived.of(name, false);
    return k === undefined ? undefined : this.items.get(k)?.[1];
  }

  set(name: string, value: V): this {
    const k = this.derived.of(name, true)!;
    const item = this.items.get(k);
    if (item === undefined) this.items.set(k, [name, value]);
    else item[1] = value; // keeps its place, as in a Map
    return this;
  }

  delete(name: string): boolean {
    const k = this.derived.of(name, false);
    return k !== undefined && this.items.delete(k);
  }

  forEach(f: (value: V, name: string, map: ReadonlyMap<string, V>) => void, thisArg?: unknown): void {
    for (const [name, value] of this.items.values()) f.call(thisArg, value, name, this);
  }

  *entries(): MapIterator<[string, V]> {
    for (const [name, value] of this.items.values()) yield [name, value];
  }

  *keys(): MapIterator<string> {
    for (const [name] of this.items.values()) yield name;
  }

  *values(): MapIterator<V> {
    for (const [, value] of this.items.values()) yield value;
  }

  [Symbol.iterator](): MapIterator<[string, V]> {
    return this.entries();
  }
}

/**
 * The entries of a caller's `Binaries.assets`, read once in order. Typed as a map; a JavaScript caller that still
 * passes an object of the old type (before phase 19) is read too, its own enumerable keys as `Object.entries` gives
 * them. A key may be any value here: the caller checks it is a string.
 */
export function assetEntries(assets: ReadonlyMap<string, unknown> | Readonly<Record<string, unknown>>): [unknown, unknown][] {
  if (typeof (assets as { [Symbol.iterator]?: unknown })[Symbol.iterator] === "function") {
    return [...(assets as Iterable<unknown>)].map((e) => Array.isArray(e) ? [e[0], e[1]] : [undefined, e]);
  }
  return Object.entries(assets);
}

/** A `Map` keyed on any value, as a `Map` keys it (SameValueZero), where a string goes through a NameMap: for a key
 * read from a file that may be a string or something else (an asset's `name`). It does not iterate. */
export class ValueMap<V> {
  private readonly strings = new NameMap<V>();
  private readonly others = new Map<unknown, V>();

  has(key: unknown): boolean {
    return typeof key === "string" ? this.strings.has(key) : this.others.has(key);
  }

  get(key: unknown): V | undefined {
    return typeof key === "string" ? this.strings.get(key) : this.others.get(key);
  }

  set(key: unknown, value: V): this {
    if (typeof key === "string") this.strings.set(key, value);
    else this.others.set(key, value);
    return this;
  }
}

/** A `Set` of names. Iterates as a `Set` does, in insertion order. */
export class NameSet {
  private readonly map = new NameMap<true>();

  constructor(names: Iterable<string> = []) {
    for (const name of names) this.add(name);
  }

  get size(): number {
    return this.map.size;
  }

  has(name: string): boolean {
    return this.map.has(name);
  }

  add(name: string): this {
    this.map.set(name, true);
    return this;
  }

  delete(name: string): boolean {
    return this.map.delete(name);
  }

  [Symbol.iterator](): IterableIterator<string> {
    return this.map.keys();
  }
}
