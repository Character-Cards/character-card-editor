import { type Input } from "./input.js";
export type AppFormat = "st-world-info" | "agnai" | "byaf";
/**
 * Tells which reader an unknown input is for (references/app-readers.md, "Telling the inputs apart"). Never throws.
 */
export declare function detectApp(input: Input, options?: {
    maxTotalBytes?: number | undefined;
} | null): AppFormat | null;
