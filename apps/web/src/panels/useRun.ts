import { useCallback, useState } from "react";
import { useFlushRegistry } from "../state/WorkspaceContext.tsx";

/** Runs a card-editing action after committing buffered field drafts; a failure is shown, never unhandled. */
export function useRun(): { error: string | undefined; run(action: () => Promise<unknown>): Promise<boolean>; clear(): void } {
  const { flush } = useFlushRegistry();
  const [error, setError] = useState<string | undefined>();
  const run = useCallback(async (action: () => Promise<unknown>) => {
    try {
      await flush();
      await action();
      setError(undefined);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, [flush]);
  const clear = useCallback(() => setError(undefined), []);
  return { error, run, clear };
}
