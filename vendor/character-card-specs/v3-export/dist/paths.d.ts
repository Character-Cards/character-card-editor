/**
 * Copied from packages/ts/core/src/write.ts (not part of the core's public API), unchanged in behaviour.
 */
/**
 * Whether an asset path is refused (packages/CHOICES.md, "CHARX, asset paths"): one with a `\`, an empty, `.` or `..`
 * segment (so a leading or trailing `/`, and `//`, too), an empty path, a root `card.json` or `card_v4.json` in any
 * case, a control or format character (Unicode Cc, Cf), a lone surrogate, a `:`, a segment that ends in `.` or a space
 * or is a Windows device name (`CON`, `aux.png`), or one whose compatibility form (NFKC) is any of these.
 */
export declare function unsafeAssetPath(path: string): boolean;
/**
 * Two asset paths that are the same file on a case-insensitive or normalising file system (`a.png` and `A.png`, `é.png`
 * and `É.png`, NFC and NFD `é.png`) have the same key: the path in NFC, upper-cased then lower-cased with the full
 * Unicode mappings (so `ς` and `σ` meet too), in NFC again (RESULT.audit3 B19).
 */
export declare function assetPathKey(path: string): string;
/**
 * A check, path by path, of whether a path uses an earlier one as a folder, or is a folder of an earlier one (`a` and
 * `a/b.png`, up to `assetPathKey`): extracted, one of the two can't be written. A trie of the keys' segments, so a
 * path costs its length.
 */
export declare function folderClash(): (path: string) => boolean;
/**
 * Whether an asset `uri` names a file of the archive by a path the writers refuse: `embeded:` in any letter case
 * (schemes are case-insensitive) not followed by `//`, a path with a `%` (an escape could decode to `..` or `/`), or a
 * path `unsafeAssetPath` refuses (packages/CHOICES.md, "CHARX, asset paths").
 */
export declare function unsafeEmbeddedUri(uri: unknown): boolean;
