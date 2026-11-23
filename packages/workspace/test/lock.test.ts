import { describe, expect, test } from "vitest";
import { EditorLock, type LockChannel, type LockState } from "../src/lock.ts";

/** In-memory BroadcastChannel stand-ins: a message reaches every other open channel, asynchronously. */
function hub() {
  const open = new Set<LockChannel>();
  const dead = new Set<LockChannel>();
  const channel = (): LockChannel => {
    const ch: LockChannel = {
      onmessage: null,
      postMessage(m) {
        if (dead.has(ch)) return;
        for (const other of open) if (other !== ch) queueMicrotask(() => other.onmessage?.({ data: structuredClone(m) }));
      },
      close() {
        open.delete(ch);
      },
    };
    open.add(ch);
    return ch;
  };
  /** The tab freezes: nothing it posts arrives any more (a crashed or suspended tab). */
  const kill = (ch: LockChannel) => dead.add(ch);
  return { channel, kill };
}

/** A clock and interval timers that move only when the test says so. */
function clock() {
  let t = 1000;
  let next = 1;
  const intervals = new Map<number, { fn: () => void; ms: number; at: number }>();
  const settle = () => new Promise<void>((r) => setTimeout(r, 0));
  const setInterval = ((fn: () => void, ms: number) => {
    const id = next++;
    intervals.set(id, { fn, ms, at: t + ms });
    return id;
  }) as unknown as typeof globalThis.setInterval;
  const clearInterval = ((id: number) => {
    intervals.delete(id);
  }) as unknown as typeof globalThis.clearInterval;
  async function advance(ms: number): Promise<void> {
    const end = t + ms;
    await settle();
    for (;;) {
      let soonest: { fn: () => void; ms: number; at: number } | undefined;
      for (const iv of intervals.values()) if (iv.at <= end && (!soonest || iv.at < soonest.at)) soonest = iv;
      if (!soonest) break;
      t = soonest.at;
      soonest.at += soonest.ms;
      soonest.fn();
      await settle();
    }
    t = end;
    await settle();
  }
  return { now: () => t, setInterval, clearInterval, advance, settle };
}

function tabs() {
  const h = hub();
  const c = clock();
  const make = (tabId: string, beforeHandOver?: () => Promise<void>) => {
    const channel = h.channel();
    const lock = new EditorLock(channel, {
      heartbeatMs: 100, timeoutMs: 300, now: c.now, setInterval: c.setInterval, clearInterval: c.clearInterval, tabId,
      ...(beforeHandOver ? { beforeHandOver } : {}),
    });
    return { lock, channel };
  };
  return { ...c, make, kill: h.kill };
}

describe("EditorLock", () => {
  test("the first tab becomes the editor after the timeout", async () => {
    const { make, advance } = tabs();
    const { lock } = make("a");
    let result: LockState | undefined;
    void lock.start().then((s) => (result = s));
    await advance(200);
    expect(result).toBeUndefined();
    expect(lock.state).toBe("read-only");
    await advance(100);
    expect(result).toBe("editor");
    expect(lock.state).toBe("editor");
  });

  test("a second tab opens read-only and stays so while the editor beats", async () => {
    const { make, advance, settle } = tabs();
    const a = make("a").lock;
    void a.start();
    await advance(300);
    const b = make("b").lock;
    let result: LockState | undefined;
    void b.start().then((s) => (result = s));
    await settle();
    await settle();
    expect(result).toBe("read-only");
    await advance(2000);
    expect([a.state, b.state]).toEqual(["editor", "read-only"]);
  });

  test("takeOver hands over after the editor has flushed", async () => {
    const order: string[] = [];
    const { make, advance } = tabs();
    const a = make("a", async () => {
      order.push("flush started");
      await new Promise((r) => setTimeout(r, 5));
      order.push("flushed");
    }).lock;
    void a.start();
    await advance(300);
    const b = make("b").lock;
    void b.start();
    await advance(100);
    a.onChange((s) => order.push(`a ${s}`));
    b.onChange((s) => order.push(`b ${s}`));
    b.takeOver();
    await new Promise((r) => setTimeout(r, 20));
    await advance(100);
    expect(order).toEqual(["flush started", "flushed", "a read-only", "b editor"]);
    expect([a.state, b.state]).toEqual(["read-only", "editor"]);
    await advance(2000);
    expect([a.state, b.state]).toEqual(["read-only", "editor"]);
  });

  test("when the editor leaves, a read-only tab becomes the editor", async () => {
    const { make, advance } = tabs();
    const a = make("a").lock;
    void a.start();
    await advance(300);
    const b = make("b").lock;
    void b.start();
    await advance(100);
    a.stop();
    await advance(100);
    expect(b.state).toBe("editor");
  });

  test("when the editor stops beating (crashed tab), the timeout promotes another", async () => {
    const { make, advance, kill } = tabs();
    const a = make("a");
    void a.lock.start();
    await advance(300);
    const b = make("b").lock;
    void b.start();
    await advance(100);
    kill(a.channel);
    await advance(250);
    expect(b.state).toBe("read-only");
    await advance(100);
    expect(b.state).toBe("editor");
  });

  test("two tabs starting together settle on one editor", async () => {
    const { make, advance } = tabs();
    const a = make("a").lock;
    const b = make("b").lock;
    void a.start();
    void b.start();
    await advance(1000);
    expect([a.state, b.state].sort()).toEqual(["editor", "read-only"]);
    expect(a.state).toBe("editor");
  });
});

describe("EditorLock safety", () => {
  /** Tab A (editor) freezes: its timers and incoming messages are held, so B takes over; then A wakes. */
  async function frozenEditor(order: "messages first" | "timer first") {
    const c = clock();
    const h = hub();
    let frozen = false;
    const held: (() => void)[] = [];
    const chA = h.channel();
    const aInterval = ((fn: () => void, ms: number) =>
      c.setInterval(() => {
        if (!frozen) fn();
      }, ms)) as unknown as typeof globalThis.setInterval;
    const a = new EditorLock(chA, { heartbeatMs: 100, timeoutMs: 300, now: c.now, setInterval: aInterval, clearInterval: c.clearInterval, tabId: "a" });
    const inner = chA.onmessage!;
    chA.onmessage = (e) => (frozen ? held.push(() => inner(e)) : inner(e));
    void a.start();
    await c.advance(300);
    expect(a.state).toBe("editor");
    const b = new EditorLock(h.channel(), { heartbeatMs: 100, timeoutMs: 300, now: c.now, setInterval: c.setInterval, clearInterval: c.clearInterval, tabId: "b" });
    void b.start();
    await c.advance(100);
    frozen = true;
    await c.advance(500);
    expect(b.state).toBe("editor");
    const seenA: LockState[] = [];
    const seenB: LockState[] = [];
    a.onChange((s) => seenA.push(s));
    b.onChange((s) => seenB.push(s));
    frozen = false;
    if (order === "messages first") for (const f of held.splice(0)) f();
    else expect(a.check()).toBe("checking"); // a write due right after waking asks first: it must wait
    await c.advance(1000);
    for (const f of held.splice(0)) f();
    await c.advance(500);
    return { a, b, seenA, seenB };
  }

  test.each(["messages first", "timer first"] as const)(
    "an editor frozen past the timeout checks when it wakes, then goes read-only; the new editor stays (%s)",
    async (order) => {
      const { a, b, seenA, seenB } = await frozenEditor(order);
      expect(seenA).toEqual(["checking", "read-only"]);
      expect(a.state).toBe("read-only");
      expect(b.state).toBe("editor");
      expect(seenB).toEqual([]);
    },
  );

  test("a lone editor whose timer stalls for twice the timeout checks, hears nobody, and is the editor again", async () => {
    const c = clock();
    const h = hub();
    let stalled = false;
    const interval = ((fn: () => void, ms: number) =>
      c.setInterval(() => {
        if (!stalled) fn();
      }, ms)) as unknown as typeof globalThis.setInterval;
    const a = new EditorLock(h.channel(), { heartbeatMs: 100, timeoutMs: 300, now: c.now, setInterval: interval, clearInterval: c.clearInterval, tabId: "a" });
    void a.start();
    await c.advance(300);
    const seen: LockState[] = [];
    a.onChange((s) => seen.push(s));
    stalled = true;
    await c.advance(600);
    stalled = false;
    await c.advance(100);
    expect(a.state).toBe("checking");
    await c.advance(300);
    expect(seen).toEqual(["checking", "editor"]);
    expect(a.state).toBe("editor");
    await c.advance(1000);
    expect(seen).toEqual(["checking", "editor"]);
  });

  test("a takeover asked for while the editor checks is answered once the check ends", async () => {
    const c = clock();
    const h = hub();
    let stalled = false;
    const interval = ((fn: () => void, ms: number) =>
      c.setInterval(() => {
        if (!stalled) fn();
      }, ms)) as unknown as typeof globalThis.setInterval;
    const opts = { heartbeatMs: 100, timeoutMs: 300, now: c.now, clearInterval: c.clearInterval };
    const a = new EditorLock(h.channel(), { ...opts, setInterval: interval, tabId: "a" });
    void a.start();
    await c.advance(300);
    // B waits longer before promoting itself, so only the takeover can make it the editor here.
    const b = new EditorLock(h.channel(), { ...opts, timeoutMs: 1000, setInterval: c.setInterval, tabId: "b" });
    void b.start();
    await c.advance(100);
    expect(b.state).toBe("read-only");
    stalled = true;
    await c.advance(350);
    stalled = false;
    expect(a.check()).toBe("checking");
    b.takeOver();
    await c.advance(500);
    expect([a.state, b.state]).toEqual(["read-only", "editor"]);
  });

  test("a hanging beforeHandOver does not block the hand-over forever", async () => {
    const c = clock();
    const h = hub();
    const mk = (tabId: string, extra = {}) =>
      new EditorLock(h.channel(), { heartbeatMs: 100, timeoutMs: 300, now: c.now, setInterval: c.setInterval, clearInterval: c.clearInterval, tabId, ...extra });
    const timeouts: { fn: () => void; ms: number }[] = [];
    const fakeSetTimeout = ((fn: () => void, ms: number) => timeouts.push({ fn, ms })) as unknown as typeof globalThis.setTimeout;
    const a = mk("a", { beforeHandOver: () => new Promise<void>(() => {}), handOverTimeoutMs: 20, setTimeout: fakeSetTimeout, clearTimeout: () => {} });
    void a.start();
    await c.advance(300);
    const b = mk("b");
    void b.start();
    await c.advance(100);
    b.takeOver();
    await c.settle();
    expect(timeouts.map((t) => t.ms)).toEqual([20]);
    expect(a.state).toBe("editor");
    timeouts[0]!.fn();
    await c.advance(100);
    expect([a.state, b.state]).toEqual(["read-only", "editor"]);
  });
});

describe("EditorLock gap rule", () => {
  test("a stall of exactly timeoutMs counts as a gap (>=), as a read-only tab's promotion does", async () => {
    const c = clock();
    const h = hub();
    let stalled = false;
    const interval = ((fn: () => void, ms: number) =>
      c.setInterval(() => {
        if (!stalled) fn();
      }, ms)) as unknown as typeof globalThis.setInterval;
    const a = new EditorLock(h.channel(), { heartbeatMs: 100, timeoutMs: 300, now: c.now, setInterval: interval, clearInterval: c.clearInterval, tabId: "a" });
    void a.start();
    await c.advance(300);
    expect(a.state).toBe("editor");
    stalled = true;
    await c.advance(299);
    expect(a.check()).toBe("editor"); // 299 ms since the last tick: no gap
    await c.advance(1);
    expect(a.check()).toBe("checking"); // exactly 300 ms
  });
});
