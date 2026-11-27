/**
 * Copied from packages/ts/core/src/names.ts (not part of the core's public API), unchanged in behaviour.
 */
/** A `Map` keyed on names, with the methods the packages use. Iterates as a `Map` does, in insertion order. */
export declare class NameMap<V> {
    private readonly derived;
    private readonly items;
    constructor(entries?: Iterable<readonly [string, V]>);
    get size(): number;
    has(name: string): boolean;
    get(name: string): V | undefined;
    set(name: string, value: V): this;
    delete(name: string): boolean;
    entries(): IterableIterator<[string, V]>;
    keys(): IterableIterator<string>;
    values(): IterableIterator<V>;
    [Symbol.iterator](): IterableIterator<[string, V]>;
}
/** A `Set` of names, with the methods the packages use. Iterates as a `Set` does, in insertion order. */
export declare class NameSet {
    private readonly map;
    constructor(names?: Iterable<string>);
    get size(): number;
    has(name: string): boolean;
    add(name: string): this;
    [Symbol.iterator](): IterableIterator<string>;
}
