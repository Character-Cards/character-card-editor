import { useId } from "react";
import type { JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useRun } from "../../panels/useRun.ts";
import { useLock, useSelection, useWorkspace } from "../../state/WorkspaceContext.tsx";
import { EXTRACT_BLOCKER_MESSAGE, extractBlocker } from "./book.ts";

/** Phase 4 §2.3: copy the card's lorebook into a new standalone lorebook (the card is not changed), then open it on
 * its Lorebook tab. Disabled, with the reason, when there is no book or the book has no entries. */
export function ExtractLorebook({ id, card }: { id: CardId; card: JsonObject }) {
  const workspace = useWorkspace();
  const selection = useSelection();
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const reasonId = useId();
  const blocker = extractBlocker(card);
  const extract = () => run(async () => {
    const book = await workspace.extractLorebook(id);
    selection.selectCard(book);
    selection.setTab("lorebook");
  });
  return (
    <div className="extract-lorebook">
      <div className="field-row">
        <button type="button" disabled={readOnly || blocker !== undefined} aria-describedby={blocker ? reasonId : undefined}
          onClick={() => void extract()}>Extract as standalone lorebook</button>
        {blocker && <span id={reasonId} className="hint">{EXTRACT_BLOCKER_MESSAGE[blocker]}</span>}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
