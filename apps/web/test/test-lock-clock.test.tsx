// Phase 19 final re-review R1: web tests flaked under load ("typing in Name", "Accept first commits pending typing").
// A test worker that paused for the test lock's 500 ms timeout made the editing tab go "checking", so the field was
// read-only for a moment and typed keys were dropped. The test locks read a clock that counts such a pause as at most
// 100 ms (helpers.tsx, testNow).
import { expect, test } from "vitest";
import { EditorLock } from "@ccedit/workspace";
import { broadcastLockChannel } from "../src/state/WorkspaceContext.tsx";
import { testLock, testNow, trackChannel } from "./helpers.tsx";

/** Block the worker, as a busy machine does. */
const pause = (ms: number): void => {
  const until = Date.now() + ms;
  while (Date.now() < until) { /* a long task */ }
};

test("a real-time lock reads a 700 ms pause of the worker as a stall (the flake's cause)", async () => {
  const lock = new EditorLock(trackChannel(broadcastLockChannel(`ccedit-lock-clock-${Math.random()}`)), { heartbeatMs: 20, timeoutMs: 500 });
  try {
    expect(await lock.start()).toBe("editor");
    pause(700);
    expect(lock.check()).toBe("checking");
  } finally {
    lock.stop();
  }
});

test("a test lock doesn't: the editing tab stays the editor", async () => {
  const lock = testLock();
  expect(await lock.start()).toBe("editor");
  pause(700);
  expect(lock.check()).toBe("editor");
});

test("the test clock follows real time between short readings and moves at most 100 ms in one jump", () => {
  const a = testNow();
  pause(30);
  const b = testNow();
  expect(b - a).toBeGreaterThanOrEqual(30);
  pause(400);
  expect(testNow() - b).toBe(100);
});
