import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

/** `line` without the spaces and tabs at its end. */
function trimLineEnd(line: string): string {
  let end = line.length;
  while (end > 0) {
    const c = line.charCodeAt(end - 1);
    if (c !== 32 && c !== 9) break;
    end--;
  }
  return end === line.length ? line : line.slice(0, end);
}

/** §6.5: NFC, line feeds only, spaces and tabs at line ends removed; first 16 hex chars of SHA-256. */
export function fingerprint(text: unknown): string {
  let t = typeof text === "string" ? text : "";
  t = t.normalize("NFC").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  // Trailing spaces and tabs removed with a loop: `/[ \t]+$/` is quadratic on a long run that does not end the line.
  t = t.split("\n").map(trimLineEnd).join("\n");
  return bytesToHex(sha256(new TextEncoder().encode(t))).slice(0, 16);
}

const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?(?:-(?:[a-z\d]{5,8}|\d[a-z\d]{3}))*$/i;

/** language_tag: a BCP 47 tag in its usual case, or null. */
export function languageTag(tag: string): string | null {
  const t = tag.trim();
  // A tag longer than 255 characters is no tag, and the pattern is not run on it (packages/CHOICES.md, "Validation,
  // patterns"; validate/pattern.ts MAX_LANGUAGE_TAG, which text.ts doesn't import to stay free of the validators).
  if (t.length > 255 || !LANGUAGE_TAG.test(t)) return null;
  const [first = "", ...rest] = t.split("-");
  const fixed = rest.map((p) =>
    p.length === 4 && /^[a-z]+$/i.test(p) ? p[0]!.toUpperCase() + p.slice(1).toLowerCase()
    : p.length === 2 ? p.toUpperCase()
    : p.toLowerCase(),
  );
  return [first.toLowerCase(), ...fixed].join("-");
}

const OLD_CHAR = /<(?:bot|char)>/gi;
const OLD_USER = /<user>/gi;
/** macros_for (§13.2 step 7): V3's placeholders as V4 macros; nothing else in angle brackets. */
export const macros = (text: string): string => text.replace(OLD_CHAR, "{{char}}").replace(OLD_USER, "{{user}}");

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
/** A number written as plain decimal text (Python float() for the forms cards use), or undefined. */
export function parseNumber(text: string): number | undefined {
  const t = text.trim();
  return DECIMAL.test(t) ? Number(t) : undefined;
}
