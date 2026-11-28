/** What the precompiled validators (validators.generated.ts) need at run time, so the page ships no Ajv and does no
 * code generation. These stand in for ajv/dist/runtime/ucs2length and ajv/dist/runtime/equal. */
import { LANGUAGE_TAG_PATTERN, MAX_LANGUAGE_TAG } from "./pattern.ts";

/** An error as Ajv reports it (the fields core reads). */
export interface ValidationError {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  params: Record<string, unknown>;
  message?: string;
}

/** A precompiled validator: true when `data` is valid; otherwise false, with `errors` set. */
export interface Validator {
  (data: unknown): boolean;
  errors?: ValidationError[] | null;
}

/** The regular expression a precompiled validator tests a schema `pattern` with (Ajv's `code.regExp`; the generator,
 * tools/gen-validators.mjs, has the same function). For the language tag's pattern a text longer than MAX_LANGUAGE_TAG
 * doesn't match, and the pattern is not run on it (packages/CHOICES.md, "Validation, patterns"; the reference's
 * schemaRegExp in validate.ts). Any other pattern is a plain RegExp. */
export function schemaRegExp(pattern: string, flags: string): { test(s: string): boolean } {
  const re = new RegExp(pattern, flags);
  if (pattern !== LANGUAGE_TAG_PATTERN) return re;
  return { test: (s: string) => s.length <= MAX_LANGUAGE_TAG && re.test(s) };
}

/** String length in code points, as JSON Schema's minLength/maxLength count it. */
export function ucs2length(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

/** Deep equality of JSON values (for const, enum and uniqueItems). */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => equal(x, b[i]));
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
