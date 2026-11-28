import { versionOf, type Input } from "./detect.js";
import type { ReadOptions, ReadResult } from "./types.js";
/** Reads the card a V4 reader takes from a JSON, PNG or CHARX input (§4.1 to §4.3, §13.1). Never throws. */
export declare function read(input: Input, options?: ReadOptions | null): ReadResult;
export { versionOf };
