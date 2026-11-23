import type { CardId } from "@ccedit/workspace";
import { useCard } from "../state/WorkspaceContext.tsx";

/** Raw JSON, read-only. (Task 13 adds "Edit raw".) */
export function RawJsonTab({ id }: { id: CardId }) {
  const record = useCard(id);
  if (!record) return <p role="status">Loading…</p>;
  return <pre className="value" data-path="" aria-label="Card JSON">{JSON.stringify(record.card, null, 2)}</pre>;
}
