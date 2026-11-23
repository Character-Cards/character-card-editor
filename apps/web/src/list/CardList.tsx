import { useEffect, useMemo, useState } from "react";
import { Dialog } from "radix-ui";
import type { SourceForm } from "@ccedit/core";
import type { CardSummary } from "@ccedit/workspace";
import { useLock, useSelection, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
import { VirtualList } from "../layout/VirtualList.tsx";
import { Thumbnail } from "./Thumbnail.tsx";
import { NO_FILTER, filterSummaries, formLabel, type ListFilter } from "./filter.ts";

const ROW_HEIGHT = 56;

function Badges({ s }: { s: CardSummary }) {
  return (
    <span className="badges">
      {s.pending > 0 && (
        <span className="badge badge-pending" title="Judgements waiting for review">
          <span aria-hidden="true">⚑</span> {s.pending} to review
        </span>
      )}
      {s.errors > 0 && (
        <span className="badge badge-error" title="Validation errors">
          <span aria-hidden="true">✖</span> {s.errors} {s.errors === 1 ? "error" : "errors"}
        </span>
      )}
    </span>
  );
}

export function CardList() {
  const summaries = useSummaries();
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const selection = useSelection();
  const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
  const [confirming, setConfirming] = useState(false);
  const [removeError, setRemoveError] = useState<string | undefined>();

  // The remove dialog must not reopen by itself when this tab regains the lock.
  useEffect(() => { if (readOnly) setConfirming(false); }, [readOnly]);

  const all = summaries ?? [];
  const shown = useMemo(() => filterSummaries(all, filter), [all, filter]);
  const forms = useMemo(() => [...new Set(all.map((s) => s.form))].sort() as SourceForm[], [all]);
  const checked = new Set(selection.selected);
  const checkedCards = all.filter((s) => checked.has(s.id));

  const toggle = (id: string, on: boolean) =>
    selection.setSelected(on ? [...selection.selected, id] : selection.selected.filter((x) => x !== id));

  const remove = async () => {
    if (readOnly) return;
    const ids = checkedCards.map((s) => s.id);
    const names = checkedCards.map((s) => s.name || "(no name)").join(", ");
    setConfirming(false);
    setRemoveError(undefined);
    try {
      await workspace.remove(ids);
      selection.setSelected([]);
    } catch (e) {
      setRemoveError(`Couldn't remove ${names}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="card-list">
      <div className="list-filters" role="group" aria-label="Filter cards">
        <input type="search" aria-label="Search name or creator" placeholder="Search name or creator"
          value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
        <label><input type="checkbox" checked={filter.needsReview} onChange={(e) => setFilter({ ...filter, needsReview: e.target.checked })} /> Needs review</label>
        <label><input type="checkbox" checked={filter.hasErrors} onChange={(e) => setFilter({ ...filter, hasErrors: e.target.checked })} /> Has errors</label>
        <label>
          Source form{" "}
          <select value={filter.form} onChange={(e) => setFilter({ ...filter, form: e.target.value as ListFilter["form"] })}>
            <option value="all">All</option>
            {forms.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
      </div>

      <div className="list-actions">
        <label>
          <input type="checkbox" aria-label="Select all shown"
            checked={shown.length > 0 && shown.every((s) => checked.has(s.id))}
            onChange={(e) => selection.setSelected(e.target.checked ? shown.map((s) => s.id) : [])} />{" "}
          {checkedCards.length > 0 ? `${checkedCards.length} selected` : "Select"}
        </label>
        <button type="button" disabled={readOnly || checkedCards.length === 0} onClick={() => setConfirming(true)}>Remove…</button>
      </div>

      {summaries === undefined ? (
        <p role="status">Loading cards…</p>
      ) : all.length === 0 ? (
        <p className="empty">No cards yet. Drop files anywhere, use Import, or paste card JSON.</p>
      ) : shown.length === 0 ? (
        <p className="empty">No card matches the filters.</p>
      ) : (
        <VirtualList count={shown.length} rowHeight={ROW_HEIGHT} label="Cards" getKey={(i) => shown[i]!.id}
          renderRow={(i) => {
            const s = shown[i]!;
            const current = s.id === selection.current;
            return (
              <div className={`card-row${current ? " current" : ""}`}>
                <input type="checkbox" aria-label={`Select ${s.name || "(no name)"}`} checked={checked.has(s.id)}
                  onChange={(e) => toggle(s.id, e.target.checked)} />
                <button type="button" className="card-open" aria-current={current ? "true" : undefined}
                  onClick={() => selection.selectCard(s.id)}>
                  <Thumbnail summary={s} />
                  <span className="card-text">
                    <span className="card-name">{s.name || "(no name)"}</span>
                    <span className="card-form">{formLabel(s.form)}{s.kind === "lorebook" ? " · lorebook" : ""}</span>
                  </span>
                  <Badges s={s} />
                </button>
              </div>
            );
          }} />
      )}

      {removeError !== undefined && (
        <p role="alert" className="notice notice-failed">
          <span aria-hidden="true">✖</span> {removeError}{" "}
          <button type="button" className="link" onClick={() => setRemoveError(undefined)}>Dismiss</button>
        </p>
      )}

      <Dialog.Root open={confirming && !readOnly} onOpenChange={setConfirming}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Remove {checkedCards.length === 1 ? "this card" : `these ${checkedCards.length} cards`}?</Dialog.Title>
            <Dialog.Description>
              Removing deletes each card and its kept original from this browser's workspace. Files on your disk are not touched.
            </Dialog.Description>
            <ul className="remove-names">
              {checkedCards.map((s) => <li key={s.id}>{s.name || "(no name)"}</li>)}
            </ul>
            <div className="dialog-buttons">
              <Dialog.Close asChild><button type="button">Cancel</button></Dialog.Close>
              <button type="button" className="danger" disabled={readOnly} onClick={() => void remove()}>Remove</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
