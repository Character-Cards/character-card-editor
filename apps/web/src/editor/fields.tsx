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

/** A number committed on blur, Enter or flush. Empty commits undefined (the field is removed) when `optional`.
 * Registers with the flush registry: a flush commits the typed number, a discard (lock lost) drops it. */
export function NumberInput({ label, value, onCommit, readOnly, optional = false, integer = true, min, max }: {
  label: string; value: number | undefined; onCommit: (v: number | undefined) => void | Promise<void>; readOnly: boolean;
  optional?: boolean; integer?: boolean; min?: number; max?: number;
}) {
  const shown = (v: number | undefined) => (v === undefined ? "" : String(v));
  const [text, setText] = useState(shown(value));
  const [invalid, setInvalid] = useState(false);
  const textRef = useRef(shown(value));
  const valueRef = useRef(value);
  valueRef.current = value;
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const rules = useRef({ optional, integer, min, max });
  rules.current = { optional, integer, min, max };
  const change = (v: string) => { textRef.current = v; setText(v); };
  useEffect(() => { textRef.current = shown(value); setText(shown(value)); setInvalid(false); }, [value]);
  const commit = useCallback(async () => {
    const { optional: opt, integer: int, min: lo, max: hi } = rules.current;
    const current = valueRef.current;
    const t = textRef.current.trim();
    if (t === "") {
      if (opt) { setInvalid(false); if (current !== undefined) await commitRef.current(undefined); }
      else change(shown(current));
      return;
    }
    const n = Number(t);
    const ok = Number.isFinite(n) && (!int || Number.isInteger(n)) && (lo === undefined || n >= lo) && (hi === undefined || n <= hi);
    if (!ok) { setInvalid(true); return; }
    setInvalid(false);
    if (n !== current) {
      valueRef.current = n; // a second flush before the new value arrives must not commit it again
      await commitRef.current(n);
    }
  }, []);
  const discard = useCallback(() => { change(shown(valueRef.current)); setInvalid(false); }, []);
  const pending = useCallback(() => textRef.current.trim() !== shown(valueRef.current).trim(), []);
  const { register, report } = useFlushRegistry();
  useEffect(() => register(commit, discard, pending), [register, commit, discard, pending]);
  useEffect(() => () => { commit().catch(report); }, [commit, report]);
  return (
    <label>
      {label}
      <input type="number" inputMode="numeric" value={text} readOnly={readOnly} aria-invalid={invalid || undefined}
        min={min} max={max} step={integer ? 1 : "any"}
        onChange={(e) => change(e.target.value)} onBlur={() => void commit()}
        onKeyDown={(e) => { if (e.key === "Enter") void commit(); }} />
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
  const pending = useCallback(() => draftRef.current.trim() !== "", []);
  const { register, report } = useFlushRegistry();
  useEffect(() => register(add, discard, pending), [register, add, discard, pending]);
  useEffect(() => () => { add().catch(report); }, [add, report]);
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

/** A select committed on change; "" is the option for an absent value. */
export function SelectInput({ label, path, value, options, onChange, readOnly }: {
  label: string; path: string; value: string; options: readonly { value: string; label: string }[];
  onChange: (v: string) => unknown; readOnly: boolean;
}) {
  return (
    <div className="field" data-path={path}>
      <label className="field-label">
        {label}
        <select value={value} disabled={readOnly} onChange={(e) => void onChange(e.target.value)}>
          {!options.some((o) => o.value === value) && <option value={value}>{value} (not a V4 value)</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    </div>
  );
}
