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
export interface Asset {
    path: string;
    bytes: Uint8Array;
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
