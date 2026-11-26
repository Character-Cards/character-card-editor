/**
 * Decorators (V4 §9.1), as the converter reads and writes them (§13.4 step 8).
 *
 * A decorator line is `@@name value`; a line starting `@@@` (or more `@`s) is a fallback (§9.2), and
 * `fallback` counts the `@`s beyond two. The value is everything after the first space, as it is.
 */
export interface Decorator {
    name: string;
    value: string;
    fallback: number;
}
export interface Run {
    lines: Decorator[];
    rest: string;
}
/**
 * Removes spaces (U+0020 only) from both ends, as Python's `str.strip(" ")` does. Index loops, not `/^ +| +$/g`:
 * that regex is tried at every position of a long run of spaces and is quadratic on one not at the end.
 */
export declare function trimSpaces(s: string): string;
/** Reads one line as a decorator, or returns null when it doesn't start with `@@`. */
export declare function parseLine(line: string): Decorator | null;
/** Writes one decorator line: `@@name` with no value, `@@name value` otherwise. */
export declare function formatLine(d: Decorator): string;
/**
 * §13.4 step 8: "A converter takes as decorators the lines starting with `@@` before the first other line that
 * isn't empty, and writes them as one run at the start (§9.1). Empty lines before the first of them and between
 * them are dropped; what follows the last of them is kept as it was."
 *
 * `rest` is the text after the line end of the last decorator line. With no decorators, it is `content`
 * unchanged.
 */
export declare function parseRun(content: string): Run;
/** The inverse of `parseRun` for what the converter writes: the run's lines, then the rest. */
export declare function formatRun(lines: readonly Decorator[], rest: string): string;
/**
 * §9.1: a list value is strings separated by commas, where `\,` is a comma inside an item and `\\` a
 * backslash; spaces around an item are not part of it. Any other backslash is kept as it is. An empty value, or
 * one of spaces only, is an empty list.
 */
export declare function splitList(value: string): string[];
/** §13.4 step 5: each comma inside a key is written `\,` and each backslash `\\`; joined with `,` and no space. */
export declare function joinList(items: readonly string[]): string;
