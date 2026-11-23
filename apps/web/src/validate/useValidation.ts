import { createContext, useContext, useEffect, useState } from "react";
import type { Diagnostic, JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { sharedValidator, type Validator } from "./client.ts";

/** Lets a test (or another host) supply the validator; the app uses sharedValidator(). */
export const ValidatorContext = createContext<Validator | undefined>(undefined);
export const useValidator = (): Validator => useContext(ValidatorContext) ?? sharedValidator();

export interface Validation {
  id: CardId;
  /** The card object the result is for (compare with the record's to know it is current). */
  card: JsonObject;
  list: Diagnostic[];
  error?: string;
}

export const DEBOUNCE_MS = 300;

/** validate() of `card` in the Worker, 300 ms after it stops changing (main §8). A result that arrives after the
 * card, its kind or its pending judgements changed again is dropped. */
export function useValidation(id: CardId | undefined, card: JsonObject | undefined, kind: "card" | "lorebook" | undefined, pending: readonly string[]): Validation | undefined {
  const validator = useValidator();
  const [result, setResult] = useState<Validation | undefined>();
  // One string, so an equal pending list from a re-read record doesn't validate again.
  const pendingKey = JSON.stringify(pending);
  useEffect(() => {
    if (id === undefined || !card || !kind) return;
    let live = true;
    const t = setTimeout(() => {
      validator.validate(card, kind, JSON.parse(pendingKey) as string[]).then(
        (list) => { if (live) setResult({ id, card, list }); },
        (e: unknown) => { if (live) setResult({ id, card, list: [], error: e instanceof Error ? e.message : String(e) }); },
      );
    }, DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [validator, id, card, kind, pendingKey]);
  return result;
}
