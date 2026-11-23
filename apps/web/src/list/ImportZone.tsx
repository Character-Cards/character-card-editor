import { useEffect, useRef, useState } from "react";
import type { CardId, ImportResult } from "@ccedit/workspace";
import { useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";

interface Notice { key: string; kind: "failed" | "duplicate"; fileName: string; text: string; existing?: CardId }

const isEditable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select, [contenteditable='true']") !== null);

/** Import by drop anywhere, the Import button (many files) or pasted JSON (§5.1). Never asks for write access. */
export function ImportZone() {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const selection = useSelection();
  const input = useRef<HTMLInputElement>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const run = async (files: { name: string; bytes: Uint8Array }[]) => {
    if (files.length === 0) return;
    if (readOnly) {
      setNotices((n) => [...n, ...files.map((f): Notice => ({ key: `n${++seq.current}`, kind: "failed", fileName: f.name, text: "this tab is read-only" }))]);
      return;
    }
    setBusy(true);
    let result: ImportResult;
    try {
      result = await workspace.importFiles(files);
    } catch (e) {
      result = { imported: [], duplicates: [], failed: files.map((f) => ({ fileName: f.name, reason: e instanceof Error ? e.message : String(e) })) };
    } finally {
      setBusy(false);
    }
    const next: Notice[] = [
      ...result.failed.map((f): Notice => ({ key: `n${++seq.current}`, kind: "failed", fileName: f.fileName, text: f.reason })),
      ...result.duplicates.map((d): Notice => ({ key: `n${++seq.current}`, kind: "duplicate", fileName: d.fileName, text: "is already in the workspace", existing: d.existing })),
    ];
    if (next.length) setNotices((n) => [...n, ...next]);
    const first = result.imported[0];
    if (first !== undefined) selection.selectCard(first);
  };

  const fromFiles = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    await run(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  };

  // Stable listeners that always see the latest run().
  const latest = useRef({ fromFiles, run });
  latest.current = { fromFiles, run };

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const onEnter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const onLeave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const onOver = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      void latest.current.fromFiles(e.dataTransfer.files);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim().startsWith("{")) return;
      e.preventDefault();
      void latest.current.run([{ name: "pasted.json", bytes: new TextEncoder().encode(text) }]);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  const dismiss = (key: string) => setNotices((n) => n.filter((x) => x.key !== key));

  return (
    <div className="import-zone">
      <button type="button" onClick={() => input.current?.click()} disabled={readOnly || busy}>
        {busy ? "Importing…" : "Import"}
      </button>
      <input ref={input} type="file" multiple hidden data-testid="import-input" aria-label="Import card files"
        accept=".json,.png,.apng,.charx,application/json,image/png"
        onChange={(e) => { const files = e.target.files; void fromFiles(files).then(() => { e.target.value = ""; }); }} />
      <span className="hint">or drop files anywhere, or paste card JSON</span>
      {notices.length > 0 && (
        <ul className="import-notices" aria-label="Import problems">
          {notices.map((n) => (
            <li key={n.key} className={`notice notice-${n.kind}`}>
              <span aria-hidden="true">{n.kind === "failed" ? "✖" : "ℹ"}</span>{" "}
              <span>
                <strong>{n.fileName}</strong> {n.kind === "failed" ? `couldn't be imported: ${n.text}` : n.text}
              </span>
              {n.existing !== undefined && (
                <button type="button" className="link" onClick={() => selection.selectCard(n.existing)}>Show</button>
              )}
              <button type="button" className="link" aria-label={`Dismiss ${n.fileName}`} onClick={() => dismiss(n.key)}>Dismiss</button>
            </li>
          ))}
        </ul>
      )}
      {dragging && <div className="drop-overlay" aria-hidden="true">Drop files to import</div>}
    </div>
  );
}
