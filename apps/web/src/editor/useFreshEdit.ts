import { useCallback, useRef } from "react";
import type { JsonObject, PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useEdit, useWorkspace } from "../state/WorkspaceContext.tsx";

/**
 * Card edits built from the card as it is when they run (`await workspace.card(id)`), one after another, so two
 * commits of one flush (two fields of one object) never build from the same stale copy. For a buffered field's
 * commit, call it directly (it runs inside a flush, so it must not flush). For a click, wrap it in useRun's run(),
 * which commits pending typing first and shows a failure. Never call flush() inside `build`. A commit queued before
 * the workspace reloaded rejects with CardReloadedError ("This card was reloaded; your last change wasn't applied.").
 */
export function useFreshEdit(id: CardId): (build: (card: JsonObject) => PatchOp[], label: string) => Promise<void> {
  const workspace = useWorkspace();
  const edit = useEdit(id);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback((build, label) => {
    // Read now, while the commit is queued: if the workspace reloads the card before the commit runs (another tab
    // edited), the commit is refused with CardReloadedError instead of landing on the reloaded copy (§3.1.2).
    const since = workspace.reloads;
    const next = tail.current.then(async () => {
      const fresh = await workspace.card(id);
      if (!fresh) return;
      await edit(build(fresh.card), label, { since });
    });
    tail.current = next.catch(() => undefined);
    return next;
  }, [workspace, id, edit]);
}
