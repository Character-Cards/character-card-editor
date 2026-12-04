import { useEffect, useRef, type ReactNode } from "react";
import { Tabs } from "radix-ui";
import { originOf, type CardId } from "@ccedit/workspace";
import { useCard, useSelection } from "../state/WorkspaceContext.tsx";
import { focusField, type EditorTab } from "../state/selection.ts";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { AssetsTab } from "./AssetsTab.tsx";
import { CharacterTab } from "./CharacterTab.tsx";
import { GreetingsTab } from "./GreetingsTab.tsx";
import { LocalesTab } from "./locales/LocalesTab.tsx";
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
import { MetaTab } from "./MetaTab.tsx";
import { PictureTab } from "./PictureTab.tsx";
import { RawJsonTab } from "./RawJsonTab.tsx";
import { ScriptsTab } from "./ScriptsTab.tsx";
import { OriginalTab } from "./OriginalTab.tsx";
import { VoiceTab } from "./VoiceTab.tsx";
import { VariablesTab } from "./VariablesTab.tsx";

const CARD_TABS: readonly { tab: EditorTab; label: string }[] = [
  { tab: "character", label: "Character" },
  { tab: "greetings", label: "Greetings" },
  { tab: "lorebook", label: "Lorebook" },
  { tab: "assets", label: "Assets" },
  { tab: "scripts", label: "Scripts" },
  { tab: "variables", label: "Variables" },
  { tab: "locales", label: "Locales" },
  { tab: "meta", label: "Meta & rating" },
  { tab: "picture", label: "Picture" },
  { tab: "voice", label: "Voice" },
  { tab: "raw", label: "Raw JSON" },
  { tab: "original", label: "Original" },
];
const LOREBOOK_TABS = CARD_TABS.filter((t) => t.tab === "lorebook" || t.tab === "raw" || t.tab === "original");

/** Each tab's content. */
const PANES: Record<EditorTab, (id: CardId) => ReactNode> = {
  character: (id) => <CharacterTab id={id} />,
  greetings: (id) => <GreetingsTab id={id} />,
  lorebook: (id) => <LorebookTab id={id} />,
  assets: (id) => <AssetsTab id={id} />,
  scripts: (id) => <ScriptsTab id={id} />,
  variables: (id) => <VariablesTab id={id} />,
  locales: (id) => <LocalesTab id={id} />,
  meta: (id) => <MetaTab id={id} />,
  picture: (id) => <PictureTab id={id} />,
  voice: (id) => <VoiceTab id={id} />,
  raw: (id) => <RawJsonTab id={id} />,
  original: (id) => <OriginalTab id={id} />,
};

/** The editor tabs of §5.2 for one card. The tab follows the selection; opening a field focuses it. */
export function EditorTabs({ id }: { id: CardId }) {
  const record = useCard(id);
  const selection = useSelection();
  const content = useRef<HTMLDivElement>(null);

  const all = record?.kind === "lorebook" ? LOREBOOK_TABS : CARD_TABS;
  // A record made in the editor has no original file: no Original tab (phase 4 §2.4).
  const tabs = record && originOf(record) !== "imported" ? all.filter((t) => t.tab !== "original") : all;
  const tab = tabs.some((t) => t.tab === selection.tab) ? selection.tab : tabs[0]!.tab;

  // Bring the selected field into view once its tab (and, in the lorebook, its entry) has rendered.
  useEffect(() => {
    const path = selection.path;
    if (path === undefined || !record) return;
    const t = setTimeout(() => { if (content.current) focusField(content.current, path); }, 50);
    return () => clearTimeout(t);
  }, [selection.nonce, selection.path, record !== undefined, tab]);

  if (!record) return <p role="status">Loading…</p>;
  return (
    <Tabs.Root className="editor-tabs" value={tab} onValueChange={(v) => selection.setTab(v as EditorTab)}>
      <Tabs.List aria-label="Editor tabs" className="tab-list">
        {tabs.map((t) => <Tabs.Trigger key={t.tab} value={t.tab}>{t.label}</Tabs.Trigger>)}
      </Tabs.List>
      <div ref={content}>
        {tabs.map((t) => (
          <Tabs.Content key={t.tab} value={t.tab}>
            <ErrorBoundary name={t.label}>{PANES[t.tab](id)}</ErrorBoundary>
          </Tabs.Content>
        ))}
      </div>
    </Tabs.Root>
  );
}
