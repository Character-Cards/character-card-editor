import { readCharx } from "./charx.js";
import { bytesOf, parseInput } from "./input.js";
import { isObject } from "./json.js";
import { isAgnaiCharacter, isWorldInfo } from "./shared.js";
/**
 * Tells which reader an unknown input is for (references/app-readers.md, "Telling the inputs apart"). Never throws.
 */
export function detectApp(input) {
    try {
        const bytes = bytesOf(input);
        if (bytes !== undefined) {
            const zip = readCharx(bytes);
            if (zip.ok) {
                if (zip.files.has("card.json") || zip.files.has("card_v4.json"))
                    return null;
                return zip.files.has("manifest.json") ? "byaf" : null;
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
