import { useLock } from "../state/WorkspaceContext.tsx";

/** §3.2 single editing tab: a second tab is read-only with a notice and "Take over". */
export function LockNotice() {
  const { blocked, takeOver } = useLock();
  if (!blocked) return null;
  return (
    <div className="banner banner-info" role="status">
      <span aria-hidden="true">🔒</span>{" "}
      <span>The editor is open in another tab. This tab is read-only.</span>{" "}
      <button type="button" onClick={takeOver}>Take over</button>
    </div>
  );
}
