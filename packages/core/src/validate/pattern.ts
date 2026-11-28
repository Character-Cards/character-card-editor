import { isInstance } from "../caught.ts";

/** §13.4 step 4 (packages/CHOICES.md, "Step 4, form"): a key has the form `/pattern/flags` when it is a slash, a
 * pattern of at least one character, a slash and ECMAScript flag letters only. The pattern is not compiled, so
 * `/usr/bin` is plain text and `/(/i` is a pattern. */
export const isPatternForm = (text: string): boolean => /^\/[\s\S]+\/[dgimsuvy]*$/.test(text);

/** The V4 schema's LanguageTag pattern (its general shape of a BCP 47 tag). */
export const LANGUAGE_TAG_PATTERN = "^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$";
const LANGUAGE_TAG = new RegExp(LANGUAGE_TAG_PATTERN, "u");
/** A language tag longer than this many UTF-16 units is no language tag (packages/CHOICES.md, "Validation, patterns"):
 * the pattern is not run on it, as V8 recurses once per subtag of its `(-…)*` group. */
export const MAX_LANGUAGE_TAG = 255;

/** Whether `text` is a language tag as V4's schema has it, and at most MAX_LANGUAGE_TAG units long. Every check of a tag
 * in core goes through here or through the validators, which use the same rule (ajv-runtime.ts, schemaRegExp). */
export const isLanguageTag = (text: string): boolean => text.length <= MAX_LANGUAGE_TAG && LANGUAGE_TAG.test(text);

/** A `/pattern/flags` text (V4 §8.3, §11.3) split into its parts, or undefined when it doesn't have that shape. */
export function splitPattern(text: string): { pattern: string; flags: string } | undefined {
  const last = text.lastIndexOf("/");
  if (!text.startsWith("/") || last < 1) return undefined;
  return { pattern: text.slice(1, last), flags: text.slice(last + 1) };
}

/** Why `text` is not a valid ECMAScript `/pattern/flags`, or undefined when it compiles. The pattern is compiled,
 * never run (main §9.3). */
export function patternProblem(text: string): string | undefined {
  const parts = splitPattern(text);
  if (!parts) return "It is not written as /pattern/flags.";
  try {
    new RegExp(parts.pattern, parts.flags);
    return undefined;
  } catch (e) {
    return isInstance(e, Error) ? e.message : String(e);
  }
}
