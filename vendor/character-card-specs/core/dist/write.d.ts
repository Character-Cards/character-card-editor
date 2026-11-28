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
 * For each path, whether it clashes with an earlier one: one is a folder of the other (`a` and `a/b.png`, up to
 * `assetPathKey`), so extracted, one of the two can't be written. The later path of each such pair is marked.
 * The keys are sorted once with `/` lowest, so every path under a folder comes right after it, and one pass with a
 * stack of open folders finds every pair: the cost is the keys' length and a sort, not an object per path segment
 * (RESULT.audit5 F2). The marks don't depend on the sort order, so Python gives the same.
 */
export declare function folderClashes(paths: readonly string[]): boolean[];
/**
 * Whether an asset `uri` names a file of the archive by a path the writers refuse: `embeded:` in any letter case
 * (schemes are case-insensitive) not followed by `//`, a path with a `%` (an escape could decode to `..` or `/`), or a
 * path `unsafeAssetPath` refuses (packages/CHOICES.md, "CHARX, asset paths").
 */
export declare function unsafeEmbeddedUri(uri: unknown): boolean;
/**
 * Bytes as the readers take them (CHOICES.md, "Byte inputs"): a `Uint8Array` (from any realm), another typed array or
 * a `DataView` (its bytes), or an `ArrayBuffer`. Anything else is undefined, and so is a buffer that was detached
 * (transferred to a worker, say) or a view of one: no view can be made of it, and the `TypeError` of trying is not what
 * a writer throws for bad input (RESULT.audit7 T6).
 */
export declare function bytesView(x: unknown): Uint8Array | undefined;
/**
 * Each asset read once, as `[path, bytes]`, and checked (CHOICES.md, "CHARX, asset paths"): a getter can't pass the
 * check with one value and be written with another (RESULT.audit5 L2). `cardFiles` are the archive's card files.
 * Throws `CardError` for an item that isn't `{path, bytes}`, an unsafe path, two paths that are one file, and a path
 * used as a file and as a folder.
 */
export declare function checkedAssets(assets: readonly unknown[], cardFiles: readonly string[]): [string, Uint8Array][];
/** §4.3: `card_v4.json` for V4, `card.json` for V3/3.1, then the assets in the order given. */
export declare function writeCharx(card: Card, assets?: Asset[]): Uint8Array;
