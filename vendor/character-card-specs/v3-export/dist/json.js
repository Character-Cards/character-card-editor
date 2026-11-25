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
