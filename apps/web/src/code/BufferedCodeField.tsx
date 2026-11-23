import { useBuffered } from "../editor/useBuffered.ts";
import { CodeField } from "./CodeField.tsx";

/** A CodeField that commits once per burst of typing: 500 ms after the last change, on blur, on a flush
 * (undo keys, card switch, structural edits) and on unmount. Each commit is one workspace edit. */
export function BufferedCodeField({ value, onCommit, label, readOnly = false, debounceMs = 500 }: {
  value: string;
  onCommit: (text: string) => void | Promise<void>;
  label: string;
  readOnly?: boolean | undefined;
  debounceMs?: number | undefined;
}) {
  const buffer = useBuffered(value, onCommit, debounceMs);
  return <CodeField value={buffer.local} onChange={buffer.set} onBlur={() => void buffer.flush()} label={label} readOnly={readOnly} />;
}
