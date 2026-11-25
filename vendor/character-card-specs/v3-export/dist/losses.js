/** RFC 6901: `~` is written `~0` and `/` is written `~1` in each token. */
export function pointerOf(path) {
    return path.map(t => "/" + String(t).replace(/~/g, "~0").replace(/\//g, "~1")).join("");
}
/** Compares by Unicode code point, as the fixture checker (Python) sorts strings. */
function compareCodePoints(a, b) {
    const x = Array.from(a), y = Array.from(b);
    const n = Math.min(x.length, y.length);
    for (let i = 0; i < n; i++) {
        const p = x[i].codePointAt(0), q = y[i].codePointAt(0);
        if (p !== q)
            return p - q;
    }
    return x.length - y.length;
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
