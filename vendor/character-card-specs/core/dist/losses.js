/** RFC 6901: `~` is written `~0` and `/` is written `~1` in each token. */
export function pointerOf(path) {
    return path.map(t => "/" + String(t).replace(/~/g, "~0").replace(/\//g, "~1")).join("");
}
/**
 * Compares by Unicode code point, as the fixture checker (Python) sorts strings. Walks UTF-16 units and reads code
 * points only where the two first differ, so a comparison costs the common prefix, not two arrays of the strings
 * (RESULT.audit5 F1). A lone surrogate is its own code point, as in Python.
 */
export function compareCodePoints(a, b) {
    const n = Math.min(a.length, b.length);
    let i = 0;
    while (i < n && a.charCodeAt(i) === b.charCodeAt(i))
        i++;
    if (i === n)
        return a.length - b.length;
    // A high surrogate just before the first difference starts a code point in both strings (a pair, or a lone
    // surrogate): compare from it, so a lone one is not read as half of the other string's pair.
    const h = i > 0 ? a.charCodeAt(i - 1) : 0;
    if (h >= 0xd800 && h <= 0xdbff) {
        const p = a.codePointAt(i - 1), q = b.codePointAt(i - 1);
        if (p !== q)
            return p - q;
    }
    return a.codePointAt(i) - b.codePointAt(i);
}
/**
 * The most items a loss report holds, and the most UTF-16 units its pointers hold in all (CHOICES.md, "Loss reports").
 * A pointer repeats every token above it, and the author picks them (an entry's key, a folder's name, a locale tag),
 * so a report's size doesn't follow the input's: 216 KB gave 2.4 G characters of pointers (RESULT.audit6 H1).
 */
export const MAX_LOSSES = 1_000_000;
export const MAX_LOSS_POINTER_CHARS = 16_000_000;
export const TOO_MANY_LOSSES = `more than ${MAX_LOSSES} losses, or more than ${MAX_LOSS_POINTER_CHARS} characters of loss pointers`;
/** Thrown by `Losses.add` past the budget. Each never-throw function turns it into a result with this `error`. */
export class TooManyLossesError extends Error {
    constructor() {
        super(TOO_MANY_LOSSES);
        this.name = "TooManyLossesError";
    }
}
/**
 * Whether a caught value is a `TooManyLossesError`. Never throws: `instanceof` reads the thrown value's prototype,
 * which throws for a revoked Proxy (RESULT.audit7 V6).
 */
export function isTooManyLosses(e) {
    try {
        return e instanceof TooManyLossesError;
    }
    catch {
        return false;
    }
}
/**
 * Refuses a report that is to get `n` items of its own, each at a different pointer, when `n` alone is more than a
 * report holds: `add` would throw at the last of them, after the others were built (RESULT.audit7 P4).
 */
export function refuseLosses(n) {
    if (n > MAX_LOSSES)
        throw new TooManyLossesError();
}
/** The report's order: by pointer, then kind, then rule, each by code point. */
const reportOrder = (a, b) => compareCodePoints(a.pointer, b.pointer) || compareCodePoints(a.kind, b.kind) || compareCodePoints(a.rule, b.rule);
const unitOrder = (a, b) => (a === b ? 0 : a < b ? -1 : 1);
/**
 * The order of the runs below, which only has to tell items apart: by the pointer's length first, then by UTF-16
 * unit, which the engine compares itself. Pointers that share a long start cost far less so than by code point.
 */
const order = (a, b) => a.pointer.length - b.pointer.length || unitOrder(a.pointer, b.pointer) || unitOrder(a.kind, b.kind) || unitOrder(a.rule, b.rule);
/** Whether a sorted run holds the item (a binary search). */
function holds(run, item) {
    let lo = 0, hi = run.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const c = order(run[mid], item);
        if (c === 0)
            return true;
        if (c < 0)
            lo = mid + 1;
        else
            hi = mid;
    }
    return false;
}
/** Merges two sorted runs that share no item. */
function merge(a, b) {
    const out = [];
    let i = 0, j = 0;
    while (i < a.length && j < b.length)
        out.push(order(a[i], b[j]) <= 0 ? a[i++] : b[j++]);
    while (i < a.length)
        out.push(a[i++]);
    while (j < b.length)
        out.push(b[j++]);
    return out;
}
/**
 * The loss report of a conversion (fixtures/README.md, "Conversion cases"): items of exactly
 * `{pointer, kind, rule}`, with pointers into the input card, sorted by pointer. It holds each item once, and at most
 * `MAX_LOSSES` items and `MAX_LOSS_POINTER_CHARS` UTF-16 units of pointers: `add` throws `TooManyLossesError` past
 * either.
 */
export class Losses {
    // No Map keyed on the pointer's text: V8 hashes a string past 16,383 characters by its length alone, so such keys
    // of one length all collide, and each `add` compared its key against the rest (RESULT.audit6 H1). The items are
    // kept in sorted runs instead, each longer than the next: a new item is a run of one, and a run merges into the
    // one before it that isn't longer. So there are at most 20 runs, and an `add` costs a binary search in each.
    // `sorted` puts them in the report's order.
    runs = [];
    count = 0;
    chars = 0;
    /** `pointer` is a JSON Pointer already escaped, or a path of tokens to escape. */
    add(pointer, kind, rule) {
        const p = typeof pointer === "string" ? pointer : pointerOf(pointer);
        // Before the searches, which read the pointer: one this long is in no run.
        if (p.length > MAX_LOSS_POINTER_CHARS)
            throw new TooManyLossesError();
        const item = { pointer: p, kind, rule };
        for (const run of this.runs)
            if (holds(run, item))
                return;
        if (this.count + 1 > MAX_LOSSES || this.chars + p.length > MAX_LOSS_POINTER_CHARS)
            throw new TooManyLossesError();
        this.count++;
        this.chars += p.length;
        let run = [item];
        while (this.runs.length > 0 && this.runs[this.runs.length - 1].length <= run.length)
            run = merge(this.runs.pop(), run);
        this.runs.push(run);
    }
    /** Adds every item of an earlier report (as from `toV3`). */
    addAll(losses) {
        for (const l of losses)
            this.add(l.pointer, l.kind, l.rule);
    }
    sorted() {
        return this.runs.flat().sort(reportOrder);
    }
}
