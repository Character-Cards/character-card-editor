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

/** §2: the card list's sort orders. "edited" is newest first. The default is "name", the order the list had before
 * sorting existed (Workspace.summaries(): name, then id). */
export type SortKey = "edited" | "name" | "creator" | "problems" | "form";
export const DEFAULT_SORT: SortKey = "name";
export const SORT_OPTIONS: readonly { key: SortKey; label: string }[] = [
  { key: "edited", label: "Last edited" },
  { key: "name", label: "Name" },
  { key: "creator", label: "Creator" },
  { key: "problems", label: "Problems" },
  { key: "form", label: "Source form" },
];

const byText = (a: string, b: string): number => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
const byId = (a: CardSummary, b: CardSummary): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const noCreator = (s: CardSummary): number => (s.creator.trim() === "" ? 1 : 0);

const ORDERS: Record<SortKey, (a: CardSummary, b: CardSummary) => number> = {
  edited: (a, b) => (a.updatedAt > b.updatedAt ? -1 : a.updatedAt < b.updatedAt ? 1 : 0),
  name: () => 0,
  creator: (a, b) => noCreator(a) - noCreator(b) || byText(a.creator.trim(), b.creator.trim()),
  problems: (a, b) => b.errors - a.errors || b.pending - a.pending,
  form: (a, b) => byText(a.form, b.form),
};

export const isSortKey = (v: unknown): v is SortKey => typeof v === "string" && Object.hasOwn(ORDERS, v);

/** A sorted copy of `list` (no card is loaded); ties go by name, then id, so the order is stable. Compose as
 * sortSummaries(filterSummaries(list, f), key). An unknown key sorts as DEFAULT_SORT. */
export function sortSummaries(list: readonly CardSummary[], key: SortKey): CardSummary[] {
  const order = ORDERS[isSortKey(key) ? key : DEFAULT_SORT];
  return [...list].sort((a, b) => order(a, b) || byText(a.name, b.name) || byId(a, b));
}

const SORT_STORAGE_KEY = "ccedit.sort";

/** The remembered sort; missing, unknown or unreadable storage (private window, blocked) is the default. */
export function loadSort(): SortKey {
  try {
    const v = localStorage.getItem(SORT_STORAGE_KEY);
    return isSortKey(v) ? v : DEFAULT_SORT;
  } catch {
    return DEFAULT_SORT;
  }
}

export function saveSort(key: SortKey): void {
  try {
    localStorage.setItem(SORT_STORAGE_KEY, key);
  } catch {
    // Storage may be blocked; the choice then lasts for this page only.
  }
}
