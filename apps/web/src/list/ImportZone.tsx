import { useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import type { CardId, ImportResult } from "@ccedit/workspace";
import { formatBytes } from "../layout/StatusBar.tsx";
import { useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";
import { dropEntries, readDropped, type FolderFailure, type FolderFile } from "./drop-entries.ts";
import { FOLDER_BATCH, folderSummary, pickFolderFiles } from "./folder.ts";

/** `fileName` names the file; for an item of a multi-item file (phase 7 §2.4) it is "‹file› (‹item›)". */
interface Notice { key: string; kind: "failed" | "duplicate" | "card-folder" | "pictures" | "info"; fileName: string; text: string; existing?: CardId }
interface Ask { need: number; free: number; answer: (go: boolean) => void }

const isEditable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select, [contenteditable='true']") !== null);

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface Read { name: string; path: string; bytes: Uint8Array }

/** Read `files` into memory; one that can't be read fails (named by its path) with its reason and the rest go on. */
async function readFiles(files: readonly File[], pathOf: ReadonlyMap<File, string>): Promise<{ read: Read[]; failed: FolderFailure[] }> {
  const read: Read[] = [];
  const failed: FolderFailure[] = [];
  for (const f of files) {
    const path = pathOf.get(f) ?? f.name;
    try {
      read.push({ name: f.name, path, bytes: new Uint8Array(await f.arrayBuffer()) });
    } catch (e) {
      failed.push({ fileName: path, reason: `it couldn't be read: ${message(e)}` });
    }
  }
  return { read, failed };
}

/** Files to import in as few calls as possible while every call's file names stay distinct, so a failure or duplicate
 * (which importFiles names by file name) maps back to exactly one path. */
function distinctNames(read: readonly Read[]): Read[][] {
  const main: Read[] = [];
  const later: Read[][] = [];
  const seen = new Set<string>();
  for (const r of read) {
    if (seen.has(r.name)) later.push([r]);
    else { seen.add(r.name); main.push(r); }
  }
  return main.length ? [main, ...later] : later;
}

/** Import by drop anywhere (files or folders), the Import button (many files), Import folder… or pasted JSON (§5.1,
 * phase 6 §3). Never asks for write access: folders come only from a webkitdirectory input or the drop entries API. */
export function ImportZone() {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const selection = useSelection();
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | undefined>();
  /** Files found so far while a dropped folder is walked (before any is imported); undefined otherwise. */
  const [reading, setReading] = useState<number | undefined>();
  const [summary, setSummary] = useState<string | undefined>();
  const [asking, setAsking] = useState<Ask | undefined>();
  const cancelled = useRef(false);
  /** Set from the moment a folder or drop import starts (before the walk and the storage question) until it ends. */
  const importing = useRef(false);
  const readOnlyNow = useRef(readOnly);
  readOnlyNow.current = readOnly;
  const seq = useRef(0);

  const failedNotices = (failed: readonly FolderFailure[]): Notice[] =>
    failed.map((f) => ({ key: `n${++seq.current}`, kind: "failed", fileName: f.fileName, text: f.reason }));

  /** One importFiles call; its failures and duplicates become notices. A `bulk` import (a folder, or three or more
   * files) only counts its duplicates, and returns its pictures with no card (artwork, SillyTavern sprites) by path in
   * `pictures`, left out of `failed`, for one notice per folder. */
  const importBatch = async (files: { name: string; bytes: Uint8Array }[], { bulk, paths }: { bulk: boolean; paths?: ReadonlyMap<string, string> }): Promise<ImportResult & { pictures: string[] }> => {
    let result: ImportResult;
    try {
      result = await workspace.importFiles(files);
    } catch (e) {
      result = { imported: [], duplicates: [], failed: files.map((f) => ({ fileName: f.name, reason: message(e) })) };
    }
    const failed = bulk ? result.failed.filter((f) => !f.plainPicture) : result.failed;
    const named = (name: string) => paths?.get(name) ?? name;
    const next: Notice[] = [
      ...failedNotices(failed.map((f) => ({ ...f, fileName: named(f.fileName) }))),
      ...(bulk ? [] : result.duplicates).map((d): Notice => ({ key: `n${++seq.current}`, kind: "duplicate", fileName: `${named(d.fileName)}${d.item ? ` (${d.item.label})` : ""}`,
        text: "is already in the workspace", existing: d.existing })),
    ];
    if (next.length) setNotices((n) => [...n, ...next]);
    return { ...result, failed, pictures: bulk ? result.failed.filter((f) => f.plainPicture).map((f) => named(f.fileName)) : [] };
  };

  const readOnlyNotices = (names: readonly string[]) =>
    setNotices((n) => [...n, ...failedNotices(names.map((fileName) => ({ fileName, reason: "this tab is read-only" })))]);

  const run = async (files: { name: string; bytes: Uint8Array }[]) => {
    if (files.length === 0) return;
    if (readOnly) {
      readOnlyNotices(files.map((f) => f.name));
      return;
    }
    // Only ever called as the one import in flight (exclusive), so this busy state is its own.
    setBusy(true);
    let result: ImportResult;
    try {
      result = await importBatch(files, { bulk: false });
    } finally {
      setBusy(false);
    }
    const first = result.imported[0];
    if (first !== undefined) selection.selectCard(first);
  };

  /** Picked or dropped loose files. One or two import in one call as before; more go in batches like a folder, with no
   * filtering: a file that isn't a card fails with its reason. */
  const fromFiles = async (list: FileList | readonly File[] | null) => {
    const files = [...(list ?? [])];
    if (files.length <= 2) {
      await run(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
      return;
    }
    if (readOnly) {
      readOnlyNotices(files.map((f) => f.name));
      return;
    }
    setSummary(undefined);
    await inBatches(files, new Map(), { failed: 0 });
  };

  /** Resolves true when the cards fit in storage, or the person chose to go on anyway. No figure (memory mode): true. */
  const fitsOrAsk = async (need: number): Promise<boolean> => {
    let usage: { used: number; quota: number } | undefined;
    try {
      usage = await workspace.usage();
    } catch {
      usage = undefined;
    }
    if (usage === undefined || need <= usage.quota - usage.used) return true;
    const free = Math.max(0, usage.quota - usage.used);
    return new Promise((answer) => setAsking({ need, free, answer }));
  };

  /** §3: the folder's card files in batches of FOLDER_BATCH, with progress, Cancel (before the next batch) and a summary. */
  const fromFolder = async (found: readonly FolderFile[], unreadable: readonly FolderFailure[] = []) => {
    const pick = pickFolderFiles(found);
    const pathOf = new Map(found.map((f) => [f.file, f.path]));
    if (readOnly) {
      readOnlyNotices([...unreadable.map((f) => f.fileName), ...pick.cards.map((f) => pathOf.get(f) ?? f.name)]);
      return;
    }
    setSummary(undefined);
    const folderNotices = pick.cardFolders.map((folder): Notice => ({ key: `n${++seq.current}`, kind: "card-folder", fileName: folder, text: "" }));
    const start = [...failedNotices(unreadable), ...folderNotices];
    if (start.length) setNotices((n) => [...n, ...start]);
    await inBatches(pick.cards, pathOf, { failed: unreadable.length, skipped: pick.skipped });
  };

  /** `cards` in batches of FOLDER_BATCH after the storage check, with progress, Cancel (before the next batch) and a
   * summary. `start` carries failures counted before (unreadable entries) and, for a folder, the files it skipped. */
  const inBatches = async (cards: readonly File[], pathOf: ReadonlyMap<File, string>, start: { failed: number; skipped?: number }) => {
    if (!(await fitsOrAsk(cards.reduce((n, f) => n + f.size, 0)))) {
      setSummary("Nothing was imported.");
      return;
    }
    const tally = { imported: 0, duplicates: 0, pictures: 0, ...start };
    /** Pictures with no card per folder ("" for loose picked files): one notice each at the end. */
    const pictureFolders = new Map<string, number>();
    const total = cards.length;
    let done = 0;
    let first: CardId | undefined;
    let stopped = false;
    cancelled.current = false;
    setBusy(true);
    try {
      while (done < total && !cancelled.current) {
        if (readOnlyNow.current) { stopped = true; break; }
        const batch = cards.slice(done, done + FOLDER_BATCH);
        setProgress({ done: done + batch.length, total });
        const { read, failed } = await readFiles(batch, pathOf);
        if (failed.length) setNotices((n) => [...n, ...failedNotices(failed)]);
        tally.failed += failed.length;
        for (const group of distinctNames(read)) {
          const result = await importBatch(group.map(({ name, bytes }) => ({ name, bytes })), { bulk: true, paths: new Map(group.map((g) => [g.name, g.path])) });
          tally.imported += result.imported.length;
          tally.duplicates += result.duplicates.length;
          tally.failed += result.failed.length;
          tally.pictures += result.pictures.length;
          for (const path of result.pictures) {
            const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
            pictureFolders.set(folder, (pictureFolders.get(folder) ?? 0) + 1);
          }
          first ??= result.imported[0];
        }
        done += batch.length;
      }
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
    if (pictureFolders.size) {
      setNotices((n) => [...n, ...[...pictureFolders].map(([folder, count]): Notice => ({ key: `n${++seq.current}`, kind: "pictures",
        fileName: folder || "The picked files",
        text: `${count} ${count === 1 ? "picture" : "pictures"} with no card, skipped (artwork, or SillyTavern expression sprites)` }))]);
    }
    const lead = done >= total ? "" : stopped ? `Stopped: this tab became read-only after ${done} of ${total} files. ` : `Cancelled after ${done} of ${total} files. `;
    setSummary(`${lead}${folderSummary(tally)}`);
    if (first !== undefined) selection.selectCard(first);
  };

  /** Run `job` as the one import in flight; false (with a notice) when another is already running. */
  const exclusive = async (job: () => Promise<void>): Promise<void> => {
    if (importing.current) {
      setNotices((n) => [...n, { key: `n${++seq.current}`, kind: "info", fileName: "", text: "An import is already running" }]);
      return;
    }
    importing.current = true;
    try {
      await job();
    } finally {
      importing.current = false;
    }
  };

  const fromDrop = (entries: { entry: FileSystemEntry | null; name: string }[]) => exclusive(async () => {
    // Walking a big folder takes a while: show the count, and let Cancel stop it before anything is imported.
    cancelled.current = false;
    setSummary(undefined);
    setReading(0);
    let walked: Awaited<ReturnType<typeof readDropped>>;
    try {
      // The count is shown at most once per frame (a big folder has thousands of files).
      let frame: number | undefined;
      let latest = 0;
      try {
        walked = await readDropped(entries, {
          onFile: (n) => {
            latest = n;
            frame ??= requestAnimationFrame(() => { frame = undefined; setReading(latest); });
          },
          cancelled: () => cancelled.current,
        });
      } finally {
        if (frame !== undefined) cancelAnimationFrame(frame);
      }
    } finally {
      setReading(undefined);
    }
    if (cancelled.current) {
      setSummary("Cancelled while reading the folder. Nothing was imported.");
      return;
    }
    await fromFolder(walked.files, walked.failed);
  });

  const fromDroppedFiles = (list: FileList) => exclusive(() => fromFiles(list));

  // Stable listeners that always see the latest handlers.
  const pasted = (bytes: Uint8Array) => exclusive(() => run([{ name: "pasted.json", bytes }]));
  const latest = useRef({ fromDroppedFiles, fromDrop, pasted });
  latest.current = { fromDroppedFiles, fromDrop, pasted };

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const onEnter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const onLeave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const onOver = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length && !e.dataTransfer?.items?.length) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      // Entries must be taken during the event. A folder, or an item with no entry, goes the folder way.
      const entries = dropEntries(e.dataTransfer.items);
      if (entries?.some(({ entry }) => entry === null || entry.isDirectory)) void latest.current.fromDrop(entries);
      else void latest.current.fromDroppedFiles(e.dataTransfer.files);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim().startsWith("{")) return;
      e.preventDefault();
      void latest.current.pasted(new TextEncoder().encode(text));
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  const dismiss = (key: string) => setNotices((n) => n.filter((x) => x.key !== key));
  const answer = (go: boolean) => {
    asking?.answer(go);
    setAsking(undefined);
  };

  return (
    <div className="import-zone">
      <button type="button" onClick={() => input.current?.click()} disabled={readOnly || busy || reading !== undefined}>
        {busy ? "Importing…" : "Import"}
      </button>
      <input ref={input} type="file" multiple hidden data-testid="import-input" aria-label="Import card files"
        accept=".json,.png,.apng,.charx,.risum,.voxpkg,.zip,application/json,image/png"
        onChange={(e) => { const files = e.target.files; void exclusive(() => fromFiles(files)).then(() => { e.target.value = ""; }); }} />
      <button type="button" onClick={() => folderInput.current?.click()} disabled={readOnly || busy || reading !== undefined}>Import folder…</button>
      {/* webkitdirectory picks a folder read-only; React has no prop for it, so it is set as an attribute. */}
      <input ref={(el) => { folderInput.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" multiple hidden
        data-testid="import-folder-input" aria-label="Import a folder of cards" disabled={readOnly || busy || reading !== undefined}
        onChange={(e) => {
          const target = e.target;
          const found = [...(target.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
          target.value = "";
          void exclusive(() => fromFolder(found));
        }} />
      <span className="hint">or drop files or folders anywhere, or paste card JSON</span>
      {reading !== undefined && (
        <p role="status" className="import-progress">
          Reading the folder… {count(reading, "file", "files")}{" "}
          <button type="button" onClick={() => { cancelled.current = true; }}>Cancel</button>
        </p>
      )}
      {progress !== undefined && (
        <p role="status" className="import-progress">
          Importing {progress.done} of {progress.total}…{" "}
          <button type="button" onClick={() => { cancelled.current = true; }}>Cancel</button>
        </p>
      )}
      {summary !== undefined && progress === undefined && reading === undefined && (
        <p role="status" className="import-summary">
          <span>{summary}</span>{" "}
          <button type="button" className="link" onClick={() => setSummary(undefined)}>Dismiss</button>
        </p>
      )}
      {notices.length > 0 && (
        <ul className="import-notices" aria-label="Import problems">
          {notices.map((n) => (
            <li key={n.key} className={`notice notice-${n.kind}`}>
              <span aria-hidden="true">{n.kind === "failed" ? "✖" : "ℹ"}</span>{" "}
              {n.kind === "info" ? (
                <span>{n.text}</span>
              ) : n.kind === "pictures" ? (
                <span><strong>{n.fileName}</strong>: {n.text}</span>
              ) : n.kind === "card-folder" ? (
                <span><strong>{n.fileName}</strong>: a card folder — pack it with <code>ccedit pack</code></span>
              ) : (
                <span>
                  <strong>{n.fileName}</strong> {n.kind === "failed" ? `couldn't be imported: ${n.text}` : n.text}
                </span>
              )}
              {n.existing !== undefined && (
                <button type="button" className="link" onClick={() => selection.selectCard(n.existing)}>Show</button>
              )}
              <button type="button" className="link" aria-label={n.kind === "info" ? "Dismiss notice" : `Dismiss ${n.fileName}`} onClick={() => dismiss(n.key)}>Dismiss</button>
            </li>
          ))}
        </ul>
      )}
      {dragging && <div className="drop-overlay" aria-hidden="true">Drop files or folders to import</div>}
      <Dialog.Root open={asking !== undefined} onOpenChange={(open) => { if (!open) answer(false); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>These cards may not fit</Dialog.Title>
            <Dialog.Description>
              These files come to {formatBytes(asking?.need ?? 0)}, and this browser's storage has about{" "}
              {formatBytes(asking?.free ?? 0)} free. Cards that don't fit fail and are listed; the rest are imported.
            </Dialog.Description>
            <div className="dialog-buttons">
              <button type="button" onClick={() => answer(false)}>Stop</button>
              <button type="button" onClick={() => answer(true)}>Import anyway</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
