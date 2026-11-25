export declare function encodeBase64(bytes: Uint8Array): string;
/** Decodes base64, ignoring whitespace; returns null on any other invalid character. */
export declare function decodeBase64(text: string): Uint8Array | null;
