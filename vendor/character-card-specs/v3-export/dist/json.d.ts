/**
 * Copied from packages/ts/core/src/json.ts (not part of the core's public API), unchanged in behaviour.
 */
/** Small helpers for JSON values, used by the converters. */
export type Obj = Record<string, unknown>;
export declare const isObject: (v: unknown) => v is Obj;
/** Sets an own property, `__proto__` included (JSON.parse makes it an ordinary key). */
export declare function setKey(o: Obj, k: string, v: unknown): void;
export declare const hasKey: (o: object, k: string) => boolean;
/**
 * The deepest nesting the library takes (§4.4 lets a reader refuse "JSON nested too deeply"). The card object
 * itself is level 1; each array or object inside it adds one.
 */
export declare const MAX_DEPTH = 1000;
export declare const TOO_DEEP = "nested deeper than 1000 levels";
/**
 * Whether a value nests arrays and objects deeper than `max` levels. Iterative, so it never overflows the stack;
 * a cycle counts as too deep. A value reached again is walked again only when reached deeper than before, so
 * shared sub-objects cost no more than `max` visits each.
 */
export declare function tooDeep(v: unknown, max?: number): boolean;
/**
 * The paths of the numbers in a value that aren't finite (NaN, ±Infinity: JSON `1e400` parses to Infinity). Only
 * objects and arrays are kept on the stack, each with a link to its parent, and a path is built only for a number
 * that is found: memory follows the value's size, not its size times its depth. Each object is walked once, so
 * shared sub-objects (a value built in code) cost nothing more, and a shared one is reported at the first path that
 * reaches it. Iterative.
 */
/** At most this many numbers that aren't finite are reported; past it a card is refused (CHOICES.md, "Conversion, numbers"). */
export declare const MAX_NON_FINITE = 1000;
/** At most this many characters of paths to them, in UTF-16 units: a long key repeats in every path below it. */
export declare const MAX_NON_FINITE_CHARS = 1000000;
export declare const TOO_MANY_NON_FINITE = "more than 1000 numbers that are not finite, or more than 1000000 characters of paths to them";
/**
 * Returns null, and stops walking, once more than MAX_NON_FINITE are found, or their paths hold more than
 * MAX_NON_FINITE_CHARS characters in all (each token counts its length and one): a report costs its paths' length,
 * which a long key above many of them multiplies (RESULT.audit3 B1, RESULT.audit5 F1).
 */
export declare function nonFinitePaths(v: unknown): (string | number)[][] | null;
/**
 * The value with each number that isn't finite read as `null`, and the path of each (packages/CHOICES.md,
 * "Conversion, numbers"). A converter reads the result, where such a number is absent, as `null` is, and reports
 * each path. A value with no such number is returned as it is, not copied; otherwise a copy is changed.
 */
export declare function finiteCopy<T>(v: T): {
    value: T;
    at: (string | number)[][];
} | null;
/**
 * A deep copy of a JSON value. Values JSON has no form for (functions, undefined) become `null` in an array and are
 * left out of an object. Iterative: deep nesting doesn't overflow the stack (callers check `tooDeep` first).
 */
export declare function clone<T>(v: T): T;
/** Deep equality of JSON values; key order doesn't count. Iterative, like `clone`. */
export declare function deepEqual(a: unknown, b: unknown): boolean;
/**
 * Decodes UTF-8 leniently (packages/CHOICES.md, "JSON bytes"): each maximal invalid sequence becomes one U+FFFD and `replaced` says so.
 * The decoder keeps a byte order mark, so that `stripBom` removes exactly one and a second stays text.
 */
export declare function decodeLenient(bytes: Uint8Array): {
    text: string;
    replaced: boolean;
};
/** Removes exactly one U+FEFF at the start of a text ("Byte order mark"). */
export declare const stripBom: (text: string) => string;
/**
 * The text of a caught value, for an error message. Never throws: reading `message`, or turning a thrown value into a
 * string, can itself throw (a getter, a Proxy, a `toString` that throws; RESULT.audit3 B17).
 */
export declare function errorText(e: unknown, fallback?: string): string;
