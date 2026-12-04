import type { Json } from "@ccedit/core";
import { CheckedInput } from "./CheckedInput.tsx";
import type { Writer } from "./writer.ts";

/** A value of the wrong type, shown as found as one line of JSON; editing it (valid JSON only) replaces it. */
export function JsonRow({ label, ariaLabel, value, writer, editLabel, readOnly }: {
  label: string; ariaLabel: string; value: Json; writer: Writer; editLabel: string; readOnly: boolean;
}) {
  return (
    <CheckedInput label={label} ariaLabel={ariaLabel} value={JSON.stringify(value)} readOnly={readOnly}
      check={(t) => { try { JSON.parse(t); return undefined; } catch { return "Not valid JSON."; } }}
      onCommit={(t) => writer.edit(() => JSON.parse(t) as Json, editLabel)} />
  );
}
