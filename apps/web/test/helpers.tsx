import { afterEach, expect } from "vitest";
import type { ReactNode } from "react";
import { cleanup, configure, render, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { EditorLock, MemoryStore, Workspace, type CardId, type LockChannel } from "@ccedit/workspace";
import { WorkspaceProvider, broadcastLockChannel } from "../src/state/WorkspaceContext.tsx";

// jsdom has no layout: give scroll containers a height so the virtualised lists render rows.
Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 800 });
Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 600 });

// A lock settles after its 500 ms timeout when no other tab answers: give async queries room.
configure({ asyncUtilTimeout: 3000 });

const channels: LockChannel[] = [];
const locks: EditorLock[] = [];
let n = 0;
afterEach(() => {
  cleanup(); // unmount first: the providers stop their locks before the channels close
  for (const l of locks.splice(0)) l.stop();
  for (const c of channels.splice(0)) c.close();
});

export const openWorkspace = (): Promise<Workspace> => Workspace.open({ store: new MemoryStore() });

/** Close `channel` (and stop the tracked locks first) when the test ends. */
export function trackChannel(channel: LockChannel): LockChannel {
  channels.push(channel);
  return channel;
}

/** The most a test lock's clock moves between two readings, in ms. */
const STALL_CAP_MS = 100;
let realLast = Date.now();
let virtual = realLast;
/**
 * The test locks' clock, one for all of them: real time, except that a jump between two readings counts as at most
 * STALL_CAP_MS. A test lock beats every 20 ms and has 500 ms to notice a stall; under load a test worker can pause
 * that long, and the editing tab then went "checking" and read-only for a moment, so typed keys were dropped (phase
 * 19 final re-review R1). A pause of the machine is no stall of the tab under test. Shared, so tabs that compare
 * claims (`since`) read one clock. Tests of a real stall drive a lock with a clock of their own (followups.test.tsx).
 * It trails real time, so never put a lock on it and a real-clock lock on one channel: their `since` would not compare.
 */
export function testNow(): number {
  const real = Date.now();
  virtual += Math.min(Math.max(real - realLast, 0), STALL_CAP_MS);
  realLast = real;
  return virtual;
}

/** A real EditorLock over a real BroadcastChannel; a fresh channel name per call unless one is given. */
export function testLock(name = `ccedit-lock-test-${++n}-${Math.random()}`): EditorLock {
  const lock = new EditorLock(trackChannel(broadcastLockChannel(name)), { heartbeatMs: 20, timeoutMs: 500, now: testNow });
  locks.push(lock);
  return lock;
}

export const encode = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));

/** A V2 card; its "nsfw" tag gives one judgement (tags-rating) and entry 0's secondary keys one loss. */
export function v2Card(data: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    spec: "chara_card_v2", spec_version: "2.0",
    data: {
      name: "Aria", creator: "Sam", description: "Desc of {{char}}", personality: "", scenario: "", mes_example: "",
      system_prompt: "", post_history_instructions: "", creator_notes: "", tags: ["nsfw", "fantasy"], character_version: "1",
      first_mes: "Hello {{user}}", alternate_greetings: ["Alt one", "Alt two"], extensions: {},
      character_book: {
        entries: [
          { id: 1, keys: ["castle"], content: "The castle.", enabled: true, insertion_order: 1, secondary_keys: ["x"], selective: false, extensions: {} },
          { id: 2, keys: ["tower"], content: "@@depth 2\n\nThe tower.", enabled: true, insertion_order: 2, extensions: {} },
        ],
      },
      ...data,
    },
  };
}

/** A V1 card (no data wrapper, no judgements). */
export const v1Card = (name: string, creator = "Kim"): Record<string, unknown> => ({
  name, description: "", personality: "", scenario: "", first_mes: "Hi", mes_example: "", creator,
});

export async function importCard(ws: Workspace, card: unknown, fileName = "aria.json"): Promise<CardId> {
  const r = await ws.importFiles([{ name: fileName, bytes: encode(card) }]);
  const id = r.imported[0];
  if (id === undefined) throw new Error(`import failed: ${JSON.stringify(r)}`);
  return id;
}

/** Render `ui` inside a provider over `workspace` with a fresh test lock; resolves once this tab is the editor. */
export async function renderWithWorkspace(workspace: Workspace, ui: ReactNode) {
  const lock = testLock();
  const result = render(<WorkspaceProvider workspace={workspace} lock={lock}>{ui}</WorkspaceProvider>);
  await waitFor(() => expect(lock.state).toBe("editor"));
  return result;
}

/** Render `ui` as renderWithWorkspace does, then let a second tab take the editor role: this tab is read-only. */
export async function renderReadOnly(workspace: Workspace, ui: ReactNode) {
  const name = `ccedit-lock-ro-${++n}-${Math.random()}`;
  const mine = testLock(name);
  const result = render(<WorkspaceProvider workspace={workspace} lock={mine}>{ui}</WorkspaceProvider>);
  await waitFor(() => expect(mine.state).toBe("editor"));
  const other = testLock(name);
  await other.start();
  other.takeOver();
  await waitFor(() => expect(mine.state).toBe("read-only"));
  return result;
}

/** A V4 card with every required field (empty), and `data` on top. */
export function v4Card(data: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    spec: "chara_card_v4", spec_version: "4.0",
    data: {
      name: "Vee", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "", mes_example: "",
      system_prompt: "", post_history_instructions: "", first_mes: "", alternate_greetings: [], group_only_greetings: [],
      creator_notes: "", extensions: {}, ...data,
    },
  };
}

/** The CodeMirror view behind a CodeField, found by the field's accessible name. */
export function codeView(name: string): EditorView {
  const content = screen.getByRole("textbox", { name });
  const view = EditorView.findFromDOM(content.closest<HTMLElement>(".cm-editor")!);
  if (!view) throw new Error(`no CodeMirror view for ${name}`);
  return view;
}

/** Replace a CodeField's whole text as typing would (the field then commits after its debounce). */
export function typeCode(name: string, text: string): void {
  const view = codeView(name);
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: "input.type" });
}
