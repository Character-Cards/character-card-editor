import { describe, expect, test } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PatternTester, PatternTesterContext } from "../src/scripts/PatternTester.tsx";
import { runPattern } from "../src/scripts/pattern.worker.ts";
import type { PatternResult } from "../src/scripts/pattern-protocol.ts";
import { TOO_SLOW, type PatternTester as Tester } from "../src/scripts/testPattern.ts";

/** A tester that records each call and answers with `answer` (by default what the Worker would). */
function fakeTester(answer?: (pattern: string, flags: string, replacement: string, text: string) => Promise<PatternResult>) {
  const calls: string[][] = [];
  const tester: Tester = {
    test: (pattern, flags, replacement, text) => {
      calls.push([pattern, flags, replacement, text]);
      return answer ? answer(pattern, flags, replacement, text) : Promise.resolve(runPattern({ seq: 1, pattern, flags, replacement, text }));
    },
    dispose: () => {},
  };
  return { tester, calls };
}

const renderWith = (tester: Tester, props = { pattern: "\\[sold: (\\d+)\\]", flags: "g", replacement: "($1 sold)" }) =>
  render(<PatternTesterContext value={tester}><PatternTester {...props} /></PatternTesterContext>);

describe("PatternTester", () => {
  test("runs the script's pattern, flags and replacement on the sample text and shows the result and matches", async () => {
    const { tester, calls } = fakeTester();
    renderWith(tester);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Sample text"), "a [[sold: 3] b"); // "[[" types one "["
    await user.click(screen.getByRole("button", { name: "Run test" }));
    const result = await screen.findByRole("status", { name: "Test result" });
    expect(calls).toEqual([["\\[sold: (\\d+)\\]", "g", "($1 sold)", "a [sold: 3] b"]]);
    expect(within(result).getByText("1 match")).toBeTruthy();
    expect(within(result).getByText("a (3 sold) b").tagName).toBe("PRE");
    expect(within(within(result).getByRole("list", { name: "Matches" })).getByRole("listitem").textContent).toBe("[sold: 3] at 2 — groups: 3");
  });

  test("a pattern that runs too long says so", async () => {
    const { tester } = fakeTester(async () => ({ ok: false, reason: "timeout", message: TOO_SLOW }));
    renderWith(tester);
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("pattern too slow");
  });

  test("an invalid pattern shows its message", async () => {
    const { tester } = fakeTester();
    renderWith(tester, { pattern: "a(", flags: "", replacement: "" });
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Invalid regular expression/);
  });

  test("while a test runs the button waits; a result is cleared when the pattern or the text changes", async () => {
    let release!: (r: PatternResult) => void;
    const { tester } = fakeTester(() => new Promise((r) => { release = r; }));
    const { rerender } = renderWith(tester, { pattern: "a", flags: "g", replacement: "b" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Run test" }));
    expect(screen.getByRole("status").textContent).toBe("Testing…");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Run test" }).disabled).toBe(true);
    release({ ok: true, output: "b", matches: [], truncated: false, outputTruncated: false, matchesTruncated: false });
    await screen.findByRole("status", { name: "Test result" });

    rerender(<PatternTesterContext value={tester}><PatternTester pattern="c" flags="g" replacement="b" /></PatternTesterContext>);
    expect(screen.queryByRole("status", { name: "Test result" })).toBeNull();
  });

  test("with no Worker at all the pattern is never run on the page", async () => {
    render(<PatternTester pattern="a" flags="" replacement="b" />); // jsdom has no Worker
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This browser can't start a Worker, so patterns can't be tested safely.");
  });

  test("a tester that rejects shows its message and frees the button", async () => {
    const { tester } = fakeTester(() => Promise.reject(new Error("tester exploded")));
    renderWith(tester);
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("tester exploded");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Run test" }).disabled).toBe(false);
  });

  test("changing the inputs mid-test keeps the panel busy and drops the stale result", async () => {
    let release!: (r: PatternResult) => void;
    const { tester } = fakeTester(() => new Promise((r) => { release = r; }));
    const { rerender } = renderWith(tester, { pattern: "a", flags: "g", replacement: "b" });
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    rerender(<PatternTesterContext value={tester}><PatternTester pattern="c" flags="g" replacement="b" /></PatternTesterContext>);
    expect(screen.getByRole("status").textContent).toBe("Testing…");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Run test" }).disabled).toBe(true);
    release({ ok: true, output: "b", matches: [], truncated: false, outputTruncated: false, matchesTruncated: false });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Run test" }).disabled).toBe(false));
    expect(screen.queryByRole("status", { name: "Test result" })).toBeNull();
  });

  test("a truncated output is said so", async () => {
    const { tester } = fakeTester(async () => ({ ok: true, output: "x", matches: [], truncated: false, outputTruncated: true, matchesTruncated: true }));
    renderWith(tester);
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    expect(await screen.findByText("Output truncated at 100,000 characters.")).toBeTruthy();
    expect(screen.getByText("0 matches (only the first are listed)")).toBeTruthy();
  });
});
