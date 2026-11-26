import { decodeBase64 } from "./base64.js";
import { readCharx } from "./charx.js";
import { bytesOf, detectWithSources, versionOf, warning } from "./detect.js";
import { readChunks } from "./png.js";
const ASSET_PREFIX = "chara-ext-asset_";
/** §4.2: a PNG's card, in a V4 reader's order: ccv4, then ccv3, then chara (Appendix D); the first of its keyword. */
const PNG_ORDER = ["ccv4", "ccv3", "chara"];
/** §4.3: a CHARX's card_v4.json before card.json. */
const CHARX_ORDER = ["card_v4.json", "card.json"];
const empty = () => ({ card: null, version: null, source: null, assets: [] });
function pick(order, cards, replaced) {
    for (const source of order) {
        // §4.2: a reader "uses the first" chunk of a keyword; the spec is silent on an unparseable one, so the
        // keyword counts as absent (never the second chunk). A lorebook is not a card either.
        const hit = cards.find(c => c.source === source);
        if (hit && hit.card !== null && hit.version !== null && !hit.version.startsWith("lorebook")) {
            // Only the chunk or file used is reported (packages/CHOICES.md, "Warnings"), not another of the same keyword.
            const warnings = replaced[cards.indexOf(hit)] ? { warnings: [warning(source)] } : {};
            return { card: hit.card, version: hit.version, source, assets: [], ...warnings };
        }
    }
    return null;
}
/** Reads the card a V4 reader takes from a JSON, PNG or CHARX input (§4.1 to §4.3, §13.1). Never throws. */
export function read(input) {
    try {
        const { result: d, replaced } = detectWithSources(input);
        if (d.container === null)
            return empty();
        const result = pick(d.container === "png" ? PNG_ORDER : d.container === "charx" ? CHARX_ORDER : ["json"], d.cards, replaced);
        if (d.container === "json")
            return result ?? empty();
        const bytes = bytesOf(input);
        const assets = d.container === "png" ? pngAssets(bytes) : charxAssets(bytes);
        if (!result)
            return { ...empty(), assets };
        // A warning about the file itself (CHOICES.md, "PNG, damage") comes before the card's own.
        const warnings = [...(d.warnings ?? []), ...(result.warnings ?? [])];
        const { warnings: _, ...rest } = result;
        return warnings.length === 0 ? { ...rest, assets } : { ...rest, assets, warnings };
    }
    catch {
        return empty();
    }
}
/** §4.2 (legacy assets): `chara-ext-asset_:{path}` holds the file in base64; the card names it `__asset:{path}`. */
function pngAssets(bytes) {
    const r = readChunks(bytes);
    if (!r.ok)
        return [];
    const out = [];
    for (const c of r.chunks) {
        if (c.type !== "tEXt" || !c.keyword?.startsWith(ASSET_PREFIX))
            continue;
        let suffix = c.keyword.slice(ASSET_PREFIX.length);
        if (suffix.startsWith(":"))
            suffix = suffix.slice(1);
        const data = decodeBase64(c.text ?? "");
        if (data !== null)
            out.push({ path: "__asset:" + suffix, bytes: data });
    }
    return out;
}
/** §4.3: every file of the archive other than the two card files is an asset, named by its path. */
function charxAssets(bytes) {
    const r = readCharx(bytes);
    if (!r.ok)
        return [];
    return [...r.files].filter(([p]) => !CHARX_ORDER.includes(p)).map(([path, b]) => ({ path, bytes: b }));
}
export { versionOf };
