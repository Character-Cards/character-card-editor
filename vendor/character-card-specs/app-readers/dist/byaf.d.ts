import type { Converted } from "character-card-specs";
/** `warnings` is present only when an entry that was read had invalid UTF-8 replaced (CHOICES.md, "Warnings"). */
/** Options for `readByaf` and `detectApp`, as for the core's `read` (packages/CHOICES.md, "CHARX, size limit",
 * "Card size limit"). */
export interface ByafOptions {
    maxTotalBytes?: number | undefined;
    maxCardBytes?: number | undefined;
}
export interface ByafResult {
    cards: Converted[];
    error?: string;
    warnings?: string[];
}
/**
 * Reads a Backyard archive (`.byaf`) into V3 cards, one per character (references/app-readers.md, "Backyard
 * archive"). The result holds one card for a version 1 archive; `error` is set, and `cards` empty, when the input is
 * refused. Never throws.
 */
export declare function readByaf(input: Uint8Array | ArrayBuffer | ArrayBufferView, options?: ByafOptions | null): ByafResult;
