import { useFlushError } from "../state/WorkspaceContext.tsx";

/** A typed draft that couldn't be committed where nothing awaited the commit (card switch, page hidden, undo key). */
export function FlushErrorBanner() {
  const { error, dismiss } = useFlushError();
  if (!error) return null;
  return (
    <div className="banner banner-error" role="alert">
      <span>{error}</span>{" "}
      <button type="button" onClick={dismiss}>Dismiss</button>
    </div>
  );
}
