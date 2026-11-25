import { type Input } from "./input.js";
import { type AppResult } from "./shared.js";
/**
 * Reads an Agnai character export (its own JSON form) into a V3 card (references/app-readers.md, "Agnai character").
 * Never throws.
 */
export declare function readAgnai(input: Input): AppResult;
