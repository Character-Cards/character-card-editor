/**
 * Copied from packages/ts/core/src/json.ts (not part of the core's public API), unchanged in behaviour.
 */
/** Small helpers for JSON values, used by the converters. */
export const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
/** Sets an own property, `__proto__` included (JSON.parse makes it an ordinary key). */
export function setKey(o, k, v) {
    if (k === "__proto__")
        Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
    else
        o[k] = v;
}
export const hasKey = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/**
 * The deepest nesting the library takes (§4.4 lets a reader refuse "JSON nested too deeply"). The card object
 * itself is level 1; each array or object inside it adds one.
 */
export const MAX_DEPTH = 1000;
export const TOO_DEEP = `nested deeper than ${MAX_DEPTH} levels`;
/**
 * Whether a value nests arrays and objects deeper than `max` levels. Iterative, so it never overflows the stack;
 * a cycle counts as too deep. A value reached again is walked again only when reached deeper than before, so
 * shared sub-objects cost no more than `max` visits each.
 */
export function tooDeep(v, max = MAX_DEPTH) {
    if (typeof v !== "object" || v === null)
        return false;
    const seen = new Map();
    const stack = [[v, 1]];
    while (stack.length > 0) {
        const [x, d] = stack.pop();
        if (d > max)
            return true;
        if ((seen.get(x) ?? 0) >= d)
            continue;
        seen.set(x, d);
        for (const c of Array.isArray(x) ? x : Object.values(x)) {
            if (typeof c === "object" && c !== null)
                stack.push([c, d + 1]);
        }
    }
    return false;
}
const skipped = (x) => x === undefined || typeof x === "function";
/**
 * The paths of the numbers in a value that aren't finite (NaN, ±Infinity: JSON `1e400` parses to Infinity). Only
 * objects and arrays are kept on the stack, each with a link to its parent, and a path is built only for a number
 * that is found: memory follows the value's size, not its size times its depth. Each object is walked once, so
 * shared sub-objects (a value built in code) cost nothing more, and a shared one is reported at the first path that
 * reaches it. Iterative.
 */
/** At most this many numbers that aren't finite are reported; past it a card is refused (CHOICES.md, "Conversion, numbers"). */
export const MAX_NON_FINITE = 1000;
/** At most this many characters of paths to them, in UTF-16 units: a long key repeats in every path below it. */
export const MAX_NON_FINITE_CHARS = 1_000_000;
export const TOO_MANY_NON_FINITE = `more than ${MAX_NON_FINITE} numbers that are not finite, or more than ${MAX_NON_FINITE_CHARS} characters of paths to them`;
/**
 * Returns null, and stops walking, once more than MAX_NON_FINITE are found, or their paths hold more than
 * MAX_NON_FINITE_CHARS characters in all (each token counts its length and one): a report costs its paths' length,
 * which a long key above many of them multiplies (RESULT.audit3 B1, RESULT.audit5 F1).
 */
export function nonFinitePaths(v) {
    const bad = (y) => typeof y === "number" && !Number.isFinite(y);
    if (bad(v))
        return [[]];
    if (typeof v !== "object" || v === null)
        return [];
    const nodes = [{ parent: -1, key: "", chars: 0 }];
    let chars = 0;
    const pathOf = (node, last) => {
        const out = [last];
        for (let n = node; n > 0; n = nodes[n].parent)
            out.push(nodes[n].key);
        return out.reverse();
    };
    const found = [];
    const seen = new Set([v]);
    const stack = [[v, 0]];
    while (stack.length > 0) {
        const [x, node] = stack.pop();
        let over = false;
        const visit = (key, y) => {
            if (over)
                return;
            if (bad(y)) {
                chars += nodes[node].chars + String(key).length + 1;
                if (found.length >= MAX_NON_FINITE || chars > MAX_NON_FINITE_CHARS)
                    over = true;
                else
                    found.push(pathOf(node, key));
            }
            else if (typeof y === "object" && y !== null && !seen.has(y)) {
                seen.add(y);
                nodes.push({ parent: node, key, chars: nodes[node].chars + String(key).length + 1 });
                stack.push([y, nodes.length - 1]);
            }
        };
        if (Array.isArray(x))
            x.forEach((y, i) => visit(i, y));
        else if (isObject(x))
            for (const k of Object.keys(x))
                visit(k, x[k]);
        if (over)
            return null;
    }
    return found;
}
/**
 * The value with each number that isn't finite read as `null`, and the path of each (packages/CHOICES.md,
 * "Conversion, numbers"). A converter reads the result, where such a number is absent, as `null` is, and reports
 * each path. A value with no such number is returned as it is, not copied; otherwise a copy is changed.
 */
export function finiteCopy(v) {
    const first = nonFinitePaths(v);
    if (first === null)
        return null; // more than MAX_NON_FINITE: the caller refuses the value
    if (first.length === 0)
        return { value: v, at: [] };
    if (typeof v === "number")
        return { value: null, at: [[]] };
    // The copy is a tree (shared sub-objects become copies), so it is walked again to find every place.
    const value = clone(v);
    const at = nonFinitePaths(value);
    if (at === null)
        return null;
    for (const path of at) {
        let x = value;
        for (const k of path.slice(0, -1))
            x = x[k];
        x[path[path.length - 1]] = null;
    }
    return { value, at };
}
/**
 * A deep copy of a JSON value. Values JSON has no form for (functions, undefined) become `null` in an array and are
 * left out of an object. Iterative: deep nesting doesn't overflow the stack (callers check `tooDeep` first).
 */
export function clone(v) {
    const shell = (x) => (Array.isArray(x) ? [] : isObject(x) ? {} : x);
    const root = shell(v);
    const stack = [[v, root]];
    while (stack.length > 0) {
        const [src, dst] = stack.pop();
        if (Array.isArray(src)) {
            const out = dst;
            for (const x of src) {
                const c = skipped(x) ? null : shell(x);
                out.push(c);
                if (c !== x)
                    stack.push([x, c]);
            }
        }
        else if (isObject(src)) {
            for (const [k, x] of Object.entries(src)) {
                if (skipped(x))
                    continue;
                const c = shell(x);
                setKey(dst, k, c);
                if (c !== x)
                    stack.push([x, c]);
            }
        }
    }
    return root;
}
/** Deep equality of JSON values; key order doesn't count. Iterative, like `clone`. */
export function deepEqual(a, b) {
    const stack = [[a, b]];
    while (stack.length > 0) {
        const [x, y] = stack.pop();
        if (x === y)
            continue;
        if (Array.isArray(x) && Array.isArray(y)) {
            if (x.length !== y.length)
                return false;
            for (let i = 0; i < x.length; i++)
                stack.push([x[i], y[i]]);
        }
        else if (isObject(x) && isObject(y)) {
            const kx = Object.keys(x), ky = Object.keys(y);
            if (kx.length !== ky.length)
                return false;
            for (const k of kx) {
                if (!hasKey(y, k))
                    return false;
                stack.push([x[k], y[k]]);
            }
        }
        else {
            return false;
        }
    }
    return true;
}
/**
 * Decodes UTF-8 leniently (packages/CHOICES.md, "JSON bytes"): each maximal invalid sequence becomes one U+FFFD and `replaced` says so.
 * The decoder keeps a byte order mark, so that `stripBom` removes exactly one and a second stays text.
 */
export function decodeLenient(bytes) {
    try {
        return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), replaced: false };
    }
    catch {
        return { text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes), replaced: true };
    }
}
/** Removes exactly one U+FEFF at the start of a text ("Byte order mark"). */
export const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
/**
 * The text of a caught value, for an error message. Never throws: reading `message`, or turning a thrown value into a
 * string, can itself throw (a getter, a Proxy, a `toString` that throws; RESULT.audit3 B17).
 */
export function errorText(e, fallback = "unknown error") {
    try {
        const m = e instanceof Error ? e.message : String(e);
        return typeof m === "string" ? m : fallback;
    }
    catch {
        return fallback;
    }
}
