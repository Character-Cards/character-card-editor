import { useEffect, useMemo, useRef, useState } from "react";
import type { CardId } from "@ccedit/workspace";
import { CodeField } from "../code/CodeField.tsx";
import { useRun } from "../panels/useRun.ts";
import { useCard, useFlushRegistry, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { planRawEdit } from "./raw-edit.ts";

/** The card as formatted JSON, read-only; "Edit raw" checks JSON and the V4 schema and applies as one undoable edit. */
export function RawJsonTab({ id }: { id: CardId }) {
  const workspace = useWorkspace();
  const record = useCard(id);
  const { readOnly } = useLock();
  const { register } = useFlushRegistry();
  const { error, run, clear } = useRun();
  // The draft is local text, not an edit: nothing reaches the card until Apply. It is dropped, never applied,
  // when the lock goes read-only (another tab edits now).
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const discard = useRef(() => {});
  discard.current = () => { setDraft(null); clear(); };
  // An open draft that differs from the card counts as unsaved work (leaving the page asks first).
  const changed = useRef(false);
  changed.current = draft !== null && record !== undefined && draft !== JSON.stringify(record.card, null, 2);
  useEffect(() => register(() => {}, () => discard.current(), () => changed.current), [register]);
  useEffect(() => { setDraft(null); }, [id]);
  const editing = draft !== null && !readOnly;
  const plan = useMemo(
    () => (editing && record ? planRawEdit(record.card, draft, record.kind) : undefined),
    [editing, draft, record],
  );
  if (!record) return <p role="status">Loading…</p>;
  const text = JSON.stringify(record.card, null, 2);

  const apply = async () => {
    if (draft === null || readOnly) return;
    setBusy(true);
    try {
      const ok = await run(async () => {
        // Built from the fresh card, after pending field drafts were committed.
        const fresh = await workspace.card(id);
        if (!fresh) throw new Error("The card is no longer in the workspace.");
        const p = planRawEdit(fresh.card, draft, fresh.kind);
        if (!p.ok) throw new Error(p.errors.join("; "));
        if (p.ops.length > 0) await workspace.edit(id, p.ops, "Edit raw JSON");
      });
      if (ok) setDraft(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="raw-json" aria-label="Raw JSON" data-path="">
      <div className="tab-actions">
        {editing ? (
          <>
            <button type="button" onClick={() => void apply()} disabled={busy || readOnly || !plan?.ok}>Apply</button>
            <button type="button" onClick={() => { setDraft(null); clear(); }}>Cancel</button>
          </>
        ) : (
          <button type="button" onClick={() => { clear(); setDraft(text); }} disabled={readOnly}>Edit raw</button>
        )}
      </div>
      {editing ? (
        <CodeField key="edit" label="Card JSON (editing)" language="json" value={draft} onChange={setDraft} />
      ) : (
        <CodeField key="view" label="Card JSON" language="json" value={text} onChange={() => {}} readOnly />
      )}
      {plan && !plan.ok && (
        <ul className="raw-errors" role="alert" aria-label="Errors">
          {plan.errors.map((e, i) => <li key={i}>{e}</li>)}
        </ul>
      )}
      {plan && plan.warnings.length > 0 && (
        <ul className="raw-warnings" aria-label="Lint findings">
          {plan.warnings.map((d, i) => <li key={i}>{d.severity}: {d.path} {d.message}</li>)}
        </ul>
      )}
      {error && <p role="alert">Not applied: {error}</p>}
    </section>
  );
}
