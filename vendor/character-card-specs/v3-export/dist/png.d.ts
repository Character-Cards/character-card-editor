export declare const PNG_SIGNATURE: Uint8Array<ArrayBuffer>;
/** A 1x1 greyscale PNG; the same bytes as tiny_png() in scripts/make-container-fixtures.py. */
export declare const TINY_PNG: Uint8Array<ArrayBuffer>;
export interface Chunk {
    type: string;
    data: Uint8Array;
    keyword?: string;
    /** The text of a tEXt card or asset chunk (`chara`, `ccv3`, `ccv4`, `chara-ext-asset_…`); other chunks have none. */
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
/**
 * Why a writer refuses a picture's chunks, or undefined when it takes them: the first must be an IHDR of 13 bytes, as
 * in every PNG. Without it, the file written was no PNG, though the readers here read it (RESULT.audit6 L3).
 */
export declare function pictureError(chunks: readonly Chunk[]): string | undefined;
/**
 * The chunks of a PNG, in order, up to and including IEND. With `onlyCards`, only the text chunks a reader takes cards
 * or assets from (`chara`, `ccv3`, `ccv4`, `chara-ext-asset_…`) are kept: a file of millions of other chunks then
 * costs no object for each (RESULT.audit2 A23). With `"cards"`, the asset chunks are left out too, their text not
 * decoded: `detect` needs none of them (RESULT.kimi C5). Every chunk's CRC is checked either way. A reader's card
 * chunks are capped, and its asset chunks apart from them; without `onlyCards`, the chunks of any kind are.
 */
export declare function readChunks(bytes: Uint8Array, onlyCards?: boolean | "cards"): ChunksResult;
export declare function chunkBytes(type: string, data: Uint8Array): Uint8Array;
/** Rewrites a PNG: drops existing card text chunks (and `chara-ext-asset_` chunks unless dropAssets is false), writes the new tEXt chunks just before IEND. Throws only on a bad picture, as one whose first chunk isn't a 13-byte IHDR is (RESULT.audit6 L3). */
export declare function writePngWithText(picture: Uint8Array, texts: {
    keyword: string;
    text: string;
}[], dropAssets?: boolean): Uint8Array;
