import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useFlushRegistry } from "../state/WorkspaceContext.tsx";
import { useBuffered } from "./useBuffered.ts";

/** A labelled block whose data-path lets the Review and Problems panels bring it into view. */
export function Field({ label, path, children, hint }: { label: string; path: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="field" data-path={path}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

/** A one-line text input committed once per burst of typing (500 ms), on blur and on flush. */
export function TextInput({ label, value, onCommit, readOnly, path }: {
  label: string; value: string; onCommit: (v: string) => void | Promise<void>; readOnly: boolean; path: string;
}) {
  const buffer = useBuffered(value, onCommit);
  return (
    <div className="field" data-path={path}>
      <label className="field-label">
        {label}
        <input type="text" value={buffer.local} readOnly={readOnly} onChange={(e) => buffer.set(e.target.value)} onBlur={() => void buffer.flush()} />
      </label>
    </div>
  );
}

/** A number committed on blur or Enter. Empty commits undefined (the field is removed) when `optional`. */
export function NumberInput({ label, value, onCommit, readOnly, optional = false, integer = true, min, max }: {
  label: string; value: number | undefined; onCommit: (v: number | undefined) => void | Promise<void>; readOnly: boolean;
  optional?: boolean; integer?: boolean; min?: number; max?: number;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(value === undefined ? "" : String(value)); setInvalid(false); }, [value]);
  const commit = () => {
    const t = text.trim();
    if (t === "") {
      if (optional) { if (value !== undefined) void onCommit(undefined); setInvalid(false); }
      else { setText(value === undefined ? "" : String(value)); }
      return;
    }
    const n = Number(t);
    const ok = Number.isFinite(n) && (!integer || Number.isInteger(n)) && (min === undefined || n >= min) && (max === undefined || n <= max);
    if (!ok) { setInvalid(true); return; }
    setInvalid(false);
    if (n !== value) void onCommit(n);
  };
  return (
    <label>
      {label}
      <input type="number" inputMode="numeric" value={text} readOnly={readOnly} aria-invalid={invalid || undefined}
        min={min} max={max} step={integer ? 1 : "any"}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
      {invalid && <span className="inline-error">{integer ? "A whole number" : "A number"}{min !== undefined && max !== undefined ? ` from ${min} to ${max}` : ""}</span>}
    </label>
  );
}

/** A list of short strings as chips (tags, keys): Enter or "," adds the typed text, × removes one. */
export function ChipInput({ label, values, onAdd, onRemove, readOnly, path }: {
  label: string; values: readonly string[]; onAdd: (v: string) => void | Promise<void>; onRemove: (index: number) => void | Promise<void>;
  readOnly: boolean; path: string;
}) {
  const [draft, setDraft] = useState("");
  const draftRef = useRef("");
  const onAddRef = useRef(onAdd);
  onAddRef.current = onAdd;
  const change = (v: string) => { draftRef.current = v; setDraft(v); };
  // Commits the typed chip, if any (Enter, blur, a flush or unmount).
  const add = useCallback(async () => {
    const v = draftRef.current.trim();
    draftRef.current = "";
    setDraft("");
    if (v !== "") await onAddRef.current(v);
  }, []);
  const discard = useCallback(() => { draftRef.current = ""; setDraft(""); }, []);
  const { register } = useFlushRegistry();
  useEffect(() => register(add, discard), [register, add, discard]);
  useEffect(() => () => void add(), [add]);
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      void add();
    }
  };
  return (
    <div className="field" data-path={path}>
      <span className="field-label" id={`${path}-label`}>{label}</span>
      <div className="chips" role="group" aria-labelledby={`${path}-label`}>
        {values.map((v, i) => (
          <span className="chip" key={`${i}:${v}`}>
            {v}
            {!readOnly && <button type="button" aria-label={`Remove ${v}`} onClick={() => void onRemove(i)}>×</button>}
          </span>
        ))}
        {!readOnly && (
          <input type="text" aria-label={`Add to ${label}`} value={draft} placeholder="Add…"
            onChange={(e) => change(e.target.value)} onKeyDown={onKey} onBlur={() => void add()} />
        )}
      </div>
    </div>
  );
}
