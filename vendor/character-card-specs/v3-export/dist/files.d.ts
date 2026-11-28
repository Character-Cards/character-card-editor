import { type Asset, type Card } from "character-card-specs";
/**
 * A PNG with a `ccv4` chunk (the card as given) and a `ccv3` chunk (its V3 export) before `IEND`. The picture's card
 * chunks, of any text kind, and its `chara-ext-asset_` chunks are removed; every other chunk stays in its place (the
 * core's `writePngWithText`, copied in png.ts, does this). Throws `CardError` when the export refuses the card, or the
 * picture is not a PNG.
 */
export declare function writePngWithV3(card: Card, picture?: Uint8Array): Uint8Array;
/**
 * A CHARX holding `card_v4.json`, `card.json`, then each asset in the order given, stored and dated 1980-01-01.
 * Throws `CardError` when the export refuses the card, an asset path is unsafe or given twice, or `assets` is not a
 * list of `{path, bytes}`.
 */
export declare function writeCharxWithV3(card: Card, assets?: Asset[]): Uint8Array;
