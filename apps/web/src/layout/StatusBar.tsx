import { useCallback, useEffect, useRef, useState } from "react";
import { CORE_VERSION } from "@ccedit/core";
import { useSaveState, useSelection, useStorageMode, useWorkspace } from "../state/WorkspaceContext.tsx";

export function formatBytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${u === 0 ? v : v.toFixed(1)} ${units[u]}`;
}

/** How long a workspace notice stays in the status bar. */
const NOTICE_MS = 8_000;

const SAVE_TEXT = { saved: "All changes saved", pending: "Saving…", failed: "Not saved — back up the workspace" } as const;

/** Storage mode, the current card's save state and storage used (§4.2). */
export function StatusBar() {
  const workspace = useWorkspace();
  const mode = useStorageMode();
  const { current: cardId } = useSelection();
  const save = useSaveState(cardId);
  /** Each card's latest workspace notice (a refused undo, say), each on its own timer; only the selected card's is shown. */
  const [notices, setNotices] = useState<Readonly<Record<string, string>>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const drop = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setNotices((prev) => {
      if (!(id in prev)) return prev;
      const { [id]: _gone, ...rest } = prev;
      return rest;
    });
  }, []);
  // Selecting another card clears the notice of the card left (the other card's own notice keeps its timer).
  useEffect(() => () => { if (cardId !== undefined) drop(cardId); }, [cardId, drop]);
  // A card's notice goes after NOTICE_MS (each new notice for that card restarts that). Not at the card's next
  // change or save: a refused undo is followed at once by the other undo's own change and save.
  useEffect(() => {
    const live = timers.current;
    const off = workspace.on((e) => {
      if (e.type !== "notice") return;
      clearTimeout(live.get(e.id));
      setNotices((prev) => ({ ...prev, [e.id]: e.message }));
      live.set(e.id, setTimeout(() => drop(e.id), NOTICE_MS));
    });
    return () => { off(); for (const t of live.values()) clearTimeout(t); live.clear(); setNotices({}); };
  }, [workspace, drop]);
  const [usage, setUsage] = useState<{ used: number; quota: number } | undefined>();
  useEffect(() => {
    let live = true;
    const load = () => void workspace.usage().then((u) => { if (live) setUsage(u); }, () => undefined);
    load();
    const off = workspace.on((e) => { if (e.type === "listChanged" || (e.type === "saveState" && e.state === "saved")) load(); });
    return () => { live = false; off(); };
  }, [workspace]);
  return (
    <footer className="status-bar" role="contentinfo">
      <span>{mode === "idb" ? "Stored in this browser" : "Memory only"}</span>
      {cardId !== undefined && <span aria-live="polite">{SAVE_TEXT[save]}</span>}
      {/* Always rendered: a live region that appears with its text already in it is often not announced. */}
      <span aria-live="polite" data-testid="status-notice">{cardId !== undefined ? (notices[cardId] ?? "") : ""}</span>
      <span>{usage ? `Storage used: ${formatBytes(usage.used)} of ${formatBytes(usage.quota)}` : "Storage used: unknown"}</span>
      <span data-testid="core-version">core {CORE_VERSION}</span>
    </footer>
  );
}
