import { useEffect, useState } from "react";
import type { CardId } from "@ccedit/workspace";
import { quickFix, validate, type Diagnostic } from "@ccedit/core";
import { useCard, useEdit, useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";
import { tabForPath } from "../state/selection.ts";
import { readablePath } from "./kept.ts";
import { useRun } from "./useRun.ts";

const RANK: Record<Diagnostic["severity"], number> = { error: 0, warning: 1, info: 2 };
const ICON: Record<Diagnostic["severity"], string> = { error: "✖", warning: "⚠", info: "ℹ" };

/** Errors first, then warnings, then notes; within a severity, by path (numbers in order). */
export function sortDiagnostics(list: readonly Diagnostic[]): Diagnostic[] {
  return [...list].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.path.localeCompare(b.path, "en", { numeric: true }));
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** §5.4 Problems: validate() diagnostics, refreshed 300 ms after edits stop, each linked to its field, with quick fixes. */
export function ProblemsPanel() {
  const { current: cardId, openField } = useSelection();
  const record = useCard(cardId);
  const workspace = useWorkspace();
  const edit = useEdit(cardId);
  const { readOnly } = useLock();
  const { error, run, clear } = useRun();
  const [result, setResult] = useState<{ id: CardId; card: unknown; list: Diagnostic[] } | undefined>();
  const card = record?.card;
  const kind = record?.kind;
  // The judgements still awaiting a decision, as one string so an equal list doesn't re-run validation.
  const pendingKey = JSON.stringify(record?.upgrade?.pending ?? []);

  useEffect(() => {
    if (!card || !kind) return;
    if (cardId === undefined) return;
    const pending = JSON.parse(pendingKey) as string[];
    const t = setTimeout(() => setResult({ id: cardId, card, list: sortDiagnostics(validate(card, kind, { pending })) }), 300);
    return () => clearTimeout(t);
  }, [card, kind, cardId, pendingKey]);
  useEffect(() => { clear(); }, [cardId, clear]);

  if (cardId === undefined) return <p className="empty">Select a card to see its problems.</p>;
  if (!record || !result || result.id !== cardId) return <p role="status">Checking…</p>;
  const list = result.list;
  if (list.length === 0) return <p className="empty">No problems found.</p>;
  const by = (s: Diagnostic["severity"]) => list.filter((d) => d.severity === s).length;

  // Pending typing is committed first and the fix is built from the card as it then is.
  const applyFix = (d: Diagnostic) => run(async () => {
    const fresh = await workspace.card(cardId);
    if (!fresh) return;
    const ops = quickFix(fresh.card, fresh.kind, d);
    if (!ops) throw new Error("This problem changed; no quick fix applies any more.");
    await edit(ops, `Quick fix: ${d.rule}`);
  });

  return (
    <div className="problems-panel">
      <p className="hint">{[count(by("error"), "error", "errors"), count(by("warning"), "warning", "warnings"), count(by("info"), "note", "notes")].join(", ")}</p>
      {error && <p role="alert" className="inline-error">{error}</p>}
      <ul className="problems" aria-label="Problems">
        {list.map((d, i) => {
          const fix = record.card === result.card ? quickFix(record.card, record.kind, d) : undefined;
          return (
            <li key={`${i}:${d.rule}:${d.path}`} className={`problem severity-${d.severity}`}>
              <span aria-hidden="true">{ICON[d.severity]}</span>
              <span className="visually-hidden">{d.severity}</span>
              <span>
                {d.message}{" "}
                <button type="button" className="link" onClick={() => openField(cardId, tabForPath(record.kind, d.path), d.path)}>
                  {readablePath(d.path)}
                </button>
                {d.specRef && <span className="hint"> ({d.specRef})</span>}
              </span>
              {fix && (
                <button type="button" disabled={readOnly} onClick={() => void applyFix(d)}>Quick fix</button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
