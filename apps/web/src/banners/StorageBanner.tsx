import type { StoreFallback } from "@ccedit/workspace";
import { useFailedSaves, useStorageMode, useWorkspace } from "../state/WorkspaceContext.tsx";
import { BackupButton } from "./BackupButton.tsx";

export const MEMORY_BANNER = "This browser won't let the editor keep data here. Nothing survives a reload — use Back up workspace.";
export const NEWER_BANNER = "This workspace was saved by a newer version of the editor; it is open read-only.";

/** Why the browser's storage isn't used, for the memory banner. */
export function fallbackText(fallback: StoreFallback): string {
  switch (fallback.reason) {
    case "no-indexeddb":
      return "Why: this browser offers no IndexedDB storage here.";
    case "probe-failed":
      return `Why: the browser refused a test write to its storage (${fallback.detail}).`;
    case "open-failed":
      return `Why: the editor's database couldn't be opened (${fallback.detail}).`;
    case "migration-failed":
      return `Why: the editor's database couldn't be upgraded to this version; it was left as it was (${fallback.detail}).`;
  }
}

/** §3.2 memory-mode banner (persistent), §4.3 newer-database notice and §4.2 save-failed banner. */
export function StorageBanner() {
  const mode = useStorageMode();
  const failed = useFailedSaves();
  const { readOnly, fallback } = useWorkspace();
  return (
    <>
      {readOnly && (
        <div className="banner banner-info" role="status">
          <span aria-hidden="true">🔒</span> <span>{NEWER_BANNER}</span> <BackupButton />
        </div>
      )}
      {mode === "memory" && (
        <div className="banner banner-warning" role="status">
          <span aria-hidden="true">⚠</span> <span>{MEMORY_BANNER}</span>
          {fallback && <> <span>{fallbackText(fallback)}</span></>} <BackupButton />
        </div>
      )}
      {failed.length > 0 && (
        <div className="banner banner-error" role="alert">
          <span aria-hidden="true">✖</span>{" "}
          <span>
            {failed.length === 1 ? "A change couldn't be saved." : `Changes to ${failed.length} cards couldn't be saved.`} The
            cards are still open here; back up the workspace so nothing is lost.
          </span>{" "}
          <BackupButton />
        </div>
      )}
    </>
  );
}
