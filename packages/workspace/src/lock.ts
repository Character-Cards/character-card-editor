/** The part of BroadcastChannel the lock uses; the web app passes `new BroadcastChannel("ccedit-lock")`. */
export interface LockChannel {
  postMessage(m: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  close(): void;
}

/** "checking": this tab was the editor, but its timer stalled past timeoutMs (a long task, a suspended tab); it is
 * asking whether another tab took over meanwhile. It must not write while checking. */
export type LockState = "editor" | "checking" | "read-only";

export interface EditorLockOptions {
  heartbeatMs?: number;
  timeoutMs?: number;
  now?: () => number;
  setInterval?: typeof globalThis.setInterval;
  clearInterval?: typeof globalThis.clearInterval;
  setTimeout?: typeof globalThis.setTimeout;
  clearTimeout?: typeof globalThis.clearTimeout;
  tabId?: string;
  /** Runs in the editing tab when another tab takes over, before it hands over (the web app passes workspace.flush). */
  beforeHandOver?: () => Promise<void>;
  /** How long beforeHandOver may take before the hand-over happens anyway (default 5000). */
  handOverTimeoutMs?: number;
}

type Message =
  | { type: "hello"; tab: string }
  | { type: "heartbeat"; tab: string; since: number; checking?: boolean }
  | { type: "takeover"; tab: string }
  | { type: "handover"; tab: string; to: string }
  | { type: "bye"; tab: string };

const TYPES = new Set(["hello", "heartbeat", "takeover", "handover", "bye"]);
const isMessage = (m: unknown): m is Message =>
  typeof m === "object" && m !== null && TYPES.has((m as { type?: unknown }).type as string) && typeof (m as { tab?: unknown }).tab === "string";

/**
 * One editing tab per browser profile. The editor posts a heartbeat every heartbeatMs; a tab that hears none for
 * timeoutMs becomes the editor. A new tab asks ("hello") and stays read-only if an editor answers. takeOver() asks
 * the editor to hand over: it runs beforeHandOver (flushing its autosave), then names the new editor and turns
 * read-only. Two editors (simultaneous start) settle on the one that became editor first, then the lower tab id.
 * A tab that becomes the editor must re-read the workspace from storage: the other tab may have changed it.
 *
 * A gap alone is not evidence of a new editor. An editor whose own timer didn't run for timeoutMs (a long task, a
 * suspended tab) goes "checking": it posts a checking heartbeat (an editor answers it and never yields to it) and
 * listens for timeoutMs. Hearing an editor that claimed the role after its last tick before the gap (or one that
 * wins the two-editor rule, or a hand-over to another tab) makes it read-only; silence makes it the editor again,
 * unchanged.
 */
export class EditorLock {
  readonly #channel: LockChannel;
  readonly #tab: string;
  readonly #heartbeatMs: number;
  readonly #timeoutMs: number;
  readonly #now: () => number;
  readonly #setInterval: (fn: () => void, ms: number) => unknown;
  readonly #clearInterval: (handle: unknown) => void;
  readonly #setTimeout: (fn: () => void, ms: number) => unknown;
  readonly #clearTimeout: (handle: unknown) => void;
  readonly #handOverTimeoutMs: number;
  readonly #beforeHandOver: (() => Promise<void>) | undefined;
  readonly #listeners = new Set<(s: LockState) => void>();
  #state: LockState = "read-only";
  #since = 0;
  #lastTick = 0;
  #lastSeen = Number.NEGATIVE_INFINITY;
  #startedAt = 0;
  #decided = false;
  #handingOver = false;
  /** While checking: when the check began, and the last tick before the gap. */
  #checkFrom = 0;
  #claimBefore = 0;
  /** A takeover asked for while checking, answered once the check ends with this tab still the editor. */
  #pendingTakeover: string | undefined;
  #timer: unknown;
  #resolveStart: ((s: LockState) => void) | undefined;

  constructor(channel: LockChannel, options: EditorLockOptions = {}) {
    this.#channel = channel;
    this.#tab = options.tabId ?? globalThis.crypto.randomUUID();
    this.#heartbeatMs = options.heartbeatMs ?? 1000;
    this.#timeoutMs = options.timeoutMs ?? 3000;
    this.#now = options.now ?? (() => Date.now());
    const si = options.setInterval ?? globalThis.setInterval;
    const ci = options.clearInterval ?? globalThis.clearInterval;
    // Called as plain functions: a browser's window.setInterval throws when called on another object.
    this.#setInterval = (fn, ms) => si.call(globalThis, fn, ms);
    this.#clearInterval = (handle) => ci.call(globalThis, handle as Parameters<typeof globalThis.clearInterval>[0]);
    const st = options.setTimeout ?? globalThis.setTimeout;
    const ct = options.clearTimeout ?? globalThis.clearTimeout;
    this.#setTimeout = (fn, ms) => st.call(globalThis, fn, ms);
    this.#clearTimeout = (handle) => ct.call(globalThis, handle as Parameters<typeof globalThis.clearTimeout>[0]);
    this.#beforeHandOver = options.beforeHandOver;
    this.#handOverTimeoutMs = options.handOverTimeoutMs ?? 5000;
    channel.onmessage = (e) => this.#receive(e.data);
  }

  get state(): LockState {
    return this.#state;
  }

  get tabId(): string {
    return this.#tab;
  }

  /** Join: resolves "read-only" when an editor answers, or "editor" after timeoutMs of silence. */
  start(): Promise<LockState> {
    this.#startedAt = this.#now();
    const started = new Promise<LockState>((resolve) => (this.#resolveStart = resolve));
    this.#timer = this.#setInterval(() => this.#tick(), this.#heartbeatMs);
    this.#post({ type: "hello", tab: this.#tab });
    return started;
  }

  /** Ask the editing tab to hand over. Without an answer, the timeout makes this tab the editor anyway. */
  takeOver(): void {
    if (this.#state !== "read-only") return;
    this.#post({ type: "takeover", tab: this.#tab });
  }

  /** The state now, after noticing a stalled timer: a write about to run after a stall waits for the check. */
  check(): LockState {
    this.#detectGap();
    return this.#state;
  }

  onChange(listener: (s: LockState) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Leave: stop the heartbeat and tell the others, so a read-only tab can become the editor. */
  stop(): void {
    if (this.#timer !== undefined) this.#clearInterval(this.#timer);
    this.#timer = undefined;
    if (this.#state === "editor") this.#post({ type: "bye", tab: this.#tab });
    this.#channel.onmessage = null;
    this.#channel.close();
  }

  #post(m: Message): void {
    this.#channel.postMessage(m);
  }

  #heartbeat(): void {
    this.#post({ type: "heartbeat", tab: this.#tab, since: this.#since });
  }

  #probe(): void {
    this.#post({ type: "heartbeat", tab: this.#tab, since: this.#since, checking: true });
  }

  #become(state: LockState): void {
    if (!this.#decided) {
      this.#decided = true;
      this.#resolveStart?.(state);
    }
    if (state === this.#state) return;
    const from = this.#state;
    this.#state = state;
    if (state !== "checking") this.#pendingTakeover = undefined;
    if (state === "editor") {
      // Back from a check the claim is the old one: this tab never stopped being the editor.
      if (from !== "checking") this.#since = this.#now();
      this.#lastTick = this.#now();
      this.#heartbeat();
    }
    for (const l of [...this.#listeners]) l(state);
  }

  /** An editor (or a checking tab) whose own timer didn't run for timeoutMs stalled: check (again) before going on.
   * Exactly timeoutMs counts as a gap: by then a read-only tab may already have promoted itself (its rule is >=). */
  #detectGap(): void {
    if (this.#state === "read-only") return;
    const now = this.#now();
    if (now - this.#lastTick < this.#timeoutMs) return;
    if (this.#state === "editor") this.#claimBefore = this.#lastTick;
    this.#checkFrom = now;
    this.#lastTick = now;
    this.#probe();
    this.#become("checking");
  }

  /** The check heard no other editor: editor again, as before (and answer a takeover that came meanwhile). */
  #endCheck(): void {
    const takeover = this.#pendingTakeover;
    this.#become("editor");
    if (takeover !== undefined && !this.#handingOver) void this.#handOver(takeover);
  }

  #tick(): void {
    this.#detectGap();
    if (this.#state === "editor") {
      this.#lastTick = this.#now();
      this.#heartbeat();
      return;
    }
    if (this.#state === "checking") {
      this.#lastTick = this.#now();
      if (this.#now() - this.#checkFrom >= this.#timeoutMs) this.#endCheck();
      return;
    }
    const now = this.#now();
    const quiet = now - this.#lastSeen >= this.#timeoutMs;
    if (quiet && (this.#decided || now - this.#startedAt >= this.#timeoutMs)) this.#become("editor");
  }

  #receive(data: unknown): void {
    if (!isMessage(data) || data.tab === this.#tab) return;
    this.#detectGap();
    switch (data.type) {
      case "hello":
        if (this.#state === "editor") this.#heartbeat();
        // Not sure yet: keep the newcomer read-only without claiming anything.
        else if (this.#state === "checking") this.#probe();
        break;
      case "heartbeat": {
        if (data.checking) {
          // A tab asking whether it is still the editor: an editor answers and never yields to it.
          if (this.#state === "editor") this.#heartbeat();
          else if (this.#state === "read-only") this.#lastSeen = this.#now();
          break;
        }
        // Two editors: the earlier one stays, ties go to the lower tab id.
        const theyWin = data.since < this.#since || (data.since === this.#since && data.tab < this.#tab);
        if (this.#state === "editor" && !theyWin) {
          this.#heartbeat();
          break;
        }
        // Checking: an editor that claimed the role during the stall replaced this tab. One that claimed it before
        // and loses the two-editor rule yields when this tab beats again.
        if (this.#state === "checking" && !theyWin && data.since <= this.#claimBefore) break;
        this.#lastSeen = this.#now();
        this.#become("read-only");
        break;
      }
      case "takeover":
        if (this.#state === "editor" && !this.#handingOver) void this.#handOver(data.tab);
        else if (this.#state === "checking") this.#pendingTakeover = data.tab;
        break;
      case "handover":
        if (data.to === this.#tab) this.#become("editor");
        else {
          this.#lastSeen = this.#now();
          // The role went to another tab: this tab's check has its answer.
          if (this.#state === "checking") this.#become("read-only");
        }
        break;
      case "bye":
        this.#lastSeen = Number.NEGATIVE_INFINITY;
        break;
    }
  }

  async #handOver(to: string): Promise<void> {
    this.#handingOver = true;
    let timer: unknown;
    try {
      // A flush still running past the limit may land after the new editor reloads (accepted, capped).
      const limit = new Promise<void>((resolve) => (timer = this.#setTimeout(resolve, this.#handOverTimeoutMs)));
      await Promise.race([this.#beforeHandOver?.(), limit]);
    } catch {
      // The hand-over still happens; the save state shows what didn't reach storage.
    } finally {
      if (timer !== undefined) this.#clearTimeout(timer);
    }
    this.#lastSeen = this.#now();
    this.#post({ type: "handover", tab: this.#tab, to });
    this.#become("read-only");
    this.#handingOver = false;
  }
}
