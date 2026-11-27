import { isObject } from "./json.js";
/** Bytes (`Uint8Array`, `ArrayBuffer`, `ArrayBufferView`), JSON text, or a parsed JSON value. */
export type Input = Uint8Array | ArrayBuffer | ArrayBufferView | string | object;
/** The bytes of an input given as bytes (the same rule as the core's `detect`); `undefined` otherwise. */
export declare function bytesOf(input: unknown): Uint8Array | undefined;
export declare function firstNonSpace(b: Uint8Array): number;
/**
 * `value` is the parsed JSON (any type); `bad` means the input is no JSON; `deep` means nested too deeply.
 * `replaced` is set when the bytes had invalid UTF-8, each maximal invalid sequence read as one U+FFFD (packages/CHOICES.md, "JSON bytes").
 */
export type Parsed = {
    kind: "value";
    value: unknown;
    replaced?: boolean;
} | {
    kind: "bad";
} | {
    kind: "deep";
    value: unknown;
};
/**
 * Whether JSON text nests brackets deeper than the limit: a scan that skips strings and their escapes, so it decides
 * before any parse and whether or not the text is valid JSON.
 *
 * It gives the same answer as `text_too_deep` in packages/python/core/src/character_card_specs/json_util.py, whose
 * token pattern is `"(?:[^"\\]|\\.)*+"?|[\[\]{}]` (with `.` matching any character). A regular expression is not used
 * here because V8's matcher overflows on a single string of about 10 million characters. A string starts at a `"` and
 * reads characters, taking a backslash with the character after it, until an unescaped `"` closes it. A string that
 * reaches the end of the text first runs to the end, so no bracket after its opening quote counts (RESULT.kimi C7):
 * the scan stops there. Linear time. The tests hold a table of results made with the Python function.
 */
export declare function textTooDeep(text: string, max?: number): boolean;
/** The text of the warning for an input that was bytes with invalid UTF-8 (packages/CHOICES.md, "Warnings"). */
export declare const warningFor: (source: string) => string;
/** The `warnings` of a result: `{warnings: [...]}` when the input's bytes had invalid UTF-8, nothing otherwise. */
export declare const warningsOf: (parsed: Parsed) => {
    warnings?: string[];
};
/**
 * Reads an input as JSON: a string is JSON text; bytes are JSON when their first character after one optional byte
 * order mark and spaces, tabs or line ends is `{`; invalid UTF-8 is replaced, not refused; any other value is taken as a parsed JSON value.
 */
export declare function parseInput(input: unknown): Parsed;
/** JSON null counts as absent (Convention 1). */
export declare const present: (v: unknown) => boolean;
export { isObject };
