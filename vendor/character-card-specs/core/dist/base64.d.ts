export declare function encodeBase64(bytes: Uint8Array): string;
/** Decodes base64, ignoring whitespace and `=` at the end; returns null on any other invalid character. Whitespace is
 * skipped where it stands: removing it first with a global `replace` cost V8 about 60 bytes of heap for each match, so
 * a 100 MB chunk of `Q ` took 2.3 GB (RESULT.audit7 T2). */
export declare function decodeBase64(text: string): Uint8Array | null;
