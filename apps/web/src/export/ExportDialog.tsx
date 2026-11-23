import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import type { OutputFormat } from "@ccedit/core";
import type { CardId, ExportResult } from "@ccedit/workspace";
import { download } from "../download.ts";
import { mediaType } from "../media-type.ts";
import { useFlushRegistry, useLock, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";

const FORMATS: { value: OutputFormat; label: string }[] = [
  { value: "json", label: "JSON" },
  { value: "png", label: "PNG" },
  { value: "charx", label: "CHARX" },
];

/** Export the given cards as V4: one card downloads one file, several download one zip. */
export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const workspace = useWorkspace();
  const { flush } = useFlushRegistry();
  const { state: lockState } = useLock();
  const summaries = useSummaries() ?? [];
  const [format, setFormat] = useState<OutputFormat>("json");
  const [provenance, setProvenance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setResult(null);
      setError(null);
    }
  }, [open]);

  const chosen = summaries.filter((s) => ids.includes(s.id));
  const lorebookOnly = chosen.length > 0 && chosen.every((s) => s.kind === "lorebook");
  const someLorebooks = !lorebookOnly && chosen.some((s) => s.kind === "lorebook");
  const effective: OutputFormat = lorebookOnly ? "json" : format;
  const pending = chosen.filter((s) => s.pending > 0);
  const withErrors = chosen.filter((s) => s.errors > 0);

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      if (lockState === "read-only") {
        // Another tab edits: this tab's copies may be stale, so export what is stored now.
        await workspace.reload();
      } else {
        await flush();
        await workspace.flush();
      }
      const r = await workspace.exportV4(chosen.map((s) => s.id), { format: effective, provenance });
      for (const file of r.files) download(file.name, file.bytes, mediaType(file.name));
      setResult(r);
    } catch (e) {
      setError(`Export failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog">
          <Dialog.Title>Export cards</Dialog.Title>
          <Dialog.Description>
            {chosen.length === 0
              ? "Select cards in the list to export."
              : `${chosen.length} ${chosen.length === 1 ? "card" : "cards"}: ${chosen.map((s) => s.name).join(", ")}. ${chosen.length > 1 ? "They download as one zip." : ""}`}
          </Dialog.Description>
          <fieldset>
            <legend>Format</legend>
            {FORMATS.map((f) => (
              <label key={f.value}>
                <input
                  type="radio"
                  name="export-format"
                  value={f.value}
                  checked={effective === f.value}
                  disabled={lorebookOnly && f.value !== "json"}
                  onChange={() => setFormat(f.value)}
                />
                {f.label}
              </label>
            ))}
            {lorebookOnly && <p>Lorebooks are written as JSON only.</p>}
            {someLorebooks && <p>Lorebooks in the selection are written as JSON.</p>}
          </fieldset>
          <label>
            <input type="checkbox" checked={provenance} onChange={(e) => setProvenance(e.target.checked)} />
            Record where each card came from (provenance)
          </label>
          {pending.length > 0 && (
            <p role="status" className="warning">
              Warning: judgements still need review in {pending.map((s) => s.name).join(", ")}. They export with the
              converter's current readings.
            </p>
          )}
          {withErrors.length > 0 && (
            <p role="status" className="warning">
              Warning: {withErrors.map((s) => s.name).join(", ")} {withErrors.length === 1 ? "has" : "have"} errors
              (see Problems). Export still writes {withErrors.length === 1 ? "it" : "them"}.
            </p>
          )}
          {result && result.files.length > 0 && (
            <p role="status">Downloaded {result.files.map((f) => f.name).join(", ")}.</p>
          )}
          {result && result.failed.length > 0 && (
            <ul aria-label="Export failures" role="alert">
              {result.failed.map((f) => <li key={f.id}>{f.name}: {f.reason}</li>)}
            </ul>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" onClick={() => void run()} disabled={busy || chosen.length === 0}>Export</button>
            <Dialog.Close asChild><button type="button">Close</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
