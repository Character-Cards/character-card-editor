import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { dictOf, pointer, type Json, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { useCard, useEdit, useFlushRegistry, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { Field } from "./fields.tsx";

type ListKey = "alternate_greetings" | "group_only_greetings";
const strings = (v: Json | undefined): string[] => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : "")) : []);

/** Ops that move item `from` to index `to` of a list (one edit, so one undo step). */
export function moveOps(list: ListKey, items: readonly string[], from: number, to: number): PatchOp[] {
  if (from === to || to < 0 || to >= items.length) return [];
  return [
    { op: "remove", path: pointer("data", list, from) },
    { op: "add", path: pointer("data", list, to), value: items[from]! },
  ];
}

function GreetingList({ id, list, title, singular, items, exists, firstMes }: {
  id: CardId; list: ListKey; title: string; singular: string; items: string[]; exists: boolean; firstMes: string | undefined;
}) {
  const edit = useEdit(id);
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const { flush } = useFlushRegistry();
  const dragFrom = useRef<number | undefined>(undefined);
  const [over, setOver] = useState<number | undefined>();
  const [focusIndex, setFocusIndex] = useState<number | undefined>();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusIndex === undefined) return;
    root.current?.querySelector<HTMLElement>(`[data-handle="${focusIndex}"]`)?.focus();
    setFocusIndex(undefined);
  }, [focusIndex, items]);

  // Structural edits first commit any text still being typed (so each is its own undo step), then build
  // their ops from the card as it is after that commit, never from render-time values.
  const run = async (build: (fresh: { items: string[]; exists: boolean; firstMes: string | undefined }) => PatchOp[], label: string) => {
    await flush();
    const record = await workspace.card(id);
    if (!record) return;
    const data = dictOf(record.card.data);
    const ops = build({
      items: strings(data[list]),
      exists: Array.isArray(data[list]),
      firstMes: typeof data.first_mes === "string" ? data.first_mes : undefined,
    });
    if (ops.length > 0) await edit(ops, label);
  };
  const move = async (from: number, to: number) => {
    await run((f) => moveOps(list, f.items, from, to), `Move ${singular}`);
    if (to >= 0 && to < items.length) setFocusIndex(to);
  };
  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    void move(i, e.key === "ArrowUp" ? i - 1 : i + 1);
  };
  const makeFirst = (i: number) => run((f) => (i >= f.items.length ? [] : [
    { op: "add", path: pointer("data", "first_mes"), value: f.items[i]! },
    { op: "replace", path: pointer("data", list, i), value: f.firstMes ?? "" },
  ]), "Make greeting first");
  const add = () => run((f) => [f.exists
    ? { op: "add", path: pointer("data", list, f.items.length), value: "" }
    : { op: "add", path: pointer("data", list), value: [""] }], `Add ${singular}`);
  const remove = (i: number) => run((f) => (i >= f.items.length ? [] : [{ op: "remove", path: pointer("data", list, i) }]), `Delete ${singular}`);

  return (
    <section className="greeting-list" aria-label={title} data-path={pointer("data", list)} ref={root}>
      <h3>{title}</h3>
      {items.length === 0 && <p className="empty">None.</p>}
      {items.map((g, i) => (
        <div key={i} className={`greeting${over === i ? " drag-over" : ""}`} data-path={pointer("data", list, i)}
          draggable={!readOnly}
          onDragStart={() => { dragFrom.current = i; }}
          onDragOver={(e) => { if (dragFrom.current !== undefined) { e.preventDefault(); setOver(i); } }}
          onDragLeave={() => setOver(undefined)}
          onDrop={(e) => {
            e.preventDefault();
            const from = dragFrom.current;
            dragFrom.current = undefined;
            setOver(undefined);
            if (from !== undefined) void move(from, i);
          }}
          onDragEnd={() => { dragFrom.current = undefined; setOver(undefined); }}>
          <button type="button" className="drag-handle" data-handle={i} disabled={readOnly}
            aria-label={`Move ${singular} ${i + 1} (Alt+Up / Alt+Down)`} onKeyDown={(e) => onHandleKey(e, i)}>⠿</button>
          <div>
            <BufferedCodeField label={`${title} ${i + 1}`} value={g} readOnly={readOnly}
              onCommit={(v) => edit([{ op: "replace", path: pointer("data", list, i), value: v }], `Edit ${singular}`)} />
            <div className="greeting-actions">
              {list === "alternate_greetings" && (
                <button type="button" disabled={readOnly} onClick={() => void makeFirst(i)}>Make first</button>
              )}
              <button type="button" disabled={readOnly} onClick={() => void remove(i)} aria-label={`Delete ${singular} ${i + 1}`}>Delete</button>
            </div>
          </div>
        </div>
      ))}
      <button type="button" disabled={readOnly} onClick={() => void add()}>Add {singular}</button>
    </section>
  );
}

/** §5.2 Greetings: first, alternate and group-only greetings; reorder by drag or Alt+↑/↓ on the handle. */
export function GreetingsTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const edit = useEdit(id);
  const { readOnly } = useLock();
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const firstMes = typeof data.first_mes === "string" ? data.first_mes : undefined;
  return (
    <div className="greetings-tab">
      <Field label="First message" path={pointer("data", "first_mes")}>
        <BufferedCodeField label="First message" value={firstMes ?? ""} readOnly={readOnly}
          onCommit={(v) => edit([{ op: "add", path: pointer("data", "first_mes"), value: v }], "Edit first message")} />
      </Field>
      <GreetingList id={id} list="alternate_greetings" title="Alternate greetings" singular="alternate greeting"
        items={strings(data.alternate_greetings)} exists={Array.isArray(data.alternate_greetings)} firstMes={firstMes} />
      <GreetingList id={id} list="group_only_greetings" title="Group-only greetings" singular="group-only greeting"
        items={strings(data.group_only_greetings)} exists={Array.isArray(data.group_only_greetings)} firstMes={firstMes} />
    </div>
  );
}
