import { useEffect, useState } from "react";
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
  /** The latest workspace notice (a refused undo, say) and the card it names; shown only for the selected card. */
  const [notice, setNotice] = useState<{ id: string; message: string } | undefined>();
  useEffect(() => { setNotice(undefined); }, [cardId]);
  // It goes after NOTICE_MS (each new notice restarts that), or when another card is selected. Not at the card's next
  // change or save: a refused undo is followed at once by the other undo's own change and save.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = workspace.on((e) => {
      if (e.type !== "notice") return;
      setNotice({ id: e.id, message: e.message });
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(undefined), NOTICE_MS);
    });
    return () => { off(); clearTimeout(timer); };
  }, [workspace]);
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
      <span aria-live="polite" data-testid="status-notice">{notice !== undefined && notice.id === cardId ? notice.message : ""}</span>
      <span>{usage ? `Storage used: ${formatBytes(usage.used)} of ${formatBytes(usage.quota)}` : "Storage used: unknown"}</span>
      <span data-testid="core-version">core {CORE_VERSION}</span>
    </footer>
  );
}
