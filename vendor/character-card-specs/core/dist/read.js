import { decodeBase64 } from "./base64.js";
import { checkedOptions, detectWithSources, versionOf, warning } from "./detect.js";
import { NameMap, NameSet } from "./names.js";
import { assetPathKey, folderClashes, unsafeAssetPath } from "./write.js";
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
export function read(input, options = {}) {
    checkedOptions(options); // a bad option throws TypeError; bad input never throws
    try {
        // The container is parsed once, with its assets (`full`), and the card and the assets are taken from it.
        const { result: d, replaced, chunks, files, names } = detectWithSources(input, options, true);
        if (d.container === null)
            return empty();
        const result = pick(d.container === "png" ? PNG_ORDER : d.container === "charx" ? CHARX_ORDER : ["json"], d.cards, replaced);
        if (d.container === "json")
            return result ?? empty();
        const assets = d.container === "png" ? pngAssets(chunks ?? []) : charxAssets(files ?? new NameMap(), names ?? []);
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
function pngAssets(chunks) {
    const found = [];
    for (const c of chunks) {
        // A chunk without `text` was too long to decode (png.ts): it is no asset, not an empty one.
        if (c.type !== "tEXt" || !c.keyword?.startsWith(ASSET_PREFIX) || c.text === undefined)
            continue;
        let suffix = c.keyword.slice(ASSET_PREFIX.length);
        if (suffix.startsWith(":"))
            suffix = suffix.slice(1);
        const data = decodeBase64(c.text ?? "");
        if (data !== null)
            found.push({ suffix, data });
    }
    return marked(found.map(f => ({ path: "__asset:" + f.suffix, bytes: f.data })), found.map(f => f.suffix), []);
}
/** §4.3: every file of the archive other than the two card files is an asset, named by its path. */
function charxAssets(files, names) {
    const assets = [...files].filter(([p]) => !CHARX_ORDER.includes(p)).map(([path, bytes]) => ({ path, bytes }));
    // The card files the archive has, by its directory's names: one past `maxCardBytes` isn't inflated, so it isn't in
    // `files`, and `card.json/x.png` under it went unmarked (RESULT.audit6 L2).
    return marked(assets, assets.map(a => a.path), CHARX_ORDER.filter(n => names.includes(n)));
}
/**
 * Marks each asset whose path (for a PNG asset, the part after `__asset:`) the writers refuse, or that an earlier
 * asset has up to case and Unicode form, so that extracted they would be one file, or that uses an earlier path (a
 * card file too) as a folder or is a folder of one (CHOICES.md, "CHARX, asset paths").
 */
function marked(assets, paths, cardFiles) {
    const seen = new NameSet(); // not a Set: long paths of one length would share its bucket (names.ts)
    const folders = folderClashes([...cardFiles, ...paths]).slice(cardFiles.length);
    return assets.map((asset, i) => {
        const key = assetPathKey(paths[i]);
        const repeated = seen.has(key);
        seen.add(key);
        return repeated || folders[i] || unsafeAssetPath(paths[i]) ? { ...asset, unsafe: true } : asset;
    });
}
export { versionOf };
