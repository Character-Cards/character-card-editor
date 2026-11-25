/**
 * Copied from packages/ts/core/src/write.ts (not part of the core's public API), unchanged in behaviour.
 */
/**
 * Whether an asset path is refused (packages/CHOICES.md, "CHARX, asset paths"): one with a `\`, an empty, `.` or `..`
 * segment (so a leading or trailing `/`, and `//`, too), an empty path, or a root `card.json` or `card_v4.json`, in
 * any case.
 */
export function unsafeAssetPath(path) {
    if (path.includes("\\"))
        return true;
    if (path.split("/").some(seg => seg === "" || seg === "." || seg === ".."))
        return true;
    // A to Z fold to a to z, and nothing else does (not toLowerCase: U+017F and the Kelvin sign are not ASCII letters).
    const lower = path.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
    return lower === "card.json" || lower === "card_v4.json";
}
