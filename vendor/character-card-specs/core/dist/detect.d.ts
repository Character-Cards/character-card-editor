import type { NameMap } from "./names.js";
import type { Chunk } from "./png.js";
import type { DetectResult, ReadOptions, Version } from "./types.js";
/** Bytes (`Uint8Array`, `ArrayBuffer`, `DataView` or any typed array), a JSON string, or a parsed object. */
export type Input = Uint8Array | ArrayBuffer | ArrayBufferView | string | object;
/**
 * The bytes of an input given as bytes, as a `Uint8Array` over the same memory; `undefined` for a string or a
 * parsed object. An `ArrayBuffer` (what `await file.arrayBuffer()` gives in a browser), a `SharedArrayBuffer`, a
 * `DataView` and every typed array count as bytes. Checked by tag as well as `instanceof`, so values from another
 * realm (an iframe, a worker) count too.
 */
export declare function bytesOf(input: unknown): Uint8Array | undefined;
/**
 * §13.1: tells versions apart by `spec` (and `spec_version` for 3.1). "no `spec`, and `name` at the top level" is a
 * V1 card; a `spec` of `null` is read as absent (§2.3).
 */
export declare function versionOf(card: unknown): Version | null;
/**
 * A detect result, and for each of its `cards` (by index) whether its text had invalid UTF-8 replaced. With `full`,
 * the parsed container too, so `read` takes its assets without parsing the file again: a PNG's `chunks`, or a
 * CHARX's inflated `files` and the `names` of all its files, inflated or not.
 */
export interface Detected {
    result: DetectResult;
    replaced: boolean[];
    chunks?: Chunk[];
    files?: NameMap<Uint8Array>;
    names?: string[];
}
/**
 * §4.1 to §4.3: finds the container and every card in it. JSON nested deeper than `MAX_DEPTH` (a JSON input, a
 * chunk or a card file) is read as JSON that doesn't parse. Invalid UTF-8 in a source is replaced, not refused,
 * and `warnings` says so (packages/CHOICES.md, "Warnings"); it is absent when there is none. Never throws.
 */
export declare function detect(input: Input, options?: ReadOptions | null): DetectResult;
/** The default limit on the bytes of one card's JSON text (packages/CHOICES.md, "Card size limit"). */
export declare const DEFAULT_MAX_CARD_BYTES: number;
/**
 * Checks the size options; anything but a number from 0 up throws `TypeError`. Returns the card limit. `null` options
 * are no options, as Python's `None` is (RESULT.audit7 X8).
 */
export declare function checkedOptions(options?: ReadOptions | null): number;
export declare const warning: (source: string) => string;
/** The warning for a PNG whose empty IEND chunk has a wrong CRC (CHOICES.md, "PNG, damage"). */
export declare const END_CRC_WARNING = "PNG end chunk has a wrong checksum";
/**
 * `detect`, with the sources that had text replaced, for `read` to pick from. Its result's `warnings` holds only the
 * warning about the file itself (a PNG's end chunk), when there is one.
 */
export declare function detectWithSources(input: Input, options?: ReadOptions | null, full?: boolean): Detected;
