import { useEffect } from "react";
import { useFlushRegistry, useLock, useSelection, useWorkspace } from "./WorkspaceContext.tsx";

const TEXT_INPUTS = new Set(["text", "search", "email", "url", "tel", "number", "password"]);

/** Text-entry controls outside the card's editing fields (search, filters, dialogs) keep the browser's own undo.
 * Inside a field (an element under [data-path], or CodeMirror) the card undo stays in charge. */
function keepsNativeUndo(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.closest("[data-path], .cm-content")) return false;
  if (t instanceof HTMLTextAreaElement || t.isContentEditable) return true;
  return t instanceof HTMLInputElement && TEXT_INPUTS.has(t.type);
}

/** Ctrl/Cmd+Z undoes and Shift+Ctrl/Cmd+Z (or Ctrl+Y) redoes the selected card's last edit (§3.2). */
export function useUndoKeys(): void {
  const workspace = useWorkspace();
  const { current: cardId } = useSelection();
  const { readOnly } = useLock();
  const { flush, report } = useFlushRegistry();
  useEffect(() => {
    if (cardId === undefined || readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (keepsNativeUndo(e.target)) return;
      const key = e.key.toLowerCase();
      const redo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
      const undo = key === "z" && !e.shiftKey;
      if (!undo && !redo) return;
      e.preventDefault();
      // A burst still being typed becomes its own undo step first.
      flush().then(() => (redo ? workspace.redo(cardId) : workspace.undo(cardId))).catch(report);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [workspace, cardId, readOnly, flush, report]);
}
