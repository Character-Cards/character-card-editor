/**
 * Copied from packages/ts/core/src/names.ts (not part of the core's public API), unchanged in behaviour.
 */
// Maps and sets keyed on names a file gives (a ZIP entry's path, an asset's path). V8 hashes a string longer than
// 16,383 characters by its length alone, so in a `Map` or a `Set` such names of one length all share a bucket, and
// each lookup compares its name with all of them: 4,000 names of 16,400 characters took `detect` 8 s (RESULT.audit6
// review R4). A lookup alone costs as much, in a small or an empty `Set` too, and so does a name used as a property
// key (`object[name]`, `Object.hasOwn`): V8 puts the string in its table of names, which is keyed the same way.
// Comparing (`===`, `includes` on an array, sorting) does not. Here a long name is looked up through a key derived
// from it: the name is cut into pieces of `PIECE`
// characters, short enough to be hashed whole, each piece is given a number the first time it is seen, and the key is
// the list of the numbers. Two names have one key only when they are the same name, so nothing else changes: the
// order is the order of first insertion, and no name is too long.
const PIECE = 4096;
/** The keys of one map or set. */
class Keys {
    pieces = new Map();
    /**
     * The key of a name: a short name is its own key. `add` is false for a lookup, which gives no number to a new
     * piece: a name with one is in no map, and the result is undefined.
     */
    of(name, add) {
        // A key of a long name is U+0000 and digits; a short name that starts with U+0000 is given a second one.
        if (name.length <= PIECE)
            return name.charCodeAt(0) === 0 ? "\u0000" + name : name;
        let key = "\u0000";
        for (let at = 0; at < name.length; at += PIECE) {
            const piece = name.slice(at, at + PIECE);
            let id = this.pieces.get(piece);
            if (id === undefined) {
                if (!add)
                    return undefined;
                id = this.pieces.size;
                this.pieces.set(piece, id);
            }
            key += id + ",";
        }
        return key;
    }
}
/** A `Map` keyed on names, with the methods the packages use. Iterates as a `Map` does, in insertion order. */
export class NameMap {
    derived = new Keys();
    items = new Map();
    constructor(entries = []) {
        for (const [name, value] of entries)
            this.set(name, value);
    }
    get size() { return this.items.size; }
    has(name) {
        const k = this.derived.of(name, false);
        return k !== undefined && this.items.has(k);
    }
    get(name) {
        const k = this.derived.of(name, false);
        return k === undefined ? undefined : this.items.get(k)?.[1];
    }
    set(name, value) {
        const k = this.derived.of(name, true);
        const item = this.items.get(k);
        if (item === undefined)
            this.items.set(k, [name, value]);
        else
            item[1] = value; // keeps its place, as in a Map
        return this;
    }
    delete(name) {
        const k = this.derived.of(name, false);
        return k !== undefined && this.items.delete(k);
    }
    *entries() {
        for (const [name, value] of this.items.values())
            yield [name, value];
    }
    *keys() {
        for (const [name] of this.items.values())
            yield name;
    }
    *values() {
        for (const [, value] of this.items.values())
            yield value;
    }
    [Symbol.iterator]() { return this.entries(); }
}
/** A `Set` of names, with the methods the packages use. Iterates as a `Set` does, in insertion order. */
export class NameSet {
    map = new NameMap();
    constructor(names = []) {
        for (const name of names)
            this.add(name);
    }
    get size() { return this.map.size; }
    has(name) { return this.map.has(name); }
    add(name) { this.map.set(name, true); return this; }
    [Symbol.iterator]() { return this.map.keys(); }
}
