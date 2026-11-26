export type Version = "v1" | "v2" | "v3" | "v3.1" | "v4" | "lorebook_v3" | "lorebook_v4";
export type Container = "json" | "png" | "charx";
export type Card = Record<string, unknown>;
export interface Loss {
    pointer: string;
    kind: "dropped" | "kept" | "changed";
    rule: string;
}
/**
 * `error` is set only when the input could not be converted at all (it is nested deeper than the library takes):
 * then `card` is the input, unchanged and not copied, and `losses` is empty.
 */
export interface Converted {
    card: Card;
    losses: Loss[];
    error?: string;
}
/** `source` is "json" for a JSON file; the chunk keyword ("chara", "ccv3", "ccv4") for a PNG, or "zTXt:<keyword>" for a compressed chunk (card null); "card.json" or "card_v4.json" for a CHARX. */
export interface FoundCard {
    source: string;
    version: Version | null;
    card: unknown;
}
/**
 * `warnings` is present only when there is one: `PNG end chunk has a wrong checksum` first, for a PNG whose empty IEND
 * chunk has a wrong CRC, then one `invalid UTF-8 replaced in <source>` for each source that had invalid UTF-8 replaced.
 */
export interface DetectResult {
    container: Container | null;
    cards: FoundCard[];
    warnings?: string[];
}
/**
 * A file read from a card. `path` comes from the file and is untrusted: `unsafe` is set when it is a path the
 * writers refuse (packages/CHOICES.md, "CHARX, asset paths": `..`, a leading `/` or drive `C:`, `\`, a control
 * character, a card file's name in another case, …). Never join an unsafe path to a folder; a caller that extracts
 * files should also resolve each safe path and check that it stays inside its folder.
 */
export interface Asset {
    path: string;
    bytes: Uint8Array;
    unsafe?: true;
}
/** Options for `detect` and `read` (packages/CHOICES.md, "CHARX, size limit"). */
export interface ReadOptions {
    /**
     * Refuse a CHARX archive whose files hold more than this many bytes in all, by their declared sizes: no card is
     * read. Default `DEFAULT_MAX_TOTAL_BYTES` (512 MiB).
     */
    maxTotalBytes?: number | undefined;
    /**
     * Don't parse one card's JSON text longer than this many bytes: a JSON input, a PNG card chunk (by its base64 text,
     * 4 characters to 3 bytes) or a CHARX card file (by its declared size, before inflating). Such a card is read as JSON
     * that doesn't parse. Default `DEFAULT_MAX_CARD_BYTES` (8 MiB). Parsing costs many times the text's size.
     */
    maxCardBytes?: number | undefined;
}
export interface ReadResult {
    card: Card | null;
    version: Version | null;
    source: string | null;
    assets: Asset[];
    /**
     * Present only when a card is returned and there is a warning: `PNG end chunk has a wrong checksum` for a PNG whose
     * empty IEND chunk has a wrong CRC, then `invalid UTF-8 replaced in <source>` when the card's text was replaced.
     */
    warnings?: string[];
}
export interface ValidationError {
    pointer: string;
    message: string;
}
export interface ValidationResult {
    valid: boolean;
    errors: ValidationError[];
}
export declare class CardError extends Error {
    constructor(message: string);
}
