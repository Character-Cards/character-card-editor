import { useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { NotEditorError, type CardId, type ImportResult } from "@ccedit/workspace";
import { useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { useBackUp } from "./useBackUp.ts";

type Answer = "replace" | "keep-both";
interface Conflict { name: string; answer: (a: Answer) => void; cancel: (reason?: string) => void }

const count = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;

/** Back up the whole workspace as a zip download, and restore one (adding cards; an id clash asks per card). */
export function BackupMenu() {
  const workspace = useWorkspace();
  const { readOnly, state: lockState } = useLock();
  const backUpNow = useBackUp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const names = useRef(new Map<string, string>());
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const backUp = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      await backUpNow();
    } catch (e) {
      setError(`Backup failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const ask = (id: CardId, name: string) => {
    names.current.set(`cards/${id}`, name);
    return new Promise<Answer>((resolve, reject) =>
      setConflict({
        name,
        answer: (a) => { setConflict(null); resolve(a); },
        // Dismissing the dialog cancels this card; workspace.restore reports it as failed and moves on.
        cancel: (reason = "dismissed") => { setConflict(null); reject(new Error(reason)); },
      }));
  };

  // Another tab took over: an open question can't be answered here any more (a "replace" now would overwrite
  // that tab's edits). It closes, and the restore stops at its next write (NotEditorError).
  useEffect(() => {
    if (lockState === "read-only") conflict?.cancel("this tab is no longer the editor");
  }, [lockState, conflict]);

  const restore = async (file: File) => {
    setBusy(true);
    setError(null);
    setResult(null);
    names.current.clear();
    try {
      setResult(await workspace.restore(new Uint8Array(await file.arrayBuffer()), ask));
    } catch (e) {
      setError(e instanceof NotEditorError ? `Restore stopped: ${e.message}` : `Restore failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backup-menu">
      <button type="button" onClick={() => void backUp()} disabled={busy}>Back up workspace</button>
      <button type="button" onClick={() => input.current?.click()} disabled={busy || readOnly}>Restore…</button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        hidden
        aria-label="Backup file to restore"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void restore(file);
        }}
      />
      {result && (
        <div role="status" className="restore-result">
          <p>Restored {count(result.imported.length)}.</p>
          {result.duplicates.length > 0 && (
            <p>Already in the workspace: {result.duplicates.map((d) => d.fileName).join(", ")}.</p>
          )}
          {result.failed.length > 0 && (
            <ul aria-label="Restore failures">
              {result.failed.map((f, i) => <li key={i}>{names.current.has(f.fileName) ? `${names.current.get(f.fileName)} (${f.fileName})` : f.fileName}: {f.reason}</li>)}
            </ul>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <Dialog.Root open={conflict !== null} onOpenChange={(o) => { if (!o) conflict?.cancel(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>This card is already here</Dialog.Title>
            <Dialog.Description>
              The backup holds “{conflict?.name}”, and a card with the same id is in this workspace. Replace it with
              the backup's copy, or keep both (the restored copy gets a new id)?
            </Dialog.Description>
            <div className="dialog-actions">
              <button type="button" onClick={() => conflict?.answer("replace")}>Replace</button>
              <button type="button" onClick={() => conflict?.answer("keep-both")}>Keep both</button>
              <button type="button" onClick={() => conflict?.cancel()}>Cancel</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
