import { expect, test, vi } from "vitest";
import { Emitter } from "../src/events.ts";

test("listeners get events until they unsubscribe; one that throws doesn't stop the others", () => {
  const e = new Emitter<number>();
  const got: number[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  e.on(() => {
    throw new Error("boom");
  });
  const off = e.on((n) => got.push(n));
  e.emit(1);
  off();
  e.emit(2);
  expect(got).toEqual([1]);
  expect(spy).toHaveBeenCalledTimes(2);
  spy.mockRestore();
});
