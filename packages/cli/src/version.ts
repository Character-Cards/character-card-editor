import { readFileSync } from "node:fs";

/** Replaced by esbuild's `define` (bundle.mjs) with packages/cli/package.json's "version". */
declare const __CCEDIT_VERSION__: string | undefined;

/** The published package's version. In the bundle it is the literal bundle.mjs defines from package.json; run from the
 * source (tests, dist/main.js from tsc) it is read from that same package.json, so no number is kept here. A test keeps
 * it equal to CORE_VERSION, so `ccedit --version` and the converter recorded in provenance never drift apart. */
export const CLI_VERSION: string =
  typeof __CCEDIT_VERSION__ === "string"
    ? __CCEDIT_VERSION__
    : (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
