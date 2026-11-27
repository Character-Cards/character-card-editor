export type ReadErrorCode = "bad-png" | "bad-crc" | "bad-zip" | "bad-json" | "bad-base64" | "no-card" | "too-large" | "multiple" | "damaged" | "unsupported";

/** A file that can't be read as a card. The bytes are always kept by the caller. */
export class ReadError extends Error {
  readonly code: ReadErrorCode;
  /** "no-card" only: the file is a picture with no card chunk in any form (artwork, a SillyTavern sprite), as opposed
   * to one whose card is in a chunk form a reader may not read. A folder import counts such pictures as skipped. */
  readonly plainPicture: boolean;
  constructor(code: ReadErrorCode, message: string, options: { plainPicture?: boolean } = {}) {
    super(message);
    this.name = "ReadError";
    this.code = code;
    this.plainPicture = options.plainPicture ?? false;
  }
}

/** "not-v4" and "too-deep" are the V3 export's refusals (references/v3-export.md, Step 1); "not-finite" a number
 * that is not finite, which every writer refuses, or more than 1,000 of them, which the export refuses
 * (packages/CHOICES.md, "Writing, numbers", "Conversion, numbers"); "bigint" a BigInt, which no writer writes
 * ("Writing, numbers"); "not-object" a card that isn't a JSON object ("JSON"); "bad-png" a picture a writer refuses: its
 * first chunk is not a 13-byte IHDR, or it has more than 1,000,000 chunks ("PNG chunks"). */
export type WriteErrorCode = "no-image" | "bad-png" | "bad-format" | "bad-path" | "not-v4" | "too-deep" | "not-finite" | "bigint" | "not-object";

export class WriteError extends Error {
  readonly code: WriteErrorCode;
  constructor(code: WriteErrorCode, message: string) {
    super(message);
    this.name = "WriteError";
    this.code = code;
  }
}
