import { useEffect, useId, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { defaultTarget, type Change, type OutputFormat, type Target } from "@ccedit/core";
import type { CardId, ExportResult } from "@ccedit/workspace";
import { download } from "../download.ts";
import { hasEmbeddedMainIcon } from "./picture.ts";
import { mediaType } from "../media-type.ts";
import { useFlushRegistry, useLock, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";

const FORMATS: { value: OutputFormat; label: string }[] = [
  { value: "json", label: "JSON" },
  { value: "png", label: "PNG" },
  { value: "charx", label: "CHARX" },
];

const TARGETS: { value: Target; label: string }[] = [
  { value: "v4", label: "V4" },
  { value: "v4+v31", label: "V4 + V3.1" },
  { value: "v31", label: "V3.1" },
];

type V4Only = "keep" | "drop";
type Preview = { id: CardId; name: string; changes: Change[] } | { id: CardId; name: string; error: string };

/** Export the given cards in a chosen target: one card downloads one file, several download one zip. Before the
 * export, each card's changes (what V3.1 can't carry: kept, or dropped as a loss) are listed. */
export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const workspace = useWorkspace();
  const { flush } = useFlushRegistry();
  const { state: lockState, settled } = useLock();
  const summaries = useSummaries() ?? [];
  const [format, setFormat] = useState<OutputFormat>("json");
  const [target, setTarget] = useState<Target>(defaultTarget("json"));
  const [v4Only, setV4Only] = useState<V4Only>("keep");
  const [provenance, setProvenance] = useState(true);
  const [tidyMacros, setTidyMacros] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Preview[] | null>(null);
  /** Cards (of those without a stored picture) whose main icon is an embedded file the PNG writer can take. */
  const [embeddedIcon, setEmbeddedIcon] = useState<ReadonlySet<CardId>>(new Set());
  /** The `iconKey` the embedded-icon check last finished for: Export waits until it matches the current one. */
  const [iconsSettledFor, setIconsSettledFor] = useState<string | null>(null);
  const pngReasonId = useId();
  /** A read-only tab re-reads the store once each time the dialog opens (or the tab turns read-only), not on every
   * option toggled (§3.2.3). */
  const reloaded = useRef<Promise<void> | null>(null);
  useEffect(() => { reloaded.current = null; }, [open, lockState]);

  useEffect(() => {
    if (open) {
      setResult(null);
      setError(null);
    }
  }, [open]);

  const chosen = summaries.filter((s) => ids.includes(s.id));
  const lorebookOnly = chosen.length > 0 && chosen.every((s) => s.kind === "lorebook");
  const someLorebooks = !lorebookOnly && chosen.some((s) => s.kind === "lorebook");
  // PNG needs a main picture (phase 4 §2.5): the stored picture, or an embedded main icon (a CHARX card's).
  const withoutPicture = chosen.filter((s) => s.kind === "card" && !s.hasImage && !embeddedIcon.has(s.id));
  const pngOff = withoutPicture.length > 0;
  // Without a picture the dialog falls back to JSON with its default target (V4).
  const pngForced = !lorebookOnly && format === "png" && pngOff;
  const effective: OutputFormat = lorebookOnly || pngForced ? "json" : format;
  const chosenTarget: Target = pngForced ? defaultTarget("json") : target;
  // V4 + V3.1 has no JSON form, and lorebooks are JSON only.
  const companionOff = effective === "json";
  const effectiveTarget: Target = companionOff && chosenTarget === "v4+v31" ? "v4" : chosenTarget;
  const pending = chosen.filter((s) => s.pending > 0);
  const withErrors = chosen.filter((s) => s.errors > 0);
  const chosenKey = chosen.map((s) => `${s.id}:${s.updatedAt}`).join(",");

  // The cards (of those without a stored picture) whose embedded main icon is checked, by id and last edit, so an
  // edit that adds or removes the icon is checked again.
  const iconKey = chosen.filter((s) => s.kind === "card" && !s.hasImage).map((s) => `${s.id} ${s.updatedAt}`).join(",");
  useEffect(() => {
    if (!open || iconKey === "") {
      setEmbeddedIcon(new Set());
      setIconsSettledFor(iconKey);
      return;
    }
    let live = true;
    void (async () => {
      const found = new Set<CardId>();
      try {
        for (const entry of iconKey.split(",")) {
          const id = entry.slice(0, entry.indexOf(" "));
          const record = await workspace.card(id).catch(() => undefined);
          if (record && hasEmbeddedMainIcon(record.card)) found.add(id);
        }
      } finally {
        // Settled even if the check threw: Export must not stay disabled for good.
        if (live) {
          setEmbeddedIcon(found);
          setIconsSettledFor(iconKey);
        }
      }
    })();
    return () => { live = false; };
  }, [open, iconKey, workspace]);
  const iconsSettled = iconsSettledFor === iconKey;

  const pickFormat = (f: OutputFormat) => {
    setFormat(f);
    setTarget(defaultTarget(f));
  };

  // What the export would record per card for the current choice (workspace.previewExport), from the working copies
  // after the pending typing is committed.
  useEffect(() => {
    if (!open) {
      setPreviews(null);
      return;
    }
    let live = true;
    setPreviews(null);
    void (async () => {
      try {
        if (lockState === "read-only") {
          const reload = (reloaded.current ??= workspace.reload());
          try {
            await reload;
          } catch (e) {
            // A failed reload is not kept: the next change of option tries again.
            if (reloaded.current === reload) reloaded.current = null;
            throw e;
          }
        } else await flush();
      } catch {
        /* the export itself reports a failed commit */
      }
      const out: Preview[] = [];
      for (const s of chosen) {
        try {
          out.push({ id: s.id, name: s.name, changes: await workspace.previewExport(s.id, { format: effective, target: effectiveTarget, provenance, v4Only, tidyMacros }) });
        } catch (e) {
          out.push({ id: s.id, name: s.name, error: e instanceof Error ? e.message : String(e) });
        }
      }
      if (live) setPreviews(out);
    })();
    return () => { live = false; };
    // chosenKey stands for `chosen` (a new array each render).
  }, [open, effective, effectiveTarget, v4Only, provenance, tidyMacros, chosenKey, lockState, workspace, flush]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      // A running lock check (after a stall) ends first: it decides whether this tab's copies are current.
      if ((await settled()) === "read-only") {
        // Another tab edits: this tab's copies may be stale, so export what is stored now.
        await workspace.reload();
      } else {
        await flush();
        await workspace.flush();
      }
      const r = await workspace.exportCards(chosen.map((s) => s.id), { format: effective, target: effectiveTarget, provenance, v4Only, tidyMacros });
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
                  disabled={(lorebookOnly && f.value !== "json") || (f.value === "png" && pngOff)}
                  aria-describedby={f.value === "png" && pngOff && !lorebookOnly ? pngReasonId : undefined}
                  onChange={() => pickFormat(f.value)}
                />
                {f.label}
              </label>
            ))}
            {pngOff && !lorebookOnly && (
              <p id={pngReasonId} className="hint">
                Add a main picture in Assets to export as PNG{chosen.length > 1 ? ` (none yet: ${withoutPicture.map((s) => s.name || "(no name)").join(", ")})` : ""}.
              </p>
            )}
            {lorebookOnly && <p>Lorebooks are written as JSON only.</p>}
            {someLorebooks && <p>Lorebooks in the selection are written as JSON{effectiveTarget === "v4+v31" ? ", as V4" : ""}.</p>}
          </fieldset>
          <fieldset>
            <legend>Target</legend>
            {TARGETS.map((t) => (
              <label key={t.value}>
                <input
                  type="radio"
                  name="export-target"
                  value={t.value}
                  checked={effectiveTarget === t.value}
                  disabled={t.value === "v4+v31" && companionOff}
                  onChange={() => setTarget(t.value)}
                />
                {t.label}
              </label>
            ))}
            {companionOff && <p className="hint">V4 + V3.1 needs PNG or CHARX: JSON has no companion form.</p>}
          </fieldset>
          {effectiveTarget !== "v4" && (
            <fieldset>
              <legend>V4-only data</legend>
              <label>
                <input type="radio" name="export-v4only" value="keep" checked={v4Only === "keep"} onChange={() => setV4Only("keep")} />
                Keep it in the V3.1 card (under extensions.ccedit.v4)
              </label>
              <label>
                <input type="radio" name="export-v4only" value="drop" checked={v4Only === "drop"} onChange={() => setV4Only("drop")} />
                Drop it
              </label>
            </fieldset>
          )}
          <label>
            <input type="checkbox" checked={provenance} onChange={(e) => setProvenance(e.target.checked)} />
            Record where each card came from (provenance)
          </label>
          <label>
            <input type="checkbox" checked={tidyMacros} onChange={(e) => setTidyMacros(e.target.checked)} />
            Tidy macros (write {"{{User}}"} as {"{{user}}"})
          </label>
          {(effectiveTarget !== "v4" || previews?.some((p) => "error" in p || p.changes.length > 0)) && (
            <section aria-label="Export changes" className="export-preview">
              <h3>What the export changes</h3>
              {previews === null ? <p role="status">Checking…</p> : previews.map((p) => (
                <section key={p.id} aria-label={`Changes for ${p.name}`}>
                  <h4>{p.name}</h4>
                  {"error" in p ? <p role="alert">{p.error}</p>
                    : p.changes.length === 0 ? <p>Nothing changes.</p>
                    : (
                      <ul>
                        {p.changes.map((c) => (
                          <li key={c.id} className={`change-${c.kind}`}>
                            <strong>{c.kind === "loss" ? "Loss" : "Kept"}</strong> <code>{c.path}</code>: {c.message}
                          </li>
                        ))}
                      </ul>
                    )}
                </section>
              ))}
            </section>
          )}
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
            <button type="button" onClick={() => void run()} disabled={busy || chosen.length === 0 || previews === null || !iconsSettled}>Export</button>
            <Dialog.Close asChild><button type="button">Close</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
