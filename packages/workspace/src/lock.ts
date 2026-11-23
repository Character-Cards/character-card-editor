/** The part of BroadcastChannel the lock uses; the web app passes `new BroadcastChannel("ccedit-lock")`. */
export interface LockChannel {
  postMessage(m: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  close(): void;
}

export type LockState = "editor" | "read-only";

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
  | { type: "heartbeat"; tab: string; since: number }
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
    if (this.#state === "editor") return;
    this.#post({ type: "takeover", tab: this.#tab });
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

  #become(state: LockState): void {
    if (!this.#decided) {
      this.#decided = true;
      this.#resolveStart?.(state);
    }
    if (state === this.#state) return;
    this.#state = state;
    if (state === "editor") {
      this.#since = this.#now();
      this.#lastTick = this.#since;
      this.#heartbeat();
    }
    for (const l of [...this.#listeners]) l(state);
  }

  /** An editor whose own timer didn't run for timeoutMs was frozen: assume another tab replaced it. */
  #dropIfStale(): void {
    if (this.#state === "editor" && this.#now() - this.#lastTick > this.#timeoutMs) {
      // Not "silence": the tick that found us stale must not promote us straight back.
      this.#lastSeen = this.#now();
      this.#become("read-only");
    }
  }

  #tick(): void {
    this.#dropIfStale();
    if (this.#state === "editor") {
      this.#lastTick = this.#now();
      this.#heartbeat();
      return;
    }
    const now = this.#now();
    const quiet = now - this.#lastSeen >= this.#timeoutMs;
    if (quiet && (this.#decided || now - this.#startedAt >= this.#timeoutMs)) this.#become("editor");
  }

  #receive(data: unknown): void {
    if (!isMessage(data) || data.tab === this.#tab) return;
    this.#dropIfStale();
    switch (data.type) {
      case "hello":
        if (this.#state === "editor") this.#heartbeat();
        break;
      case "heartbeat":
        if (this.#state === "editor") {
          // Two editors: the earlier one stays, ties go to the lower tab id.
          const theyWin = data.since < this.#since || (data.since === this.#since && data.tab < this.#tab);
          if (!theyWin) {
            this.#heartbeat();
            break;
          }
        }
        this.#lastSeen = this.#now();
        this.#become("read-only");
        break;
      case "takeover":
        if (this.#state === "editor" && !this.#handingOver) void this.#handOver(data.tab);
        break;
      case "handover":
        if (data.to === this.#tab) this.#become("editor");
        else this.#lastSeen = this.#now();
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
