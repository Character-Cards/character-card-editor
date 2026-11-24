import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DropdownMenu } from "radix-ui";
import type { SourceForm } from "@ccedit/core";
import { originOf, type CardId, type CardSummary } from "@ccedit/workspace";
import { useRun } from "../panels/useRun.ts";
import { useLock, useSelection, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
import { VirtualList } from "../layout/VirtualList.tsx";
import { PictureDialog } from "../picture/PictureDialog.tsx";
import { Thumbnail } from "./Thumbnail.tsx";
import { NO_FILTER, SORT_OPTIONS, filterSummaries, formLabel, isSortKey, loadSort, saveSort, sortSummaries, type ListFilter, type SortKey } from "./filter.ts";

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
  const [sort, setSort] = useState<SortKey>(loadSort);
  const [confirming, setConfirming] = useState(false);
  const [removeError, setRemoveError] = useState<string | undefined>();
  const { error: newError, run, clear: clearNewError } = useRun();
  const [picture, setPicture] = useState<{ id: CardId; label: string } | undefined>();
  const [pictureBytes, setPictureBytes] = useState<Uint8Array | undefined>();
  /** The thumbnail button the opening click came from, and its card, kept after the dialog closes for the focus return. */
  const pictureOpener = useRef<{ id: CardId; button: HTMLElement } | undefined>(undefined);

  // The remove dialog must not reopen by itself when this tab regains the lock.
  useEffect(() => { if (readOnly) setConfirming(false); }, [readOnly]);

  // The picture shown full size (§4): read when the dialog opens, and again when the card's picture is replaced while
  // it is open (reset or restore: imageRev); a missing one shows as a picture that can't be shown.
  const pictureRev = summaries?.find((s) => s.id === picture?.id)?.imageRev ?? 0;
  useEffect(() => { setPictureBytes(undefined); }, [picture]);
  useEffect(() => {
    if (picture === undefined) return;
    let live = true;
    void workspace.image(picture.id).then((b) => { if (live) setPictureBytes(b ?? new Uint8Array()); }, () => { if (live) setPictureBytes(new Uint8Array()); });
    return () => { live = false; };
  }, [workspace, picture, pictureRev]);

  /** The card's thumbnail button in the list, if its row is mounted (a virtual row may not be). */
  const rowButton = (id: CardId): HTMLElement | undefined => {
    const row = [...document.querySelectorAll<HTMLElement>(".card-row[data-card-id]")].find((r) => r.dataset.cardId === id);
    return row?.querySelector<HTMLElement>(".thumb-open") ?? row?.querySelector<HTMLElement>(".card-open") ?? undefined;
  };

  const all = summaries ?? [];
  const shown = useMemo(() => sortSummaries(filterSummaries(all, filter), sort), [all, filter, sort]);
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

  /** New menu: a blank card or lorebook, opened at once on its first tab (phase 4 §2.2). */
  const create = (kind: "card" | "lorebook") => void run(async () => {
    const id = await workspace.createBlank(kind);
    selection.selectCard(id);
    selection.setTab(kind === "card" ? "character" : "lorebook");
  });

  return (
    <div className="card-list">
      <div className="list-filters" role="group" aria-label="Filter cards">
        <input type="search" aria-label="Search name or creator" placeholder="Search name or creator"
          value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
        <label>
          Sort{" "}
          <select value={sort} onChange={(e) => { const key = e.target.value; if (isSortKey(key)) { setSort(key); saveSort(key); } }}>
            {SORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </label>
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
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button type="button" disabled={readOnly}>New</button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="menu" align="start">
              <DropdownMenu.Item className="menu-item" disabled={readOnly} onSelect={() => create("card")}>Blank card</DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" disabled={readOnly} onSelect={() => create("lorebook")}>Blank lorebook</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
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
              <div className={`card-row${current ? " current" : ""}`} data-card-id={s.id}>
                <input type="checkbox" aria-label={`Select ${s.name || "(no name)"}`} checked={checked.has(s.id)}
                  onChange={(e) => toggle(s.id, e.target.checked)} />
                {s.hasImage && (
                  <button type="button" className="thumb-open" aria-label={`View the picture of ${s.name || "(no name)"} full size`}
                    onClick={(e) => {
                      pictureOpener.current = { id: s.id, button: e.currentTarget };
                      setPicture({ id: s.id, label: `Picture of ${s.name || "(no name)"}` });
                    }}>
                    <Thumbnail summary={s} />
                  </button>
                )}
                <button type="button" className="card-open" aria-current={current ? "true" : undefined}
                  onClick={() => selection.selectCard(s.id)}>
                  {!s.hasImage && <Thumbnail summary={s} />}
                  <span className="card-text">
                    <span className="card-name">{s.name || "(no name)"}</span>
                    <span className="card-form">
                      {originOf(s) === "imported" ? formLabel(s.form) : <span className="badge badge-origin">{originOf(s)}</span>}
                      {s.kind === "lorebook" ? " · lorebook" : ""}
                      {s.item !== undefined ? ` · from ${s.item.fileName}` : ""}
                    </span>
                  </span>
                  <Badges s={s} />
                </button>
              </div>
            );
          }} />
      )}

      {newError !== undefined && (
        <p role="alert" className="notice notice-failed">
          <span aria-hidden="true">✖</span> {newError}{" "}
          <button type="button" className="link" onClick={clearNewError}>Dismiss</button>
        </p>
      )}

      {removeError !== undefined && (
        <p role="alert" className="notice notice-failed">
          <span aria-hidden="true">✖</span> {removeError}{" "}
          <button type="button" className="link" onClick={() => setRemoveError(undefined)}>Dismiss</button>
        </p>
      )}

      <PictureDialog open={picture !== undefined} onOpenChange={(open) => { if (!open) setPicture(undefined); }}
        bytes={pictureBytes} label={picture?.label ?? ""} opener={pictureOpener.current?.button}
        restoreFocus={() => (pictureOpener.current ? rowButton(pictureOpener.current.id) : undefined)} />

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
