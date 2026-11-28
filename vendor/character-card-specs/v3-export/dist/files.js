import { errorText } from "./json.js";
import { CardError, writeJson } from "character-card-specs";
import { encodeBase64 } from "./base64.js";
import { writeCharx as zipFiles } from "./charx.js";
import { exportV3 } from "./export.js";
import { bytesView, checkedAssets, checkUris, strict } from "./paths.js";
import { TINY_PNG, writePngWithText } from "./png.js";
// references/v3-export.md, "Files". The writers take the V4 card, call the export on it, and hold both cards.
const utf8 = (s) => new TextEncoder().encode(s);
/**
 * Whether a caught value is a `CardError`. Never throws: `instanceof` reads the thrown value's prototype, which
 * throws for a revoked Proxy, and the writers throw nothing but `CardError` for a bad card (RESULT.audit7 V6).
 */
function isCardError(e) {
    try {
        return e instanceof CardError;
    }
    catch {
        return false;
    }
}
/** The V3 card of a V4 card, or `CardError` when the export refuses it (Step 1). */
function v3Of(card) {
    const r = exportV3(card);
    if (r.error !== undefined)
        throw new CardError(r.error);
    return r.card;
}
/**
 * The V4 card is written too, as it is: one whose assets name a file by a path the writers refuse is not written
 * (packages/CHOICES.md, "CHARX, asset paths"). The V3 card leaves such an asset out (step 10). The check is the
 * core's (`checkUris`, copied in paths.ts).
 * Called after the export, and in `writeCharxWithV3` after the check of the asset paths given, which is Python's order
 * and both cores', so every writer gives the same message (RESULT.audit5 L19; RESULT.audit6 review R1).
 */
function checkCardUris(card) {
    // A card that throws when read (a getter, a Proxy) is refused with CardError, as the export refuses it (RESULT.kimi C9).
    try {
        checkUris(card);
    }
    catch (e) {
        if (isCardError(e))
            throw e;
        throw new CardError(`the card could not be read: ${errorText(e)}`);
    }
}
/** Runs a JSON write; a value JSON has no form for is misuse, so whatever it throws becomes `CardError` (ruling R18). */
function jsonSafe(write) {
    try {
        return write();
    }
    catch (e) {
        if (isCardError(e))
            throw e;
        throw new CardError("the card holds a value JSON cannot hold");
    }
}
/**
 * The text of a card's chunk, as the core's `writePng` makes it: base64 of the compact JSON, written with the core's
 * replacer (`strict`, copied in paths.ts), so a number that isn't finite and a BigInt get the core's messages
 * (packages/CHOICES.md, "Writing, numbers"; RESULT.audit7 X5).
 */
const cardText = (card) => encodeBase64(utf8(jsonSafe(() => JSON.stringify(card, strict))));
/**
 * A PNG with a `ccv4` chunk (the card as given) and a `ccv3` chunk (its V3 export) before `IEND`. The picture's card
 * chunks, of any text kind, and its `chara-ext-asset_` chunks are removed; every other chunk stays in its place (the
 * core's `writePngWithText`, copied in png.ts, does this). Throws `CardError` when the export refuses the card, or the
 * picture is not a PNG.
 */
export function writePngWithV3(card, picture = TINY_PNG) {
    const v3 = v3Of(card);
    checkCardUris(card);
    // Both texts before the picture is read, as Python's writer and the core's make them: a card that can't be written
    // is refused as such whatever the picture is (RESULT.audit7 X5).
    const texts = [{ keyword: "ccv4", text: cardText(card) }, { keyword: "ccv3", text: cardText(v3) }];
    const pic = bytesView(picture); // bytes in any form the readers take (RESULT.audit5 L3)
    if (pic === undefined)
        throw new CardError("the picture is not a PNG");
    return writePngWithText(pic, texts, true);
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
    const files = checkedAssets(assets, ["card_v4.json", "card.json"]);
    checkCardUris(card);
    const [v4Json, v3Json] = jsonSafe(() => [writeJson(card), writeJson(v3)]);
    return zipFiles([["card_v4.json", v4Json], ["card.json", v3Json],
        ...files]);
}
