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
 * Whether JSON text nests brackets deeper than the limit: a scan that skips strings and their escapes, so it decides
 * before any parse and whether or not the text is valid JSON.
 *
 * It gives the same answer as `text_too_deep` in packages/python/core/src/character_card_specs/json_util.py, whose
 * token pattern is `"(?:[^"\\]|\\.)*+"?|[\[\]{}]` (with `.` matching any character). A regular expression is not used
 * here because V8's matcher overflows on a single string of about 10 million characters. A string starts at a `"` and
 * reads characters, taking a backslash with the character after it, until an unescaped `"` closes it. A string that
 * reaches the end of the text first runs to the end, so no bracket after its opening quote counts (RESULT.kimi C7):
 * the scan stops there. Linear time. The tests hold a table of results made with the Python function.
 */
export declare function textTooDeep(text: string, max?: number): boolean;
/**
 * The most values a walk looks at while it takes its value for a tree: the items and values of every array and
 * object it enters, counted each time it enters one. A value parsed from JSON is a tree, and such a walk keeps one
 * frame for each level and nothing for each object (packages/CHOICES.md, "Card size limit"). Only a value built in
 * code can hold one array or object in two places, and a walk that knows nothing of the objects it has seen then
 * reads it once for each place: a time that doubles with each level, or the size of a large array times the number
 * of places that hold it. So a tree walk counts what it looks at and, past this number, starts again as a walk that
 * remembers each object. A card of the default size limit holds fewer values (two bytes each), so its walks never
 * remember.
 */
export declare const TREE_WALK_VISITS: number;
/**
 * Whether a value nests arrays and objects deeper than `max` levels. Iterative, so it never overflows the stack;
 * a cycle counts as too deep. It walks the value as a tree, with one frame for each level (at most `max` of them)
 * and nothing kept for each object. A value that holds an object in two places gets the same answer, since the
 * depth is that of the longest path; past TREE_WALK_VISITS the walk that remembers takes over.
 */
export declare function tooDeep(v: unknown, max?: number): boolean;
/**
 * `tooDeep` for a value that may hold one object in many places. Each array and object is read once (CHOICES.md,
 * "Shared objects"): its height, the levels from it down to the deepest thing it holds, is found when the walk
 * leaves it and kept, so one reached again adds its height to the depth it is reached at and is not walked again.
 * One reached again while the walk is still inside it is a cycle. It keeps an entry for each object and one frame
 * for each level. The walk before this one read an object again each time it met it deeper than before: a list of
 * 200,000 items held at 400 depths took 49 s (RESULT.audit7 P3).
 */
export declare function tooDeepShared(v: unknown, max?: number): boolean;
/** At most this many numbers that aren't finite are reported; past it a card is refused (CHOICES.md, "Conversion, numbers"). */
export declare const MAX_NON_FINITE = 1000;
/** At most this many characters of paths to them, in UTF-16 units: a long key repeats in every path below it. */
export declare const MAX_NON_FINITE_CHARS = 1000000;
export declare const TOO_MANY_NON_FINITE = "more than 1000 numbers that are not finite, or more than 1000000 characters of paths to them";
/**
 * The paths of the numbers in a value that aren't finite (NaN, ±Infinity: JSON `1e400` parses to Infinity). Each
 * object is walked once, so shared sub-objects (a value built in code) cost nothing more, and a shared one is
 * reported at the first path that reaches it. Iterative. The order is: the numbers directly in an array or object,
 * in its order, then what its arrays and objects hold, the last of them first.
 *
 * Returns null once more than MAX_NON_FINITE are found, or their paths hold more than MAX_NON_FINITE_CHARS
 * characters in all (each token counts its length and one): a report costs its paths' length, which a long key
 * above many of them multiplies (RESULT.audit3 B1, RESULT.audit5 F1).
 *
 * The value is first walked as a tree (`treePaths`), which keeps a frame for each level and nothing for each object.
 * Where that walk can't tell that its answer is the one above, the walk that remembers each object (`sharedPaths`)
 * gives it.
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
 * left out of an object. Iterative: deep nesting doesn't overflow the stack (callers check `tooDeep` first), and the
 * stack holds one frame for each level, not one for each array or object still to copy. A copied array is made at
 * its length and filled by index: one grown by `push` keeps room for 17 items, which is 150 bytes for an array of one.
 */
export declare function clone<T>(v: T): T;
/** Deep equality of JSON values; key order doesn't count. Iterative, like `clone`, with one frame for each level. */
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
