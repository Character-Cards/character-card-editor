export type ReadErrorCode = "bad-png" | "bad-crc" | "bad-zip" | "bad-json" | "bad-base64" | "no-card" | "too-large" | "multiple" | "damaged" | "unsupported";

/** A file that can't be read as a card. The bytes are always kept by the caller. */
export class ReadError extends Error {
  readonly code: ReadErrorCode;
  constructor(code: ReadErrorCode, message: string) {
    super(message);
    this.name = "ReadError";
    this.code = code;
  }
}

export type WriteErrorCode = "no-image" | "bad-format" | "bad-path";

export class WriteError extends Error {
  readonly code: WriteErrorCode;
  constructor(code: WriteErrorCode, message: string) {
    super(message);
    this.name = "WriteError";
    this.code = code;
  }
}
