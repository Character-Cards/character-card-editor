import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { applyPatch, getAt, type Change, type Json } from "@ccedit/core";
import { editPath, originOf, type CardId, type CardRecord, type Decision } from "@ccedit/workspace";
import { useCard, useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";
import { tabForPath } from "../state/selection.ts";
import { download } from "../download.ts";
import { wordDiff } from "./textDiff.ts";
import { readablePath, whereKept } from "./kept.ts";
import { useRun } from "./useRun.ts";
import { ApplyDecisions } from "./ApplyDecisions.tsx";

const show = (v: Json | undefined): string => (v === undefined ? "(absent)" : JSON.stringify(v, null, 2));

/** Before → after: an inline word diff for two strings, the two values otherwise. */
export function ValueChange({ before, after }: { before: Json | undefined; after: Json | undefined }) {
  if (typeof before === "string" && typeof after === "string") {
    return (
      <p className="value diff" aria-label="Text change">
        {wordDiff(before, after).map((p, i) =>
          p.kind === "same" ? <span key={i}>{p.text}</span> : p.kind === "del" ? <del key={i}>{p.text}</del> : <ins key={i}>{p.text}</ins>)}
      </p>
    );
  }
  return (
    <div className="value-change">
      <div><span className="hint">Before</span><pre className="value">{show(before)}</pre></div>
      <div><span className="hint">After</span><pre className="value">{show(after)}</pre></div>
    </div>
  );
}

const STATUS: Record<"pending" | Decision["kind"], string> = { pending: "⚑ Pending", accept: "✓ Accepted", reject: "↺ Rejected", edit: "✎ Edited" };

/** Edit presets: the value now at the judgement's edit target (workspace editPath) and the value each
 * alternative would leave there. */
function presets(record: CardRecord, c: Change): { label: string; value: Json }[] {
  const path = editPath(c);
  const out: { label: string; value: Json }[] = [];
  const now = getAt(record.card, path);
  if (now !== undefined) out.push({ label: "Current value", value: now });
  for (const alt of c.alternatives ?? []) {
    try {
      const v = getAt(applyPatch(record.card, alt.apply), path);
      if (v !== undefined) out.push({ label: alt.label, value: v });
    } catch {
      // The card has changed so that this alternative no longer applies; it is not offered.
    }
  }
  return out;
}

function PathLink({ id, record, path }: { id: CardId; record: CardRecord; path: string }) {
  const selection = useSelection();
  return (
    <button type="button" className="link" title="Open this field"
      onClick={() => selection.openField(id, tabForPath(record.kind, path), path)}>{readablePath(path)}</button>
  );
}

type Run = (action: () => Promise<unknown>) => Promise<boolean>;

function Judgement({ id, record, change, pending, decision, readOnly, run }: {
  id: CardId; record: CardRecord; change: Change; pending: boolean; decision: Decision | undefined; readOnly: boolean; run: Run;
}) {
  const workspace = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | undefined>();
  const status = pending ? STATUS.pending : decision ? STATUS[decision.kind] : STATUS.accept;
  const apply = async () => {
    let value: Json;
    try {
      value = JSON.parse(draft) as Json;
    } catch {
      setError("Not valid JSON (a string needs quotes).");
      return;
    }
    setError(undefined);
    if (await run(() => workspace.editDecision(id, change.id, value))) setEditing(false);
  };
  return (
    <li className="change judgement" aria-label={change.message}>
      <p><PathLink id={id} record={record} path={change.path} /> {change.message} <span className="hint">({change.specRef})</span></p>
      <ValueChange before={change.before} after={change.after} />
      <p className="change-status">{status}</p>
      {pending && (
        <div className="field-row">
          <button type="button" disabled={readOnly} onClick={() => void run(() => workspace.accept(id, change.id))}>Accept</button>
          <button type="button" disabled={readOnly} onClick={() => void run(() => workspace.reject(id, change.id))}
            title={change.alternatives?.[0]?.label}>Reject</button>
          <button type="button" disabled={readOnly} aria-expanded={editing}
            onClick={() => {
              if (editing) { setEditing(false); return; }
              // Pending typing is committed first, so the draft starts from the card as it now is.
              void run(async () => {
                const fresh = await workspace.card(id);
                const now = fresh ? getAt(fresh.card, editPath(change)) : undefined;
                setDraft(now === undefined ? "" : JSON.stringify(now, null, 2));
                setError(undefined);
                setEditing(true);
              });
            }}>Edit</button>
        </div>
      )}
      {pending && editing && (
        <div className="decision-edit">
          <div className="field-row" role="group" aria-label="Presets">
            {presets(record, change).map((p, i) => (
              <button key={`${i}:${p.label}`} type="button" onClick={() => setDraft(JSON.stringify(p.value, null, 2))}>{p.label}</button>
            ))}
          </div>
          <textarea aria-label="Value (JSON)" value={draft} rows={4} onChange={(e) => setDraft(e.target.value)} />
          {error && <p role="alert" className="inline-error">{error}</p>}
          <div className="field-row">
            <button type="button" className="primary" disabled={readOnly} onClick={() => void apply()}>Apply</button>
            <button type="button" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      )}
    </li>
  );
}

function decisionsName(fileName: string | undefined): string {
  const base = (fileName ?? "card").replace(/\.[^./\\]+$/, "");
  return `${base}.decisions.json`;
}

/** §5.3 Review: changes grouped by step, losses with where they were kept, and the review footer. */
export function ReviewPanel() {
  const { current: cardId } = useSelection();
  const record = useCard(cardId);
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const [finishing, setFinishing] = useState(false);
  const { error, run, clear } = useRun();
  const [exportError, setExportError] = useState<string | undefined>();
  // Another card's failure does not stay on screen.
  useEffect(() => { clear(); setExportError(undefined); setFinishing(false); }, [cardId, clear]);

  if (cardId === undefined) return <p className="empty">Select a card to review its upgrade.</p>;
  if (!record) return <p role="status">Loading…</p>;
  // No original and no upgrade: nothing to review, and no decisions file to name after an original.
  if (originOf(record) !== "imported") return <p className="empty">This card was made in the editor, so there is no upgrade to review.</p>;
  const up = record.upgrade;
  if (!up) {
    return (
      <div className="review-panel">
        <p className="empty">The review of this card is finished. Its changes are part of the card now.</p>
        <div className="panel-footer"><ApplyDecisions cardId={cardId} /></div>
      </div>
    );
  }

  const pending = new Set(up.pending);
  const changes = up.report.changes;
  const steps = [...new Set(changes.filter((c) => c.kind !== "loss").map((c) => c.step))];
  const losses = changes.filter((c) => c.kind === "loss");

  const exportDecisions = async () => {
    try {
      const [bytes, original] = await Promise.all([workspace.decisionsFile(cardId), workspace.original(cardId)]);
      download(decisionsName(original?.fileName), bytes, "application/json");
      setExportError(undefined);
      return true;
    } catch (e) {
      setExportError(e instanceof Error ? e.message : String(e));
      return false;
    }
  };
  const finish = async (exportFirst: boolean) => {
    setFinishing(false);
    if (exportFirst && !(await exportDecisions())) return;
    await run(() => workspace.finishReview(cardId));
  };

  return (
    <div className="review-panel">
      <p className="hint">{pending.size === 0 ? "Nothing waits for a decision." : `${pending.size} ${pending.size === 1 ? "judgement waits" : "judgements wait"} for a decision.`}</p>
      {steps.map((step) => {
        const inStep = changes.filter((c) => c.step === step && c.kind !== "loss");
        const judgements = inStep.filter((c) => c.kind === "judgement");
        const quiet = inStep.filter((c) => c.kind !== "judgement");
        const open = judgements.filter((c) => pending.has(c.id)).length;
        return (
          <section key={step} className="review-step" aria-label={`Step ${step}`}>
            <h3>{step}</h3>
            {judgements.length > 0 && (
              <ul className="changes">
                {judgements.map((c) => (
                  <Judgement key={`${cardId}:${c.id}`} id={cardId} record={record} change={c} pending={pending.has(c.id)}
                    decision={up.decisions[c.id]} readOnly={readOnly} run={run} />
                ))}
              </ul>
            )}
            {quiet.length > 0 && (
              <details className="quiet">
                <summary>{quiet.length} {quiet.length === 1 ? "change" : "changes"} with nothing to decide</summary>
                <ul className="changes">
                  {quiet.map((c) => (
                    <li key={c.id} className="change">
                      <p><PathLink id={cardId} record={record} path={c.path} /> {c.message}</p>
                      {(c.before !== undefined || c.after !== undefined) && <ValueChange before={c.before} after={c.after} />}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {open > 0 && (
              <button type="button" disabled={readOnly} onClick={() => void run(() => workspace.acceptStep(cardId, step))}>Accept all in this step</button>
            )}
          </section>
        );
      })}

      {losses.length > 0 && (
        <section className="review-step losses" aria-label="Losses">
          <h3><span aria-hidden="true">⚠</span> Losses</h3>
          <p className="hint">Source data V4 has no place for. Each value is kept on the card, where shown.</p>
          <ul className="changes">
            {losses.map((c) => {
              const kept = whereKept(record.card, record.kind, c);
              return (
                <li key={c.id} className="change loss">
                  <p><PathLink id={cardId} record={record} path={c.path} /> {c.message}</p>
                  <pre className="value">{show(c.before)}</pre>
                  <p className="kept">
                    {kept
                      ? <>Kept in <PathLink id={cardId} record={record} path={kept.holder} /> under <code>{kept.key}</code></>
                      : "Not found in extensions.ccedit.original on this card."}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(error ?? exportError) && <p role="alert" className="inline-error">{error ?? exportError}</p>}
      <div className="panel-footer">
        <button type="button" onClick={() => void exportDecisions()}>Export decisions</button>
        <ApplyDecisions cardId={cardId} />
        <button type="button" className="primary" disabled={readOnly || pending.size > 0} onClick={() => setFinishing(true)}>Finish review</button>
      </div>

      <Dialog.Root open={finishing} onOpenChange={setFinishing}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Finish the review?</Dialog.Title>
            <Dialog.Description>
              The list of upgrade changes is dropped from the workspace, and this card's undo history is cleared:
              the decisions can no longer be undone. Export the decisions first to keep a record of them.
            </Dialog.Description>
            <div className="dialog-buttons">
              <Dialog.Close asChild><button type="button">Cancel</button></Dialog.Close>
              <button type="button" onClick={() => void finish(false)}>Finish without exporting</button>
              <button type="button" className="primary" onClick={() => void finish(true)}>Export decisions and finish</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
