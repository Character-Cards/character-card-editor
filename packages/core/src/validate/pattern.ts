/** §13.4 step 4 (packages/CHOICES.md, "Step 4, form"): a key has the form `/pattern/flags` when it is a slash, a
 * pattern of at least one character, a slash and ECMAScript flag letters only. The pattern is not compiled, so
 * `/usr/bin` is plain text and `/(/i` is a pattern. */
export const isPatternForm = (text: string): boolean => /^\/[\s\S]+\/[dgimsuvy]*$/.test(text);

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
    return e instanceof Error ? e.message : String(e);
  }
}
