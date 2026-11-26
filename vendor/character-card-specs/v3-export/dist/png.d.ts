/**
 * Copied from packages/ts/core/src/png.ts (not part of the core's public API), unchanged in behaviour: the signature,
 * the 1x1 picture, the chunk reader, CRC-32 and the chunk writer. The core's `writePngWithText` is not copied: it
 * keeps `iTXt` and `zTXt` card chunks, and the export's writer (files.ts) removes them (ruling R15).
 */
export declare const PNG_SIGNATURE: Uint8Array<ArrayBuffer>;
/** A 1x1 greyscale PNG; the same bytes as tiny_png() in scripts/make-container-fixtures.py. */
export declare const TINY_PNG: Uint8Array<ArrayBuffer>;
export interface Chunk {
    type: string;
    data: Uint8Array;
    keyword?: string;
    text?: string;
    compressed?: boolean;
}
/** `endCrcWrong` is set when the file's empty IEND chunk has a wrong CRC, which is read (packages/CHOICES.md, "PNG, damage"). */
export type ChunksResult = {
    ok: true;
    chunks: Chunk[];
    endCrcWrong?: true;
} | {
    ok: false;
    error: string;
};
/** CRC-32 (ISO 3309), as PNG chunks and ZIP entries use it, over the parts in order. */
export declare function crc32(parts: Uint8Array[]): number;
export declare function readChunks(bytes: Uint8Array): ChunksResult;
export declare function chunkBytes(type: string, data: Uint8Array): Uint8Array;
