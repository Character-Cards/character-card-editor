import { useEffect, useState, type ReactNode } from "react";
import { Tabs } from "radix-ui";

const NARROW = "(max-width: 899px)";

function useNarrow(): boolean {
  const query = () => (typeof window.matchMedia === "function" ? window.matchMedia(NARROW) : undefined);
  const [narrow, setNarrow] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const mq = query();
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

export type Column = "list" | "editor" | "review";

/** Three columns (§5); below 900 px wide they become the tabs List / Editor / Review. Each new `show` switches the
 * narrow layout to its column (the app passes the Editor when a card or a field is opened). */
export function Columns({ list, editor, review, show }: { list: ReactNode; editor: ReactNode; review: ReactNode; show?: { column: Column; nonce: number } | undefined }) {
  const narrow = useNarrow();
  const [tab, setTab] = useState<Column>("list");
  useEffect(() => { if (show) setTab(show.column); }, [show]);
  if (!narrow) {
    return (
      <div className="columns">
        <section className="column column-list" aria-label="Cards">{list}</section>
        <section className="column column-editor" aria-label="Editor">{editor}</section>
        <section className="column column-review" aria-label="Review and problems">{review}</section>
      </div>
    );
  }
  return (
    <Tabs.Root className="columns-narrow" value={tab} onValueChange={(v) => setTab(v as Column)}>
      <Tabs.List aria-label="Panels" className="tab-list">
        <Tabs.Trigger value="list">List</Tabs.Trigger>
        <Tabs.Trigger value="editor">Editor</Tabs.Trigger>
        <Tabs.Trigger value="review">Review</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="list" className="column">{list}</Tabs.Content>
      <Tabs.Content value="editor" className="column">{editor}</Tabs.Content>
      <Tabs.Content value="review" className="column">{review}</Tabs.Content>
    </Tabs.Root>
  );
}
