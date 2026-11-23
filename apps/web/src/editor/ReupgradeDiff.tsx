import type { DiffEntry, Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useRun } from "../panels/useRun.ts";
import { useLock, useWorkspace } from "../state/WorkspaceContext.tsx";

const show = (v: Json | undefined): string => (v === undefined ? "(not set)" : JSON.stringify(v, null, 2));

/**
 * Each field where the card differs from a fresh lift of its original, side by side. "Take this" applies one entry,
 * "Take all" every entry in diff order, each as one undoable edit; then the diff is computed again, since taking an
 * entry can shift the paths of the others (lorebook entries are matched by id).
 */
export function ReupgradeDiff({ id, entries, onEntries }: { id: CardId; entries: DiffEntry[]; onEntries: (entries: DiffEntry[]) => void }) {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const { error, run } = useRun();

  const take = (chosen: DiffEntry[]) => run(async () => {
    await workspace.takeReupgrade(id, chosen);
    onEntries(await workspace.reupgrade(id));
  });

  if (entries.length === 0) {
    return <p role="status">No differences: a fresh upgrade of the original gives this card as it is now.</p>;
  }
  return (
    <section className="reupgrade" aria-label="Re-upgrade differences">
      <div className="tab-actions">
        <button type="button" onClick={() => void take(entries)} disabled={readOnly}>Take all ({entries.length})</button>
      </div>
      <ul className="diff-list">
        {entries.map((entry) => (
          <li key={entry.path} aria-label={entry.path || "/"}>
            <h4><code>{entry.path || "/"}</code></h4>
            <div className="diff-sides">
              <figure>
                <figcaption>This card</figcaption>
                <pre>{show(entry.before)}</pre>
              </figure>
              <figure>
                <figcaption>Fresh upgrade</figcaption>
                <pre>{show(entry.after)}</pre>
              </figure>
            </div>
            <button type="button" onClick={() => void take([entry])} disabled={readOnly}>Take this</button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">Not applied: {error}</p>}
    </section>
  );
}
