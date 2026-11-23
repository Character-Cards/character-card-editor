import { useMemo, useState, type KeyboardEvent } from "react";
import type { JsonObject } from "@ccedit/core";
import { VirtualList } from "../../layout/VirtualList.tsx";
import { entryMatches, entryTitle } from "./book.ts";

const ROW_HEIGHT = 40;
type Shown = "all" | "enabled" | "disabled";

export interface EntryListProps {
  entries: readonly JsonObject[];
  current: number | undefined;
  readOnly: boolean;
  onSelect(index: number): void;
  onAdd(): void;
  onDuplicate(index: number): void;
  onDelete(index: number): void;
  /** Move entry `from` one place up (-1) or down (+1) in the book's own order. */
  onMove(from: number, by: -1 | 1): void;
}

/** The virtualised entry list (§5.2): search over keys, comment and content, an enabled filter, and
 * add / duplicate / delete / reorder (buttons, or Alt+↑/↓ on a row). */
export function EntryList({ entries, current, readOnly, onSelect, onAdd, onDuplicate, onDelete, onMove }: EntryListProps) {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<Shown>("all");
  const visible = useMemo(
    () => entries.map((e, index) => ({ e, index })).filter(({ e }) =>
      entryMatches(e, query) && (shown === "all" || (shown === "enabled") === (e.enabled !== false))),
    [entries, query, shown],
  );
  const onRowKey = (ev: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (readOnly || !ev.altKey || (ev.key !== "ArrowUp" && ev.key !== "ArrowDown")) return;
    ev.preventDefault();
    onMove(index, ev.key === "ArrowUp" ? -1 : 1);
  };
  return (
    <div className="entry-list">
      <div className="list-filters">
        <input type="search" aria-label="Search keys, comment and content" placeholder="Search keys, comment, content"
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <label>
          Show{" "}
          <select value={shown} onChange={(e) => setShown(e.target.value as Shown)}>
            <option value="all">All entries</option>
            <option value="enabled">Enabled only</option>
            <option value="disabled">Disabled only</option>
          </select>
        </label>
      </div>
      <div className="list-actions">
        <button type="button" disabled={readOnly} onClick={onAdd}>Add entry</button>
        <button type="button" disabled={readOnly || current === undefined} onClick={() => current !== undefined && onDuplicate(current)}>Duplicate</button>
        <button type="button" disabled={readOnly || current === undefined} onClick={() => current !== undefined && onDelete(current)}>Delete</button>
      </div>
      <p className="hint">{visible.length} of {entries.length} entries</p>
      {visible.length > 0 && (
        <VirtualList count={visible.length} rowHeight={ROW_HEIGHT} label="Entries"
          getKey={(i) => `${visible[i]!.index}:${String(visible[i]!.e.id)}`}
          renderRow={(i) => {
            const { e, index } = visible[i]!;
            const off = e.enabled === false;
            return (
              <div className={`entry-row${index === current ? " current" : ""}`}>
                <button type="button" className={`entry-open${off ? " entry-off" : ""}`} aria-current={index === current ? "true" : undefined}
                  onClick={() => onSelect(index)} onKeyDown={(ev) => onRowKey(ev, index)}>
                  {entryTitle(e)}{off ? " (disabled)" : ""}
                </button>
                <button type="button" disabled={readOnly || index === 0} aria-label={`Move ${entryTitle(e)} up`} onClick={() => onMove(index, -1)}>↑</button>
                <button type="button" disabled={readOnly || index === entries.length - 1} aria-label={`Move ${entryTitle(e)} down`} onClick={() => onMove(index, 1)}>↓</button>
              </div>
            );
          }} />
      )}
    </div>
  );
}
