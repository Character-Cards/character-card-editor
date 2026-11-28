import { checkedMax, readCharx } from "./charx.js";
import { bytesOf, parseInput } from "./input.js";
import { isObject } from "./json.js";
import { isAgnaiCharacter, isWorldInfo } from "./shared.js";
/**
 * Tells which reader an unknown input is for (references/app-readers.md, "Telling the inputs apart"). Never throws.
 */
export function detectApp(input, options) {
    // A bad option throws TypeError; `null` options are no options (RESULT.audit7 X8).
    const maxTotalBytes = checkedMax(options?.maxTotalBytes);
    try {
        const bytes = bytesOf(input);
        if (bytes !== undefined) {
            // Only the names are needed: nothing is inflated (the archive's size limit still applies).
            const zip = readCharx(bytes, { maxTotalBytes, only: [] });
            if (zip.ok) {
                if (zip.names.includes("card.json") || zip.names.includes("card_v4.json"))
                    return null;
                return zip.names.includes("manifest.json") ? "byaf" : null;
            }
        }
        const parsed = parseInput(input);
        if (parsed.kind !== "value" || !isObject(parsed.value))
            return null;
        if (isAgnaiCharacter(parsed.value))
            return "agnai";
        if (isWorldInfo(parsed.value))
            return "st-world-info";
        return null;
    }
    catch {
        return null;
    }
}
