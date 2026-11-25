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
