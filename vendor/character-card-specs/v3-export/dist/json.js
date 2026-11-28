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
export function textTooDeep(text, max = MAX_DEPTH) {
    const n = text.length;
    let d = 0, i = 0;
    while (i < n) {
        const c = text.charCodeAt(i);
        if (c === 0x22) { // "
            let k = i + 1;
            while (k < n) {
                const ch = text.charCodeAt(k);
                if (ch === 0x5c)
                    k += 2; // a backslash and the character after it (at the end, k passes n: unterminated)
                else if (ch === 0x22)
                    break;
                else
                    k++;
            }
            if (k >= n)
                return false; // unterminated: the rest of the text is the string
            i = k + 1;
            continue;
        }
        else if (c === 0x5b || c === 0x7b) { // [ {
            if (++d > max)
                return true;
        }
        else if (c === 0x5d || c === 0x7d) { // ] }
            d--;
        }
        i++;
    }
    return false;
}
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
export const TREE_WALK_VISITS = 2 ** 22;
const isNested = (c) => typeof c === "object" && c !== null;
const children = (x) => (Array.isArray(x) ? x : Object.values(x));
/**
 * Whether a value nests arrays and objects deeper than `max` levels. Iterative, so it never overflows the stack;
 * a cycle counts as too deep. It walks the value as a tree, with one frame for each level (at most `max` of them)
 * and nothing kept for each object. A value that holds an object in two places gets the same answer, since the
 * depth is that of the longest path; past TREE_WALK_VISITS the walk that remembers takes over.
 */
export function tooDeep(v, max = MAX_DEPTH) {
    if (!isNested(v))
        return false;
    if (1 > max)
        return true;
    const lists = [children(v)];
    const at = [0];
    let looked = lists[0].length;
    if (looked > TREE_WALK_VISITS)
        return tooDeepShared(v, max);
    while (lists.length > 0) {
        const top = lists.length - 1, list = lists[top], n = list.length;
        let i = at[top], child;
        while (i < n) {
            const c = list[i++];
            if (isNested(c)) {
                child = c;
                break;
            }
        }
        if (child === undefined) {
            lists.pop();
            at.pop();
            continue;
        }
        at[top] = i;
        if (lists.length + 1 > max)
            return true; // the child's level
        const inside = children(child);
        if (inside.length === 0)
            continue;
        if ((looked += inside.length) > TREE_WALK_VISITS)
            return tooDeepShared(v, max);
        lists.push(inside);
        at.push(0);
    }
    return false;
}
/**
 * `tooDeep` for a value that may hold one object in many places. Each array and object is read once (CHOICES.md,
 * "Shared objects"): its height, the levels from it down to the deepest thing it holds, is found when the walk
 * leaves it and kept, so one reached again adds its height to the depth it is reached at and is not walked again.
 * One reached again while the walk is still inside it is a cycle. It keeps an entry for each object and one frame
 * for each level. The walk before this one read an object again each time it met it deeper than before: a list of
 * 200,000 items held at 400 depths took 49 s (RESULT.audit7 P3).
 */
export function tooDeepShared(v, max = MAX_DEPTH) {
    if (!isNested(v))
        return false;
    if (1 > max)
        return true;
    const OPEN = 0; // the height of an object the walk is inside; a known height is 1 or more
    const heights = new Map([[v, OPEN]]);
    // One frame for each level: the object, its values, the index of the next one, and the greatest height among the
    // values looked at so far.
    const objs = [v], lists = [children(v)], at = [0], best = [0];
    while (objs.length > 0) {
        const top = objs.length - 1, list = lists[top], n = list.length;
        let i = at[top], child;
        while (i < n) {
            const c = list[i++];
            if (!isNested(c))
                continue;
            const h = heights.get(c);
            if (h === undefined) {
                child = c;
                break;
            }
            if (h === OPEN || objs.length + h > max)
                return true; // a cycle, or the deepest thing in `c` is past the limit
            if (h > best[top])
                best[top] = h;
        }
        if (child !== undefined) {
            if (objs.length + 1 > max)
                return true; // the child's level
            at[top] = i;
            heights.set(child, OPEN);
            objs.push(child);
            lists.push(children(child));
            at.push(0);
            best.push(0);
            continue;
        }
        const h = best[top] + 1;
        heights.set(objs[top], h);
        objs.pop();
        lists.pop();
        at.pop();
        best.pop();
        if (top > 0 && h > best[top - 1])
            best[top - 1] = h;
    }
    return false;
}
const skipped = (x) => x === undefined || typeof x === "function";
const notFinite = (y) => typeof y === "number" && !Number.isFinite(y);
/** At most this many numbers that aren't finite are reported; past it a card is refused (CHOICES.md, "Conversion, numbers"). */
export const MAX_NON_FINITE = 1000;
/** At most this many characters of paths to them, in UTF-16 units: a long key repeats in every path below it. */
export const MAX_NON_FINITE_CHARS = 1_000_000;
export const TOO_MANY_NON_FINITE = `more than ${MAX_NON_FINITE} numbers that are not finite, or more than ${MAX_NON_FINITE_CHARS} characters of paths to them`;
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
export function nonFinitePaths(v) {
    if (notFinite(v))
        return [[]];
    if (!isNested(v))
        return [];
    const paths = treePaths(v);
    return paths === NOT_A_TREE ? sharedPaths(v) : paths;
}
const NOT_A_TREE = Symbol("not a tree");
/**
 * `nonFinitePaths` of a tree, in the same order, with one frame for each level. It gives up (NOT_A_TREE) on a value
 * nested deeper than MAX_DEPTH, past TREE_WALK_VISITS values looked at, and when an array or object above a
 * number that isn't finite is reached a second time: only such a one changes the answer, and there are at most
 * MAX_NON_FINITE paths of them to remember (`owner`). Past the limit of characters it walks on without keeping
 * paths: the answer is null only if no such object turns up, since a shorter path to one could count for less.
 */
function treePaths(v) {
    // One frame for each level: the array or object, its values (and keys, for an object), the index of the next
    // value to look at (going down), the number of the visit, the length of its path and the key it was reached by.
    const objs = [], lists = [], names = [];
    const next = [], ids = [], lens = [], via = [];
    const owner = new Map();
    let found = [];
    let count = 0, chars = 0, visits = 0, looked = 0, over = false;
    /** Reports the numbers directly in `x` and puts it on the stack. Returns what ends the walk, if anything does. */
    const enter = (x, key, len) => {
        if (objs.length >= MAX_DEPTH)
            return NOT_A_TREE;
        const keys = Array.isArray(x) ? null : Object.keys(x);
        if ((looked += (keys ?? x).length) > TREE_WALK_VISITS)
            return NOT_A_TREE;
        const list = keys === null ? x : keys.map(k => x[k]);
        if (list.length === 0)
            return undefined;
        visits++;
        const top = objs.length;
        objs.push(x);
        lists.push(list);
        names.push(keys);
        ids.push(visits);
        lens.push(len);
        via.push(key);
        let last = -1;
        for (let i = 0; i < list.length; i++) {
            const y = list[i];
            if (isNested(y))
                last = i;
            else if (notFinite(y)) {
                // Each array or object above the number belongs to this visit of it, or the value is no tree.
                for (let f = top; f >= 0; f--) {
                    const id = owner.get(objs[f]);
                    if (id === ids[f])
                        break; // and so do the ones above it
                    if (id !== undefined)
                        return NOT_A_TREE;
                    owner.set(objs[f], ids[f]);
                }
                const k = keys === null ? i : keys[i];
                chars += len + String(k).length + 1;
                if (++count > MAX_NON_FINITE)
                    return null; // each is a different number, so any walk finds as many
                if (chars > MAX_NON_FINITE_CHARS) {
                    over = true;
                    found = [];
                }
                else {
                    const path = via.slice(1);
                    path.push(k);
                    found.push(path);
                }
            }
        }
        next.push(last);
        return undefined;
    };
    let end = enter(v, "", 0);
    if (end !== undefined)
        return end;
    while (objs.length > 0) {
        const top = objs.length - 1, list = lists[top];
        let i = next[top];
        while (i >= 0 && !isNested(list[i]))
            i--;
        if (i < 0) {
            objs.pop();
            lists.pop();
            names.pop();
            next.pop();
            ids.pop();
            lens.pop();
            via.pop();
            continue;
        }
        next[top] = i - 1;
        const keys = names[top], k = keys === null ? i : keys[i];
        end = enter(list[i], k, lens[top] + String(k).length + 1);
        if (end !== undefined)
            return end;
    }
    return over ? null : found;
}
/**
 * `nonFinitePaths` of any value. Only objects and arrays are kept on the stack, each with a link to its parent, and
 * a path is built only for a number that is found: memory follows the value's size, not its size times its depth.
 */
function sharedPaths(v) {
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
            if (notFinite(y)) {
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
 * left out of an object. Iterative: deep nesting doesn't overflow the stack (callers check `tooDeep` first), and the
 * stack holds one frame for each level, not one for each array or object still to copy. A copied array is made at
 * its length and filled by index: one grown by `push` keeps room for 17 items, which is 150 bytes for an array of one.
 */
export function clone(v) {
    const shell = (x) => (Array.isArray(x) ? new Array(x.length) : isObject(x) ? {} : x);
    const root = shell(v);
    if (root === v)
        return v;
    // One frame for each level: an array's items or an object's entries, the copy being filled, and the next index.
    const lists = [], keyed = [], dsts = [], at = [];
    const open = (src, dst) => {
        const isList = Array.isArray(src);
        lists.push(isList ? src : Object.entries(src));
        keyed.push(!isList);
        dsts.push(dst);
        at.push(0);
    };
    open(v, root);
    while (lists.length > 0) {
        const top = lists.length - 1, list = lists[top], dst = dsts[top], n = list.length;
        let i = at[top], opened = false;
        if (keyed[top]) {
            while (i < n && !opened) {
                const [k, x] = list[i++];
                if (skipped(x))
                    continue;
                const c = shell(x);
                setKey(dst, k, c);
                if (c !== x) {
                    at[top] = i;
                    open(x, c);
                    opened = true;
                }
            }
        }
        else {
            while (i < n && !opened) {
                const x = list[i];
                const c = skipped(x) ? null : shell(x);
                dst[i++] = c;
                if (c !== x && c !== null) {
                    at[top] = i;
                    open(x, c);
                    opened = true;
                }
            }
        }
        if (!opened) {
            lists.pop();
            keyed.pop();
            dsts.pop();
            at.pop();
        }
    }
    return root;
}
/** Deep equality of JSON values; key order doesn't count. Iterative, like `clone`, with one frame for each level. */
export function deepEqual(a, b) {
    // One frame for each level: the two arrays or objects, the first one's keys (an object's), and the next index.
    const xs = [], ys = [], names = [], at = [];
    /** Whether two values can still be equal: a pair of arrays or of objects is put on the stack to be compared. */
    const open = (x, y) => {
        if (x === y)
            return true;
        if (Array.isArray(x) && Array.isArray(y)) {
            if (x.length !== y.length)
                return false;
            names.push(null);
        }
        else if (isObject(x) && isObject(y)) {
            const kx = Object.keys(x);
            if (kx.length !== Object.keys(y).length)
                return false;
            for (const k of kx)
                if (!hasKey(y, k))
                    return false;
            names.push(kx);
        }
        else {
            return false;
        }
        xs.push(x);
        ys.push(y);
        at.push(0);
        return true;
    };
    if (!open(a, b))
        return false;
    while (xs.length > 0) {
        const top = xs.length - 1, keys = names[top], i = at[top];
        if (i >= (keys === null ? xs[top].length : keys.length)) {
            xs.pop();
            ys.pop();
            names.pop();
            at.pop();
            continue;
        }
        at[top] = i + 1;
        const k = keys === null ? i : keys[i];
        if (!open(xs[top][k], ys[top][k]))
            return false;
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
