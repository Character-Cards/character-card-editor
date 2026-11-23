import { useLock } from "../state/WorkspaceContext.tsx";

export const LOST_UNSAVED =
  "Unsaved changes from before the pause were not kept: another tab took over editing while this tab was busy. That tab's edits are newer.";

/** §3.2 single editing tab: a second tab is read-only with a notice and "Take over". */
export function LockNotice() {
  const { blocked, checking, takeOver, lostUnsaved, dismissLostUnsaved } = useLock();
  const lost = lostUnsaved && (
    <div className="banner banner-warning" role="alert">
      <span>{LOST_UNSAVED}</span>{" "}
      <button type="button" onClick={dismissLostUnsaved}>Dismiss</button>
    </div>
  );
  if (checking) {
    return (
      <div className="banner banner-info" role="status">
        <span>This tab was busy for a moment; checking that no other tab took over editing…</span>
      </div>
    );
  }
  if (!blocked) return lost || null;
  return (
    <>
      {lost}
      <div className="banner banner-info" role="status">
        <span aria-hidden="true">🔒</span>{" "}
        <span>The editor is open in another tab. This tab is read-only.</span>{" "}
        <button type="button" onClick={takeOver}>Take over</button>
      </div>
    </>
  );
}
