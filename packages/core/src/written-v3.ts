/** What the V3 export writes for a number V4 reads in a clamped form: `talkativeness` (§5.5) and `depth_prompt.depth`
 * (§5.2). The export keeps the original under `extensions.ccedit.v4` (keep mode) and the lift puts it back when the
 * V3 card still holds exactly what these functions give for it. `+ 0` writes -0 as 0. */
export const writtenTalkativeness = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n) + 0;
export const writtenDepth = (n: number): number => (n < 0 ? 0 : Math.floor(n)) + 0;

/** The kept V4 pointers whose value the export rewrote, with the rewrite. */
export const REWRITTEN_ON_EXPORT: Readonly<Record<string, (n: number) => number>> = {
  "/data/talkativeness": writtenTalkativeness,
  "/data/depth_prompt/depth": writtenDepth,
};
