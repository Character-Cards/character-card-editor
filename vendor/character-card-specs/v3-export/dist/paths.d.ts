/**
 * Copied from packages/ts/core/src/write.ts (not part of the core's public API), unchanged in behaviour.
 */
/**
 * Whether an asset path is refused (packages/CHOICES.md, "CHARX, asset paths"): one with a `\`, an empty, `.` or `..`
 * segment (so a leading or trailing `/`, and `//`, too), an empty path, or a root `card.json` or `card_v4.json`, in
 * any case.
 */
export declare function unsafeAssetPath(path: string): boolean;
