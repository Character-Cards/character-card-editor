import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { DecisionsFileError } from "@ccedit/core";
import { originOf, type CardId, type DecisionsApplied } from "@ccedit/workspace";
import { useLock, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
import { useRun } from "./useRun.ts";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The summary after applying: "Applied 12 of 40 decisions to 3 cards; 28 didn't match." (phase 4 §3.5). */
export const appliedSentence = (r: DecisionsApplied, nameOf: (id: CardId) => string = (id) => id): string => {
  const base = `Applied ${r.applied} of ${count(r.total, "decision", "decisions")} to ${count(r.cards, "card", "cards")}; ${r.unmatched} didn't match.`;
  // Cards whose apply threw were left as they were; the others went on.
  return r.failed.length === 0 ? base : `${base} Couldn't change ${r.failed.length} card(s): ${r.failed.map(nameOf).join(", ")}.`;
};

/**
 * Phase 4 §3.5: read a decisions file (main §10.1, what `ccedit upgrade --decisions` takes) and apply it to the open
 * card or to every imported card. Only pending judgements are decided; each changed card gets one undo step. A
 * malformed file, or one of another version, is refused with the reason and changes nothing.
 */
export function ApplyDecisions({ cardId }: { cardId: CardId }) {
  const workspace = useWorkspace();
  const summaries = useSummaries();
  const { readOnly } = useLock();
  const { error, run, clear } = useRun();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"card" | "all">("card");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DecisionsApplied | null>(null);

  // Another tab took over: nothing can be applied here now.
  useEffect(() => { if (readOnly) setOpen(false); }, [readOnly]);

  const start = () => {
    setScope("card");
    setFile(null);
    setResult(null);
    clear();
    setOpen(true);
  };

  /** The card's name from the summaries, or its id when no name is known. */
  const nameOf = (id: CardId) => summaries?.find((s) => s.id === id)?.name || id;

  const apply = async () => {
    if (!file || readOnly) return;
    const ids = scope === "card" ? [cardId] : (summaries ?? []).filter((s) => originOf(s) === "imported").map((s) => s.id);
    setBusy(true);
    setResult(null);
    try {
      await run(async () => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        try {
          setResult(await workspace.applyDecisionsFile(ids, bytes));
        } catch (e) {
          if (e instanceof DecisionsFileError) throw new Error(`This decisions file can't be used: ${e.message}. Nothing was changed.`);
          throw e;
        }
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" disabled={readOnly} onClick={start}>Apply decisions file…</button>
      <Dialog.Root open={open && !readOnly} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Apply a decisions file</Dialog.Title>
            <Dialog.Description>
              Decide pending judgements from a decisions file (one exported here, or used with ccedit upgrade
              --decisions). A decision applies only where the same step met the same value at the same place;
              judgements already decided stay as they are. Each changed card gets one undo step.
            </Dialog.Description>
            <fieldset>
              <legend>Apply to</legend>
              <label>
                <input type="radio" name="decisions-scope" checked={scope === "card"} onChange={() => setScope("card")} /> This card
              </label>
              <label>
                <input type="radio" name="decisions-scope" checked={scope === "all"} onChange={() => setScope("all")} /> Every imported card
              </label>
            </fieldset>
            <label className="field">
              <span className="field-label">Decisions file</span>
              <input type="file" accept=".json,application/json"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); clear(); }} />
            </label>
            {result && <p role="status">{appliedSentence(result, nameOf)}</p>}
            {error && <p role="alert">{error}</p>}
            <div className="dialog-actions">
              <button type="button" className="primary" disabled={readOnly || busy || file === null} onClick={() => void apply()}>Apply</button>
              <Dialog.Close asChild><button type="button">Close</button></Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
