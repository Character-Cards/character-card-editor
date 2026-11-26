/**
 * Copied from packages/ts/core/src/write.ts (not part of the core's public API), unchanged in behaviour.
 */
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
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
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
 * Two asset paths that are the same file on a case-insensitive or normalising file system (`a.png` and `A.png`, NFC
 * and NFD `é.png`) have the same key: the path in NFC with A to Z folded to a to z.
 */
export function assetPathKey(path) {
    return path.normalize("NFC").replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
}
/**
 * Whether an asset `uri` names a file of the archive by a path the writers refuse: `embeded:` in any letter case
 * (schemes are case-insensitive) not followed by `//`, a path with a `%` (an escape could decode to `..` or `/`), or a
 * path `unsafeAssetPath` refuses (packages/CHOICES.md, "CHARX, asset paths").
 */
export function unsafeEmbeddedUri(uri) {
    if (typeof uri !== "string" || !/^embeded:/i.test(uri))
        return false;
    const rest = uri.slice("embeded:".length);
    return !rest.startsWith("//") || rest.includes("%") || unsafeAssetPath(rest.slice(2));
}
