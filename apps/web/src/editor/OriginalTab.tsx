import { useEffect, useState } from "react";
import type { CardId, OriginalRecord } from "@ccedit/workspace";
import { useWorkspace } from "../state/WorkspaceContext.tsx";

/** The imported file as found. (Task 13 adds Download original, Reset and Re-upgrade.) */
export function OriginalTab({ id }: { id: CardId }) {
  const workspace = useWorkspace();
  const [original, setOriginal] = useState<OriginalRecord | undefined | null>(null);
  useEffect(() => {
    let live = true;
    void workspace.original(id).then((o) => { if (live) setOriginal(o); });
    return () => { live = false; };
  }, [workspace, id]);
  if (original === null) return <p role="status">Loading…</p>;
  if (original === undefined) return <p className="empty">The original file is missing.</p>;
  return (
    <dl className="original">
      <dt>File</dt><dd>{original.fileName}</dd>
      <dt>Source form</dt><dd>{original.form}</dd>
      <dt>Container</dt><dd>{original.container}</dd>
      <dt>Fingerprint (SHA-256)</dt><dd><code>{original.sha256}</code></dd>
    </dl>
  );
}
