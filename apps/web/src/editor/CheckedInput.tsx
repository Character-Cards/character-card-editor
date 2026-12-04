import { useCallback, useEffect, useRef, useState } from "react";
import { useFlushRegistry } from "../state/WorkspaceContext.tsx";

/** A one-line text committed on blur, Enter or flush, only when `check` finds no problem (shown inline, nothing
 * committed). Registers flush and discard like every buffered field. `trim` trims before checking and committing.
 * The input's accessible name is `ariaLabel`, else `label` (never the label's text, which includes the problem). */
export function CheckedInput({ label, ariaLabel, value, check, onCommit, readOnly, trim = false }: {
  label: string; ariaLabel?: string; value: string; check: (text: string) => string | undefined;
  onCommit: (text: string) => unknown; readOnly: boolean; trim?: boolean;
}) {
  const [text, setText] = useState(value);
  const [problem, setProblem] = useState<string | undefined>();
  const textRef = useRef(value);
  const valueRef = useRef(value);
  valueRef.current = value;
  const live = useRef({ check, onCommit, trim });
  live.current = { check, onCommit, trim };
  const read = () => (live.current.trim ? textRef.current.trim() : textRef.current);
  const change = (v: string) => { textRef.current = v; setText(v); };
  useEffect(() => { change(value); setProblem(undefined); }, [value]);
  const commit = useCallback(async () => {
    const t = read();
    if (t === valueRef.current) { setProblem(undefined); return; }
    const p = live.current.check(t);
    if (p !== undefined) { setProblem(p); return; }
    setProblem(undefined);
    valueRef.current = t; // a second flush before the new value arrives must not commit again
    await live.current.onCommit(t);
  }, []);
  const discard = useCallback(() => { change(valueRef.current); setProblem(undefined); }, []);
  const pending = useCallback(() => read() !== valueRef.current, []);
  const { register, report } = useFlushRegistry();
  useEffect(() => register(commit, discard, pending), [register, commit, discard, pending]);
  useEffect(() => () => { commit().catch(report); }, [commit, report]);
  return (
    <label>
      {label}
      <input type="text" aria-label={ariaLabel ?? label} value={text} readOnly={readOnly} aria-invalid={problem ? true : undefined}
        onChange={(e) => change(e.target.value)} onBlur={() => void commit()} onKeyDown={(e) => { if (e.key === "Enter") void commit(); }} />
      {problem && <span className="inline-error" role="alert">{problem}</span>}
    </label>
  );
}

const article = (noun: string) => (/^[aeiou]/i.test(noun) ? "An" : "A");

/** The check of a name among `others`: not empty, not taken, then `extra`. */
export const nameCheck = (noun: string, others: readonly string[], extra?: (t: string) => string | undefined) => (t: string): string | undefined =>
  t === "" ? `${article(noun)} ${noun} needs a name.` : others.includes(t) ? `Another ${noun} is already named ${t}.` : extra?.(t);
