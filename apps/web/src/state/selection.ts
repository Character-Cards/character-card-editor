import type { CardId } from "@ccedit/workspace";

/** The editor tabs of phase 2 §5.2 and phase 3 §5.1. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "assets" | "scripts" | "variables" | "locales" | "meta" | "picture" | "voice" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
  current: CardId | undefined;
  tab: EditorTab;
  path: string | undefined;
  /** Bumped on every openField, so clicking the same link twice focuses the field again. */
  nonce: number;
}

const CHARACTER_FIELDS = new Set([
  "name", "nickname", "description", "personality", "scenario", "mes_example", "system_prompt",
  "post_history_instructions", "creator_notes", "tags", "creator", "character_version",
]);
const GREETING_FIELDS = new Set(["first_mes", "alternate_greetings", "group_only_greetings"]);
const META_FIELDS = new Set([
  "rating", "content_warnings", "characters_adult", "license", "user_pov", "narration",
]);

/** The tab that shows a change's or diagnostic's path. Paths that are not V4 pointers (a source pointer of
 * step "unknown-keys" is still one; "" and binary keys are not) go to the Original tab. */
export function tabForPath(kind: "card" | "lorebook", path: string): EditorTab {
  if (!path.startsWith("/")) return "original";
  const segs = path.split("/");
  if (kind === "lorebook") return segs[1] === "data" ? "lorebook" : "raw";
  if (segs[1] !== "data") return "raw";
  const field = segs[2] ?? "";
  if (CHARACTER_FIELDS.has(field)) return "character";
  if (GREETING_FIELDS.has(field)) return "greetings";
  if (field === "character_book") return "lorebook";
  if (field === "appearance" || field === "picture_prompt") return "picture";
  if (field === "voice") return "voice";
  if (META_FIELDS.has(field) || (field === "extensions" && segs[3] === "ccedit")) return "meta";
  if (field === "variables") return "variables";
  if (field === "scripts") return "scripts";
  if (field === "assets") return "assets";
  if (field === "localizations" || field === "language") return "locales";
  return "raw";
}

/** The index of the lorebook entry a path points into, if any. */
export function entryIndexFromPath(kind: "card" | "lorebook", path: string | undefined): number | undefined {
  if (path === undefined) return undefined;
  const m = (kind === "card" ? /^\/data\/character_book\/entries\/(\d+)(?:\/|$)/ : /^\/data\/entries\/(\d+)(?:\/|$)/).exec(path);
  return m ? Number(m[1]) : undefined;
}

/** The element under `root` whose data-path is the longest prefix of `path` (segment-wise). */
export function fieldElement(root: ParentNode, path: string): HTMLElement | undefined {
  let best: HTMLElement | undefined;
  let bestLength = -1;
  for (const el of root.querySelectorAll<HTMLElement>("[data-path]")) {
    const p = el.dataset.path ?? "";
    const covers = path === p || path.startsWith(p + "/");
    if (covers && p.length > bestLength) {
      best = el;
      bestLength = p.length;
    }
  }
  return best;
}

/** Focus the field for `path` inside `root`: its first focusable control, else the element itself. */
export function focusField(root: ParentNode, path: string): boolean {
  const el = fieldElement(root, path);
  if (!el) return false;
  const target = el.querySelector<HTMLElement>("input, textarea, select, button, [contenteditable='true']") ?? el;
  for (let d = target.parentElement?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
  el.scrollIntoView?.({ block: "nearest" });
  target.focus();
  return true;
}
