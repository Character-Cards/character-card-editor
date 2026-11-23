import { useEffect } from "react";
import { useFlushRegistry, useLock, useSelection, useWorkspace } from "./WorkspaceContext.tsx";

/** Ctrl/Cmd+Z undoes and Shift+Ctrl/Cmd+Z (or Ctrl+Y) redoes the selected card's last edit (§3.2). */
export function useUndoKeys(): void {
  const workspace = useWorkspace();
  const { current: cardId } = useSelection();
  const { readOnly } = useLock();
  const { flush } = useFlushRegistry();
  useEffect(() => {
    if (cardId === undefined || readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // Search and filter boxes (any native text control) keep their own undo.
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select, [contenteditable='true']"))) return;
      const key = e.key.toLowerCase();
      const redo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
      const undo = key === "z" && !e.shiftKey;
      if (!undo && !redo) return;
      e.preventDefault();
      // A burst still being typed becomes its own undo step first.
      void flush().then(() => (redo ? workspace.redo(cardId) : workspace.undo(cardId)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [workspace, cardId, readOnly, flush]);
}
