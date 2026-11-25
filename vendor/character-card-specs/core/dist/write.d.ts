import { type Asset, type Card } from "./types.js";
/** §4.1: the card object as UTF-8 JSON, two-space indent, one trailing newline. */
export declare function writeJson(card: Card): Uint8Array;
/**
 * §4.2: one tEXt chunk, keyword by version (ccv4, ccv3, or chara for V2), text = base64 of the compact UTF-8 JSON.
 * Old chara/ccv3/ccv4 chunks in the picture are removed. `chara-ext-asset_` chunks are kept for V2 and V3/3.1
 * cards (their `__asset:` URIs point at them; §4.2 "Assets in chunks (legacy)") and dropped for V4, because §4.2
 * says "A V4 file never has them". None are written: no asset list is taken here.
 */
export declare function writePng(card: Card, picture?: Uint8Array): Uint8Array;
/** §4.3: `card_v4.json` for V4, `card.json` for V3/3.1, then the assets in the order given. */
export declare function writeCharx(card: Card, assets?: Asset[]): Uint8Array;
