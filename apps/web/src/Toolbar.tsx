import { useState } from "react";
import { BackupMenu } from "./backup/BackupMenu.tsx";
import { ExportDialog } from "./export/ExportDialog.tsx";
import { useSelection } from "./state/WorkspaceContext.tsx";

/** Workspace actions in the header: export the ticked cards (or else the open card), back up, restore. */
export function Toolbar() {
  const { selected, current } = useSelection();
  const ids = selected.length > 0 ? [...selected] : current !== undefined ? [current] : [];
  const [exporting, setExporting] = useState(false);
  return (
    <div className="toolbar" role="group" aria-label="Workspace actions">
      <button type="button" onClick={() => setExporting(true)} disabled={ids.length === 0}>Export…</button>
      <BackupMenu />
      <ExportDialog ids={ids} open={exporting} onOpenChange={setExporting} />
    </div>
  );
}
