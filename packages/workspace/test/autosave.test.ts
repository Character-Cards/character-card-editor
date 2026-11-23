import { describe, expect, test } from "vitest";
import { Autosave, type Timers } from "../src/autosave.ts";
import type { SaveState } from "../src/types.ts";

/** Timers that run only when the test says so. */
function fakeTimers() {
  let now = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  let next = 1;
  const timers: Timers = {
    setTimeout(fn, ms) {
      const id = next++;
      due.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(handle) {
      due.delete(handle as number);
    },
  };
  const advance = async (ms: number) => {
    now += ms;
    for (const [id, t] of [...due].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > now) continue;
      due.delete(id);
      t.fn();
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { timers, advance, pending: () => due.size };
}

function setup(write: (id: string) => Promise<void>) {
  const t = fakeTimers();
  const states: [string, SaveState][] = [];
  const saver = new Autosave(write, (id, s) => states.push([id, s]), { delayMs: 400, timers: t.timers });
  return { ...t, states, saver };
}

describe("Autosave", () => {
  test("writes at most once per delay, with the latest state", async () => {
    const writes: string[] = [];
    const { saver, advance, states } = setup(async (id) => {
      writes.push(id);
    });
    saver.schedule("a");
    saver.schedule("a");
    await advance(399);
    expect(writes).toEqual([]);
    expect(saver.state("a")).toBe("pending");
    saver.schedule("a");
    await advance(1);
    expect(writes).toEqual(["a"]);
    expect(saver.state("a")).toBe("saved");
    expect(states).toEqual([["a", "pending"], ["a", "saved"]]);
  });

  test("a change during a write is written after it", async () => {
    let release!: () => void;
    const writes: number[] = [];
    let n = 0;
    const { saver, advance } = setup(() => {
      writes.push(++n);
      return n === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
    });
    saver.schedule("a");
    await advance(400);
    saver.schedule("a");
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(saver.state("a")).toBe("pending");
    await advance(400);
    expect(writes).toEqual([1, 2]);
    expect(saver.state("a")).toBe("saved");
  });

  test("flush writes now and cancels the timer", async () => {
    const writes: string[] = [];
    const { saver, pending } = setup(async (id) => {
      writes.push(id);
    });
    saver.schedule("a");
    saver.schedule("b");
    await saver.flush();
    expect(writes.sort()).toEqual(["a", "b"]);
    expect(pending()).toBe(0);
    await saver.flush();
    expect(writes).toHaveLength(2);
  });

  test("a failed write is 'failed' and retried on the next change or flush", async () => {
    let fail = true;
    const writes: number[] = [];
    const { saver, advance } = setup(async () => {
      writes.push(1);
      if (fail) throw new Error("quota");
    });
    saver.schedule("a");
    await advance(400);
    expect(saver.state("a")).toBe("failed");
    await advance(10_000);
    expect(writes).toHaveLength(1);
    saver.schedule("a");
    expect(saver.state("a")).toBe("pending");
    await advance(400);
    expect(saver.state("a")).toBe("failed");
    fail = false;
    await saver.flush();
    expect(saver.state("a")).toBe("saved");
    expect(writes).toHaveLength(3);
  });

  test("forget drops a card's pending write", async () => {
    const writes: string[] = [];
    const { saver, advance } = setup(async (id) => {
      writes.push(id);
    });
    saver.schedule("a");
    saver.forget("a");
    await advance(400);
    expect(writes).toEqual([]);
    expect(saver.state("a")).toBe("saved");
  });
});
