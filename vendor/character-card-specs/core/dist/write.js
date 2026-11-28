import { encodeBase64 } from "./base64.js";
import { writeCharx as zipFiles } from "./charx.js";
import { versionOf } from "./detect.js";
import { TINY_PNG, writePngWithText } from "./png.js";
import { tooDeep, TOO_DEEP } from "./json.js";
import { NameSet } from "./names.js";
import { CardError } from "./types.js";
const utf8 = (s) => new TextEncoder().encode(s);
/** Every writer refuses a card nested deeper than `MAX_DEPTH`, before any recursive step. */
function checkDepth(card) {
    if (tooDeep(card))
        throw new CardError(`cannot write a card ${TOO_DEEP}`);
}
/** §4.1: the card object as UTF-8 JSON, two-space indent, one trailing newline. */
/**
 * A `JSON.stringify` replacer for the writers: a number that isn't finite (`JSON.stringify` writes `null` for it) and
 * a BigInt (it throws `TypeError`) throw `CardError` (packages/CHOICES.md, "Writing, numbers").
 */
function strict(_key, value) {
    // A boxed number (`new Number(NaN)`) is unboxed by JSON.stringify after the replacer sees it, so it counts too, and
    // so does a boxed BigInt (`Object(1n)`). They are told by their internal slot, as JSON.stringify tells them, so one
    // from another realm (an iframe, a vm context) is not missed (RESULT.audit3 B18).
    // oxlint-disable typescript/unbound-method -- `boxed` calls the method on the value, with `.call`
    if (typeof value === "number" || boxed(value, Number.prototype.valueOf)) {
        if (!Number.isFinite(Number(value)))
            throw new CardError(NON_FINITE);
    }
    else if (typeof value === "bigint" || boxed(value, BigInt.prototype.valueOf)) {
        throw new CardError("cannot write a BigInt");
    }
    // oxlint-enable typescript/unbound-method
    return value;
}
/** Whether a value is an object with the internal slot that this `valueOf` reads (it throws for any other value). */
function boxed(value, valueOf) {
    if (typeof value !== "object" || value === null)
        return false;
    try {
        valueOf.call(value);
        return true;
    }
    catch {
        return false;
    }
}
const NON_FINITE = "cannot write a number that is not finite";
/** A card whose assets name a file by a path the writers refuse is not written (CHOICES.md, "CHARX, asset paths"). */
function checkUris(card) {
    const assets = card?.data?.assets;
    if (!Array.isArray(assets))
        return;
    for (const a of assets) {
        const uri = typeof a === "object" && a !== null ? a.uri : undefined;
        if (unsafeEmbeddedUri(uri))
            throw new CardError(`unsafe asset uri: ${JSON.stringify(uri)}`);
    }
}
export function writeJson(card) {
    // A card, or a lorebook file, is a JSON object, of any version (RESULT.audit3 B23: `undefined` was written as text).
    if (typeof card !== "object" || card === null || Array.isArray(card))
        throw new CardError("a card is a JSON object");
    checkDepth(card);
    checkUris(card);
    return utf8(JSON.stringify(card, strict, 2) + "\n");
}
function pngKeyword(card) {
    const v = versionOf(card);
    if (v === "v4")
        return "ccv4";
    if (v === "v3" || v === "v3.1")
        return "ccv3";
    if (v === "v2")
        return "chara";
    if (v === "v1")
        throw new CardError("write V1 as V2 or later");
    throw new CardError("cannot write a card of unknown version to a PNG");
}
/**
 * §4.2: one tEXt chunk, keyword by version (ccv4, ccv3, or chara for V2), text = base64 of the compact UTF-8 JSON.
 * Old chara/ccv3/ccv4 chunks in the picture are removed. `chara-ext-asset_` chunks are kept for V2 and V3/3.1
 * cards (their `__asset:` URIs point at them; §4.2 "Assets in chunks (legacy)") and dropped for V4, because §4.2
 * says "A V4 file never has them". None are written: no asset list is taken here.
 */
export function writePng(card, picture = TINY_PNG) {
    checkDepth(card);
    checkUris(card);
    const keyword = pngKeyword(card);
    // Bytes in any form the readers take (CHOICES.md, "Byte inputs"; RESULT.audit5 L3).
    const pic = bytesView(picture);
    if (pic === undefined)
        throw new CardError("the picture is not a PNG");
    return writePngWithText(pic, [{ keyword, text: encodeBase64(utf8(JSON.stringify(card, strict))) }], keyword === "ccv4");
}
/**
 * Whether an asset path is refused (packages/CHOICES.md, "CHARX, asset paths"): one with a `\`, an empty, `.` or `..`
 * segment (so a leading or trailing `/`, and `//`, too), an empty path, a root `card.json` or `card_v4.json` in any
 * case, a control or format character (Unicode Cc, Cf), a lone surrogate, a `:`, a segment that ends in `.` or a space
 * or is a Windows device name (`CON`, `aux.png`), or one whose compatibility form (NFKC) is any of these.
 */
export function unsafeAssetPath(path) {
    // A lone surrogate becomes U+FFFD on the way to UTF-8, so two paths could become one.
    if (/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(path))
        return true;
    // A path that only looks safe: its compatibility form (fullwidth `．．／x` is `../x`, which some Windows code pages
    // map it to) is checked too.
    const compat = path.normalize("NFKC");
    return unsafeForm(path) || (compat !== path && unsafeForm(compat));
}
/** Windows device names, which name a device in any folder and with any extension (`aux.png`). */
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9]|conin\$|conout\$)$/i;
/**
 * `s` with A to Z as a to z, and nothing else changed (not toLowerCase: U+017F and the Kelvin sign are not ASCII
 * letters). Built from slices of code units: `replace` with a function called it for each capital, three times the
 * work of the rest of the check on a 65 KB name of capitals (RESULT.audit7 T1).
 */
function asciiLower(s) {
    if (!/[A-Z]/.test(s))
        return s;
    const parts = [];
    for (let i = 0; i < s.length; i += 0x2000) {
        const codes = new Array(Math.min(0x2000, s.length - i));
        for (let j = 0; j < codes.length; j++) {
            const c = s.charCodeAt(i + j);
            codes[j] = c >= 0x41 && c <= 0x5a ? c + 32 : c;
        }
        parts.push(String.fromCharCode.apply(null, codes));
    }
    return parts.join("");
}
function unsafeForm(path) {
    if (path.includes("\\"))
        return true;
    // Other tools read these names differently: a NUL ends a name, a byte order mark is dropped, a bidi or zero-width
    // character hides what the name says. Every control (Cc) and format (Cf) character is refused.
    if (/[\p{Cc}\p{Cf}]/u.test(path))
        return true;
    // `:` is a drive (`C:/x`, `C:x`) or an NTFS stream (`card.json::$DATA`, `a.png:x`) on Windows.
    if (path.includes(":"))
        return true;
    // Windows can't put these in a name (RESULT.audit3 B19).
    if (/[<>"|?*]/.test(path))
        return true;
    for (const seg of path.split("/")) {
        if (seg === "" || seg === "." || seg === "..")
            return true;
        // Windows drops a final `.` or space (`card.json.` is `card.json`), and a device name is no file.
        if (seg.endsWith(".") || seg.endsWith(" "))
            return true;
        // The part before the first `.`, less the spaces that end it, found with an index loop: `/ +$/` started anew at
        // every space of a run that isn't at the end, so a long run cost its length squared (RESULT.audit6 H2).
        const dot = seg.indexOf(".");
        let end = dot < 0 ? seg.length : dot;
        while (end > 0 && seg.charCodeAt(end - 1) === 0x20)
            end--;
        if (DEVICE.test(seg.slice(0, end)))
            return true;
    }
    // A to Z fold to a to z, and nothing else does.
    const lower = asciiLower(path);
    // A card file's Windows short (8.3) name, `CARD~1.JSO` or `CARD_V~1.JSO`, is the card file there (RESULT.audit5 L4).
    return lower === "card.json" || lower === "card_v4.json" || /^card(_v)?~[0-9]+(\.[^/]*)?$/.test(lower);
}
/**
 * Two asset paths that are the same file on a case-insensitive or normalising file system (`a.png` and `A.png`, `é.png`
 * and `É.png`, NFC and NFD `é.png`) have the same key: the path in NFC, upper-cased then lower-cased with the full
 * Unicode mappings (so `ς` and `σ` meet too), in NFC again (RESULT.audit3 B19).
 */
export function assetPathKey(path) {
    return path.normalize("NFC").toUpperCase().toLowerCase().normalize("NFC");
}
/**
 * For each path, whether it clashes with an earlier one: one is a folder of the other (`a` and `a/b.png`, up to
 * `assetPathKey`), so extracted, one of the two can't be written. The later path of each such pair is marked.
 * The keys are sorted once with `/` lowest, so every path under a folder comes right after it, and one pass with a
 * stack of open folders finds every pair: the cost is the keys' length and a sort, not an object per path segment
 * (RESULT.audit5 F2). The marks don't depend on the sort order, so Python gives the same.
 */
export function folderClashes(paths) {
    const n = paths.length;
    // `/` becomes "\u0000\u0001" and a NUL "\u0000\u0002": an injective form in which a folder's separator sorts lowest.
    // With `split` and `join`: a global `replace` cost V8 about 60 bytes of heap for each match, so 40 MB of names made
    // of `/` took 1.8 GB (RESULT.audit7 T1).
    const keys = paths.map(p => assetPathKey(p).split("\u0000").join("\u0000\u0002").split("/").join("\u0000\u0001"));
    const order = keys.map((_, i) => i).sort((x, y) => (keys[x] < keys[y] ? -1 : keys[x] > keys[y] ? 1 : x - y));
    const marks = new Array(n).fill(false);
    const stack = [];
    const close = () => {
        const f = stack.pop();
        for (const m of f.members)
            if (m > f.descMin)
                marks[m] = true; // a folder of an earlier path
        const up = stack[stack.length - 1];
        if (up !== undefined)
            up.descMin = Math.min(up.descMin, f.descMin, f.groupMin);
    };
    for (let s = 0; s < n;) {
        const k = keys[order[s]];
        const members = [];
        let groupMin = Infinity;
        for (; s < n && keys[order[s]] === k; s++) {
            members.push(order[s]);
            groupMin = Math.min(groupMin, order[s]);
        }
        while (stack.length > 0 && !k.startsWith(stack[stack.length - 1].prefix))
            close();
        const ancMin = stack.length > 0 ? stack[stack.length - 1].ancMin : Infinity;
        for (const m of members)
            if (m > ancMin)
                marks[m] = true; // under an earlier path used as a file
        stack.push({ prefix: k + "\u0000\u0001", groupMin, members, descMin: Infinity, ancMin: Math.min(ancMin, groupMin) });
    }
    while (stack.length > 0)
        close();
    return marks;
}
/**
 * Whether an asset `uri` names a file of the archive by a path the writers refuse: `embeded:` in any letter case
 * (schemes are case-insensitive) not followed by `//`, a path with a `%` (an escape could decode to `..` or `/`), or a
 * path `unsafeAssetPath` refuses (packages/CHOICES.md, "CHARX, asset paths").
 */
export function unsafeEmbeddedUri(uri) {
    if (typeof uri !== "string")
        return false;
    // The uri as given, and as a URL parser reads it: leading and trailing C0 controls and spaces removed, and every
    // tab and line end (RESULT.audit3 B19: `" embeded://../x"` slipped past). Either refused is refused.
    // The ends are found with index loops: the regex `[\x00-\x20]+$` started anew at every space of a run inside the
    // uri, so a long run cost its length squared (RESULT.audit6 H2).
    let from = 0, to = uri.length;
    while (from < to && uri.charCodeAt(from) <= 0x20)
        from++;
    while (to > from && uri.charCodeAt(to - 1) <= 0x20)
        to--;
    return unsafeUri(uri) || unsafeUri(uri.slice(from, to).replace(/[\t\n\r]/g, ""));
}
function unsafeUri(u) {
    if (!/^embeded:/i.test(u))
        return false;
    const rest = u.slice("embeded:".length);
    // A `#` ends the path for a URL parser, so `embeded://card_v4.json#.png` would name the card file (RESULT.audit5 L5).
    return !rest.startsWith("//") || rest.includes("%") || rest.includes("#") || unsafeAssetPath(rest.slice(2));
}
/**
 * Bytes as the readers take them (CHOICES.md, "Byte inputs"): a `Uint8Array` (from any realm), another typed array or
 * a `DataView` (its bytes), or an `ArrayBuffer`. Anything else is undefined, and so is a buffer that was detached
 * (transferred to a worker, say) or a view of one: no view can be made of it, and the `TypeError` of trying is not what
 * a writer throws for bad input (RESULT.audit7 T6).
 */
export function bytesView(x) {
    if (typeof x !== "object" || x === null)
        return undefined;
    try {
        if (ArrayBuffer.isView(x))
            return x instanceof Uint8Array ? x : new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
        const t = Object.prototype.toString.call(x);
        return t === "[object ArrayBuffer]" || t === "[object SharedArrayBuffer]" ? new Uint8Array(x) : undefined;
    }
    catch {
        return undefined;
    }
}
/**
 * Each asset read once, as `[path, bytes]`, and checked (CHOICES.md, "CHARX, asset paths"): a getter can't pass the
 * check with one value and be written with another (RESULT.audit5 L2). `cardFiles` are the archive's card files.
 * Throws `CardError` for an item that isn't `{path, bytes}`, an unsafe path, two paths that are one file, and a path
 * used as a file and as a folder.
 */
export function checkedAssets(assets, cardFiles) {
    const files = [];
    const keys = new NameSet(); // not a Set: long paths of one length would share its bucket (names.ts)
    for (const a of assets) {
        const path = typeof a === "object" && a !== null ? a.path : undefined;
        const bytes = typeof a === "object" && a !== null ? a.bytes : undefined;
        const view = bytesView(bytes);
        if (typeof path !== "string" || view === undefined)
            throw new CardError("an asset is {path, bytes}");
        if (unsafeAssetPath(path))
            throw new CardError(`unsafe asset path: ${JSON.stringify(path)}`);
        const key = assetPathKey(path);
        if (keys.has(key))
            throw new CardError(`asset paths that differ only in case or form: ${JSON.stringify(path)}`);
        keys.add(key);
        files.push([path, view]);
    }
    const marks = folderClashes([...cardFiles, ...files.map(f => f[0])]);
    const i = marks.findIndex(m => m);
    if (i >= 0)
        throw new CardError(`an asset path used as a file and as a folder: ${JSON.stringify(files[i - cardFiles.length][0])}`);
    return files;
}
/** §4.3: `card_v4.json` for V4, `card.json` for V3/3.1, then the assets in the order given. */
export function writeCharx(card, assets = []) {
    checkDepth(card);
    const v = versionOf(card);
    const name = v === "v4" ? "card_v4.json" : v === "v3" || v === "v3.1" ? "card.json" : null;
    if (name === null)
        throw new CardError("a CHARX holds a V3 or V4 card");
    if (!Array.isArray(assets))
        throw new CardError("assets is not a list");
    const files = checkedAssets(assets, [name]);
    return zipFiles([[name, writeJson(card)], ...files]);
}
