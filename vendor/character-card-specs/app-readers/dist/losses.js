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
    return codePointAround(a, i) - codePointAround(b, i);
}
/** The code point the unit at `i` belongs to: a pair's code point for either half of a pair, else the unit. */
function codePointAround(s, i) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        const d = s.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff)
            return 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
    }
    if (c >= 0xdc00 && c <= 0xdfff && i > 0) {
        const h = s.charCodeAt(i - 1);
        if (h >= 0xd800 && h <= 0xdbff)
            return 0x10000 + ((h - 0xd800) << 10) + (c - 0xdc00);
    }
    return c;
}
/**
 * The loss report of a conversion (fixtures/README.md, "Conversion cases"): items of exactly
 * `{pointer, kind, rule}`, with pointers into the input card, sorted by pointer.
 */
export class Losses {
    items = new Map();
    /** `pointer` is a JSON Pointer already escaped, or a path of tokens to escape. */
    add(pointer, kind, rule) {
        const p = typeof pointer === "string" ? pointer : pointerOf(pointer);
        this.items.set(JSON.stringify([p, kind, rule]), { pointer: p, kind, rule });
    }
    /** Adds every item of an earlier report (as from `toV3`). */
    addAll(losses) {
        for (const l of losses)
            this.add(l.pointer, l.kind, l.rule);
    }
    sorted() {
        return [...this.items.values()].sort((a, b) => compareCodePoints(a.pointer, b.pointer) || compareCodePoints(a.kind, b.kind) || compareCodePoints(a.rule, b.rule));
    }
}
