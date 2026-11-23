import type { SourceForm } from "@ccedit/core";
import type { CardSummary } from "@ccedit/workspace";

export interface ListFilter { needsReview: boolean; hasErrors: boolean; form: SourceForm | "all"; search: string }
export const NO_FILTER: ListFilter = { needsReview: false, hasErrors: false, form: "all", search: "" };

/** §5.1 filters: needs review, has errors, source form; search by name and creator (case-insensitive). */
export function filterSummaries(list: readonly CardSummary[], f: ListFilter): CardSummary[] {
  const q = f.search.trim().toLocaleLowerCase();
  return list.filter((s) =>
    (!f.needsReview || s.pending > 0) &&
    (!f.hasErrors || s.errors > 0) &&
    (f.form === "all" || s.form === f.form) &&
    (q === "" || s.name.toLocaleLowerCase().includes(q) || s.creator.toLocaleLowerCase().includes(q)));
}

export const formLabel = (form: SourceForm): string => `${form} → V4`;
