import { isObject, listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "asset-rating-exceeds-card";
const RATINGS = ["general", "mature", "adult"] as const;
const rank = (r: unknown): number => RATINGS.indexOf(r as (typeof RATINGS)[number]);

/** The assets rated above the card (an unrated card counts below `general`): [index, rating]. */
function above(data: JsonObject): [number, string][] {
  const card = rank(data.rating);
  return listed(data.assets).flatMap((a, i) => (isObject(a) && rank(a.rating) > card ? [[i, a.rating as string] as [number, string]] : []));
}

/** V4 §7.8: a writer SHOULD rate the card at least as high as each asset; readers read it that high anyway. */
export const assetRatingExceedsCard: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    const card = typeof data.rating === "string" ? `the card's rating (${data.rating})` : "the card, which has no rating";
    return above(data).map(([i, r]): Diagnostic => ({ rule: ID, severity: "warning", path: `/data/assets/${i}/rating`, specRef: "§7.8",
      message: `This asset is rated ${r}, above ${card}; readers treat the card as ${r}.` }));
  },
  /** Raises the card's rating to its highest-rated asset's. */
  fix(doc, kind, d) {
    const data = cardData(doc, kind);
    const hits = data ? above(data) : [];
    if (!hits.some(([i]) => `/data/assets/${i}/rating` === d.path)) return undefined;
    const top = RATINGS[Math.max(...hits.map(([, r]) => rank(r)))]!;
    return [{ op: "add", path: "/data/rating", value: top }];
  },
};
