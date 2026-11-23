import { useState } from "react";
import { useFlushRegistry, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { useUpdate } from "../sw/updates.ts";

export const UPDATE_BANNER = "A new version of the editor is ready.";
export const UNSAVED_UPDATE = "Some changes couldn't be saved, so the editor didn't reload. Back up the workspace, then try again.";

/**
 * Shown while a new version waits (static build only). Reload commits every typed draft (flush registry), waits for
 * the lock to settle, writes every pending autosave, and only then lets the new version take over; a read-only tab
 * has nothing to save and just reloads (phase 4 §4.3).
 */
export function UpdateBanner() {
  const activate = useUpdate();
  const workspace = useWorkspace();
  const { settled } = useLock();
  const { flush } = useFlushRegistry();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  if (!activate) return null;
  const reload = async () => {
    setBusy(true);
    setError(undefined);
    try {
      // Wait for the lock first: `readOnly` is also true while a stalled tab is "checking", and that tab may still
      // be the editor with unsaved work.
      const state = await settled();
      if (state === "editor" && !workspace.readOnly) {
        await flush();
        await workspace.flush();
        if (workspace.unsaved().length > 0) throw new Error(UNSAVED_UPDATE);
      }
      activate();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <div className="banner banner-info" role="status">
      <span>{UPDATE_BANNER}</span>{" "}
      <button type="button" onClick={() => void reload()} disabled={busy}>{busy ? "Reloading…" : "Reload"}</button>
      {error && <span role="alert" className="inline-error">{error}</span>}
    </div>
  );
}
