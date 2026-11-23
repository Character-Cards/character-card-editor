import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import type { DiffEntry } from "@ccedit/core";
import type { CardId, OriginalRecord } from "@ccedit/workspace";
import { download } from "../download.ts";
import { mediaType } from "../media-type.ts";
import { useRun } from "../panels/useRun.ts";
import { useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { ReupgradeDiff } from "./ReupgradeDiff.tsx";

const payloadText = (p: OriginalRecord["payloads"][number]): string =>
  `${p.location}: ${p.chosen ? "read" : p.readable ? "ignored" : "unreadable"}`;

/** The imported file as it came in: facts, an unchanged download, reset, and re-upgrade with a diff. */
export function OriginalTab({ id }: { id: CardId }) {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const [original, setOriginal] = useState<OriginalRecord | undefined | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [entries, setEntries] = useState<DiffEntry[] | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setOriginal(null);
    setEntries(null);
    void workspace.original(id).then((o) => { if (live) setOriginal(o); });
    return () => { live = false; };
  }, [workspace, id]);

  if (original === null) return <p role="status">Loading…</p>;
  if (original === undefined) return <p role="alert">The original file of this card is missing.</p>;

  const downloadOriginal = async () => {
    setDownloadError(null);
    try {
      const file = await workspace.downloadOriginal(id);
      download(file.name, file.bytes, mediaType(file.name));
    } catch (e) {
      setDownloadError(`Download failed: ${(e as Error).message}`);
    }
  };
  const reset = async () => {
    if (await run(() => workspace.reset(id))) {
      setConfirmReset(false);
      setEntries(null);
    }
  };
  const reupgrade = () => run(async () => setEntries(await workspace.reupgrade(id)));

  return (
    <section className="original" aria-label="Original">
      <dl className="facts">
        <dt>File name</dt><dd>{original.fileName}</dd>
        <dt>Source form</dt><dd>{original.form}</dd>
        <dt>Spec version</dt><dd>{original.specVersion ? original.specVersion.join(".") : "none"}</dd>
        <dt>Container</dt><dd>{original.container}</dd>
        <dt>Payloads found</dt>
        <dd><ul>{original.payloads.map((p, i) => <li key={i}>{payloadText(p)}</li>)}</ul></dd>
        <dt>Fingerprint (SHA-256)</dt><dd><code title={original.sha256}>{original.sha256.slice(0, 16)}…</code></dd>
        <dt>Converter</dt><dd>{original.converter}</dd>
        <dt>Imported</dt><dd>{original.importedAt}</dd>
      </dl>
      <div className="tab-actions">
        <button type="button" onClick={() => void downloadOriginal()}>Download original</button>
        <button type="button" onClick={() => setConfirmReset(true)} disabled={readOnly}>Reset…</button>
        <button type="button" onClick={() => void reupgrade()} disabled={readOnly}>Re-upgrade</button>
      </div>
      {downloadError && <p role="alert">{downloadError}</p>}
      {error && !confirmReset && <p role="alert">{error}</p>}
      {entries && <ReupgradeDiff id={id} entries={entries} onEntries={setEntries} />}
      <Dialog.Root open={confirmReset} onOpenChange={setConfirmReset}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Reset this card?</Dialog.Title>
            <Dialog.Description>
              The original file is lifted again and replaces this card. Your edits since import are discarded and the
              undo history is cleared. The original file itself is not changed.
            </Dialog.Description>
            {error && <p role="alert">{error}</p>}
            <div className="dialog-actions">
              <button type="button" onClick={() => void reset()} disabled={readOnly}>Reset card</button>
              <Dialog.Close asChild><button type="button">Cancel</button></Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
