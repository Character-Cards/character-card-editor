import { type Input } from "./input.js";
import { type AppResult } from "./shared.js";
/**
 * Reads a SillyTavern world info file into a `lorebook_v3` file (references/app-readers.md, "SillyTavern world info").
 * `options.name` is the book's name, which SillyTavern takes from the file name. Never throws.
 */
export declare function readWorldInfo(input: Input, options?: {
    name?: string;
}): AppResult;
