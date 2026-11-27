import { encodeBase64 } from "./base64.js";
import { writeCharx as zipFiles } from "./charx.js";
import { versionOf } from "./detect.js";
import { TINY_PNG, writePngWithText } from "./png.js";
import { tooDeep, TOO_DEEP } from "./json.js";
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
    if (typeof value === "number" || boxed(value, Number.prototype.valueOf)) {
        if (!Number.isFinite(Number(value)))
            throw new CardError(NON_FINITE);
    }
    else if (typeof value === "bigint" || boxed(value, BigInt.prototype.valueOf)) {
        throw new CardError("cannot write a BigInt");
    }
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
    return writePngWithText(picture, [{ keyword, text: encodeBase64(utf8(JSON.stringify(card, strict))) }], keyword === "ccv4");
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
        if (seg.endsWith(".") || seg.endsWith(" ") || DEVICE.test(seg.split(".")[0].replace(/ +$/, "")))
            return true;
    }
    // A to Z fold to a to z, and nothing else does (not toLowerCase: U+017F and the Kelvin sign are not ASCII letters).
    const lower = path.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
    return lower === "card.json" || lower === "card_v4.json";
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
 * A check, path by path, of whether a path uses an earlier one as a folder, or is a folder of an earlier one (`a` and
 * `a/b.png`, up to `assetPathKey`): extracted, one of the two can't be written. A trie of the keys' segments, so a
 * path costs its length.
 */
export function folderClash() {
    const root = { file: false, kids: new Map() };
    return (path) => {
        let n = root;
        for (const seg of assetPathKey(path).split("/")) {
            if (n.file)
                return true; // a folder of this path is a file
            let next = n.kids.get(seg);
            if (next === undefined) {
                next = { file: false, kids: new Map() };
                n.kids.set(seg, next);
            }
            n = next;
        }
        if (n.kids.size > 0)
            return true; // this path is a folder of another
        n.file = true;
        return false;
    };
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
    return unsafeUri(uri) || unsafeUri(uri.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "").replace(/[\t\n\r]/g, ""));
}
function unsafeUri(u) {
    if (!/^embeded:/i.test(u))
        return false;
    const rest = u.slice("embeded:".length);
    return !rest.startsWith("//") || rest.includes("%") || unsafeAssetPath(rest.slice(2));
}
/** §4.3: `card_v4.json` for V4, `card.json` for V3/3.1, then the assets in the order given. */
export function writeCharx(card, assets = []) {
    checkDepth(card);
    const v = versionOf(card);
    const name = v === "v4" ? "card_v4.json" : v === "v3" || v === "v3.1" ? "card.json" : null;
    if (name === null)
        throw new CardError("a CHARX holds a V3 or V4 card");
    const keys = new Set();
    const clash = folderClash();
    clash(name);
    if (!Array.isArray(assets))
        throw new CardError("assets is not a list");
    for (const a of assets) {
        if (typeof a !== "object" || a === null || typeof a.path !== "string" || !(a.bytes instanceof Uint8Array)) {
            throw new CardError("an asset is {path, bytes}");
        }
        if (unsafeAssetPath(a.path))
            throw new CardError(`unsafe asset path: ${JSON.stringify(a.path)}`);
        if (keys.has(assetPathKey(a.path)))
            throw new CardError(`asset paths that differ only in case or form: ${JSON.stringify(a.path)}`);
        if (clash(a.path))
            throw new CardError(`an asset path used as a file and as a folder: ${JSON.stringify(a.path)}`);
        keys.add(assetPathKey(a.path));
    }
    return zipFiles([[name, writeJson(card)], ...assets.map(a => [a.path, a.bytes])]);
}
