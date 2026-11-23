import { useCallback } from "react";
import { download } from "../download.ts";
import { useFlushRegistry, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";

/**
 * Back up the workspace as a zip download. It first waits for a running lock check to end (lock.settled()); then a
 * read-only tab backs up what is stored now (another tab edits, so its own copies may be stale), and the editing
 * tab commits its drafts and writes its autosaves first. A draft that can't be committed is shown (the flush-error
 * banner) and the backup goes on with what is committed. Rejects with the reason when the backup can't be made.
 */
export function useBackUp(): () => Promise<void> {
  const workspace = useWorkspace();
  const { settled } = useLock();
  const { flush, report } = useFlushRegistry();
  return useCallback(async () => {
    if ((await settled()) === "read-only") {
      await workspace.reload();
    } else {
      await flush().catch(report);
      await workspace.flush();
    }
    const file = await workspace.backup();
    download(file.name, file.bytes, "application/zip");
  }, [workspace, settled, flush, report]);
}
