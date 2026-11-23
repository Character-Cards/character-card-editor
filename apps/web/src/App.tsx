import { useEffect, useRef, useState } from "react";
import { Tabs } from "radix-ui";
import { EditorLock, Workspace, type LockChannel } from "@ccedit/workspace";
import { WorkspaceProvider, broadcastLockChannel, pageLock, useSelection } from "./state/WorkspaceContext.tsx";
import { useUndoKeys } from "./state/useUndoKeys.ts";
import { Columns } from "./layout/Columns.tsx";
import { StatusBar } from "./layout/StatusBar.tsx";
import { ThemeToggle } from "./layout/ThemeToggle.tsx";
import { CardList } from "./list/CardList.tsx";
import { ImportZone } from "./list/ImportZone.tsx";
import { StorageBanner } from "./banners/StorageBanner.tsx";
import { LockNotice } from "./banners/LockNotice.tsx";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { EditorTabs } from "./editor/EditorTabs.tsx";
import { ReviewPanel } from "./panels/ReviewPanel.tsx";
import { ProblemsPanel } from "./panels/ProblemsPanel.tsx";

export interface AppProps {
  /** Tests pass a workspace over MemoryStore; the page passes none and Workspace.open() picks the store. */
  workspace?: Workspace | undefined;
  /** Tests pass their own lock, or null for none (this tab edits); the page passes none and gets one over
   * BroadcastChannel("ccedit-lock") that flushes autosave before handing over. */
  lock?: EditorLock | null | undefined;
}

export function App({ workspace: given, lock: givenLock }: AppProps) {
  const [opened, setOpened] = useState<{ workspace: Workspace; lock: EditorLock | null } | undefined>();
  const [failure, setFailure] = useState<string | undefined>();
  const flushRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    let cancelled = false;
    let channel: LockChannel | undefined;
    (async () => {
      try {
        const workspace = given ?? (await Workspace.open());
        if (cancelled) return;
        let lock: EditorLock | null;
        if (givenLock !== undefined) lock = givenLock;
        else {
          channel = broadcastLockChannel("ccedit-lock");
          lock = pageLock(workspace, flushRef, channel);
        }
        setOpened({ workspace, lock });
      } catch (e) {
        if (!cancelled) setFailure(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      channel?.close();
    };
  }, [given, givenLock]);

  if (failure) return <p role="alert" className="fatal">The workspace couldn't be opened: {failure}</p>;
  if (!opened) return <p className="loading" role="status">Opening the workspace…</p>;
  return (
    <WorkspaceProvider workspace={opened.workspace} lock={opened.lock} flushRef={flushRef}>
      <Shell />
    </WorkspaceProvider>
  );
}

function EditorArea() {
  const { current } = useSelection();
  if (current === undefined) return <p className="empty">Select a card in the list, or import one.</p>;
  return <EditorTabs key={current} id={current} />;
}

function SidePanel() {
  return (
    <Tabs.Root className="side-panel" defaultValue="review">
      <Tabs.List aria-label="Side panel" className="tab-list">
        <Tabs.Trigger value="review">Review</Tabs.Trigger>
        <Tabs.Trigger value="problems">Problems</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="review"><ErrorBoundary name="review"><ReviewPanel /></ErrorBoundary></Tabs.Content>
      <Tabs.Content value="problems"><ErrorBoundary name="problems"><ProblemsPanel /></ErrorBoundary></Tabs.Content>
    </Tabs.Root>
  );
}

function Shell() {
  useUndoKeys();
  return (
    <div className="app">
      <header className="app-header">
        <h1>Character Card Editor</h1>
        <ThemeToggle />
        <Toolbar />
      </header>
      <StorageBanner />
      <LockNotice />
      <main className="app-main">
        <Columns
          list={<ErrorBoundary name="card list"><ImportZone /><CardList /></ErrorBoundary>}
          editor={<ErrorBoundary name="editor"><EditorArea /></ErrorBoundary>}
          review={<SidePanel />}
        />
      </main>
      <StatusBar />
    </div>
  );
}
