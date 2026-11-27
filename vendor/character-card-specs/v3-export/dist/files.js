import { errorText, isObject } from "./json.js";
import { CardError, writeJson } from "character-card-specs";
import { encodeBase64 } from "./base64.js";
import { writeCharx as zipFiles } from "./charx.js";
import { exportV3 } from "./export.js";
import { assetPathKey, folderClash, unsafeAssetPath, unsafeEmbeddedUri } from "./paths.js";
import { PNG_SIGNATURE, TINY_PNG, chunkBytes, readChunks } from "./png.js";
// references/v3-export.md, "Files". The writers take the V4 card, call the export on it, and hold both cards.
const utf8 = (s) => new TextEncoder().encode(s);
const ascii = (s) => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
/** The V3 card of a V4 card, or `CardError` when the export refuses it (Step 1). */
function v3Of(card) {
    // The V4 card is written too, as it is: one whose assets name a file by a path the writers refuse is not written
    // (packages/CHOICES.md, "CHARX, asset paths"). The V3 card leaves such an asset out (step 10).
    // A card that throws when read (a getter, a Proxy) is refused with CardError, as the export refuses it (RESULT.kimi C9).
    let unsafe = undefined, found = false;
    try {
        const assets = isObject(card) && isObject(card.data) && Array.isArray(card.data.assets) ? card.data.assets : [];
        for (const a of assets) {
            const uri = isObject(a) ? a.uri : undefined;
            if (unsafeEmbeddedUri(uri)) {
                unsafe = uri;
                found = true;
                break;
            }
        }
    }
    catch (e) {
        throw new CardError(`the card could not be read: ${errorText(e)}`);
    }
    if (found)
        throw new CardError(`unsafe asset uri: ${JSON.stringify(unsafe)}`);
    const r = exportV3(card);
    if (r.error !== undefined)
        throw new CardError(r.error);
    return r.card;
}
/** A card chunk the writer replaces, or a `chara-ext-asset_` chunk (§4.2; ruling R13), in any text chunk kind. */
function isCardChunk(type, keyword) {
    if (keyword === undefined || (type !== "tEXt" && type !== "zTXt" && type !== "iTXt"))
        return false;
    return keyword === "chara" || keyword === "ccv3" || keyword === "ccv4" || keyword.startsWith("chara-ext-asset_");
}
/** Runs a JSON write; a value JSON has no form for (a BigInt) is misuse, so it becomes `CardError` (ruling R18). */
function jsonSafe(write) {
    try {
        return write();
    }
    catch (e) {
        if (e instanceof CardError)
            throw e;
        throw new CardError("the card holds a value JSON cannot hold");
    }
}
/** As the core's writers: a number that isn't finite throws (packages/CHOICES.md, "Writing, numbers"). */
function strict(_key, value) {
    // A boxed number (`new Number(NaN)`) is unboxed by JSON.stringify after the replacer sees it, so it counts too; it
    // is told by its internal slot, so one from another realm is not missed (RESULT.audit3 B18).
    if ((typeof value === "number" || boxedNumber(value)) && !Number.isFinite(Number(value))) {
        throw new CardError("cannot write a number that is not finite");
    }
    return value;
}
function boxedNumber(value) {
    if (typeof value !== "object" || value === null)
        return false;
    try {
        Number.prototype.valueOf.call(value);
        return true;
    }
    catch {
        return false;
    }
}
function textChunk(keyword, card) {
    const k = ascii(keyword), v = ascii(encodeBase64(utf8(jsonSafe(() => JSON.stringify(card, strict)))));
    const data = new Uint8Array(k.length + 1 + v.length);
    data.set(k, 0);
    data.set(v, k.length + 1);
    return chunkBytes("tEXt", data);
}
/**
 * A PNG with a `ccv4` chunk (the card as given) and a `ccv3` chunk (its V3 export) before `IEND`. The picture's card
 * chunks, of any text kind, and its `chara-ext-asset_` chunks are removed; every other chunk stays in its place.
 * Throws `CardError` when the export refuses the card, or the picture is not a PNG.
 */
export function writePngWithV3(card, picture = TINY_PNG) {
    const v3 = v3Of(card);
    if (!(picture instanceof Uint8Array))
        throw new CardError("the picture is not a PNG");
    const r = readChunks(picture);
    if (!r.ok)
        throw new CardError(r.error);
    const fresh = [textChunk("ccv4", card), textChunk("ccv3", v3)];
    const out = [PNG_SIGNATURE];
    let wrote = false;
    for (const c of r.chunks) {
        if (isCardChunk(c.type, c.keyword))
            continue;
        if (c.type === "IEND") {
            out.push(...fresh);
            wrote = true;
        }
        out.push(chunkBytes(c.type, c.data));
    }
    if (!wrote)
        out.push(...fresh, chunkBytes("IEND", new Uint8Array(0)));
    let total = 0;
    for (const p of out)
        total += p.length;
    const result = new Uint8Array(total);
    let at = 0;
    for (const p of out) {
        result.set(p, at);
        at += p.length;
    }
    return result;
}
/**
 * A CHARX holding `card_v4.json`, `card.json`, then each asset in the order given, stored and dated 1980-01-01.
 * Throws `CardError` when the export refuses the card, an asset path is unsafe or given twice, or `assets` is not a
 * list of `{path, bytes}`.
 */
export function writeCharxWithV3(card, assets = []) {
    const v3 = v3Of(card);
    if (!Array.isArray(assets))
        throw new CardError("assets is not a list");
    const keys = new Set();
    const clash = folderClash();
    clash("card_v4.json");
    clash("card.json");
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
    const [v4Json, v3Json] = jsonSafe(() => [writeJson(card), writeJson(v3)]);
    return zipFiles([["card_v4.json", v4Json], ["card.json", v3Json],
        ...assets.map(a => [a.path, a.bytes])]);
}
