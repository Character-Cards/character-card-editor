import { type Asset, type Card } from "./types.js";
export declare function writeJson(card: Card): Uint8Array;
/**
 * §4.2: one tEXt chunk, keyword by version (ccv4, ccv3, or chara for V2), text = base64 of the compact UTF-8 JSON.
 * Old chara/ccv3/ccv4 chunks in the picture are removed. `chara-ext-asset_` chunks are kept for V2 and V3/3.1
 * cards (their `__asset:` URIs point at them; §4.2 "Assets in chunks (legacy)") and dropped for V4, because §4.2
 * says "A V4 file never has them". None are written: no asset list is taken here.
 */
export declare function writePng(card: Card, picture?: Uint8Array): Uint8Array;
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
/** §4.3: `card_v4.json` for V4, `card.json` for V3/3.1, then the assets in the order given. */
export declare function writeCharx(card: Card, assets?: Asset[]): Uint8Array;
