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
export function writeJson(card) {
    checkDepth(card);
    return utf8(JSON.stringify(card, null, 2) + "\n");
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
    const keyword = pngKeyword(card);
    return writePngWithText(picture, [{ keyword, text: encodeBase64(utf8(JSON.stringify(card))) }], keyword === "ccv4");
}
/**
 * Whether an asset path is refused (packages/CHOICES.md, "CHARX, asset paths"): one with a `\`, an empty, `.` or `..`
 * segment (so a leading or trailing `/`, and `//`, too), an empty path, or a root `card.json` or `card_v4.json`, in
 * any case.
 */
function unsafeAssetPath(path) {
    if (path.includes("\\"))
        return true;
    if (path.split("/").some(seg => seg === "" || seg === "." || seg === ".."))
        return true;
    // A to Z fold to a to z, and nothing else does (not toLowerCase: U+017F and the Kelvin sign are not ASCII letters).
    const lower = path.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
    return lower === "card.json" || lower === "card_v4.json";
}
/** §4.3: `card_v4.json` for V4, `card.json` for V3/3.1, then the assets in the order given. */
export function writeCharx(card, assets = []) {
    checkDepth(card);
    const v = versionOf(card);
    const name = v === "v4" ? "card_v4.json" : v === "v3" || v === "v3.1" ? "card.json" : null;
    if (name === null)
        throw new CardError("a CHARX holds a V3 or V4 card");
    for (const a of assets) {
        if (unsafeAssetPath(a.path))
            throw new CardError(`unsafe asset path: ${JSON.stringify(a.path)}`);
    }
    return zipFiles([[name, writeJson(card)], ...assets.map(a => [a.path, a.bytes])]);
}
