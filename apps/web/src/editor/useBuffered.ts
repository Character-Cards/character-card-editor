import { useCallback, useEffect, useRef, useState } from "react";
import { useFlushRegistry } from "../state/WorkspaceContext.tsx";

/** A text value typed locally and committed once per burst: `ms` after the last keystroke, on flush (undo,
 * card switch, structural edits) and on unmount. A new `value` from outside (undo, another view) replaces
 * the local text unless a burst is still pending. */
export function useBuffered(value: string, commit: (v: string) => void | Promise<void>, ms = 500) {
  const [local, setLocal] = useState(value);
  const text = useRef(value);
  const committed = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const flush = useCallback(async () => {
    if (timer.current !== undefined) {
      clearTimeout(timer.current);
      timer.current = undefined;
    }
    if (text.current === committed.current) return;
    committed.current = text.current;
    await commitRef.current(text.current);
  }, []);

  const set = useCallback((v: string) => {
    text.current = v;
    setLocal(v);
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), ms);
  }, [flush, ms]);

  useEffect(() => {
    if (timer.current !== undefined) return; // the user is typing; their burst wins
    committed.current = value;
    if (value !== text.current) {
      text.current = value;
      setLocal(value);
    }
  }, [value]);

  // Drop the draft without committing (the lock went read-only: another tab edits now).
  const discard = useCallback(() => {
    if (timer.current !== undefined) {
      clearTimeout(timer.current);
      timer.current = undefined;
    }
    text.current = committed.current;
    setLocal(committed.current);
  }, []);

  const { register } = useFlushRegistry();
  useEffect(() => register(flush, discard), [register, flush, discard]);
  useEffect(() => () => void flush(), [flush]);

  return { local, set, flush, pending: () => timer.current !== undefined };
}
