import { describe, expect, test, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CodeField } from "../src/code/CodeField.tsx";
import { BufferedCodeField } from "../src/code/BufferedCodeField.tsx";
import { estimateTokens, findMacros } from "../src/code/macros.ts";
import { WorkspaceProvider, broadcastLockChannel, pageLock } from "../src/state/WorkspaceContext.tsx";
import { codeView, openWorkspace, renderWithWorkspace, testLock, testNow, trackChannel, typeCode } from "./helpers.tsx";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("macros", () => {
  test("findMacros knows the V4 §10.3 macros, any case and either separator, nested ones too", () => {
    const text = "Hi {{char}}, {{User}}! {{random::{{user}},b}} {{roll:d6}} {{// note}} {{foo}} {{ char }}";
    expect(findMacros(text).map((m) => [text.slice(m.from, m.to), m.known])).toEqual([
      ["{{char}}", true],
      ["{{User}}", true],
      ["{{random::{{user}},b}}", true],
      ["{{user}}", true],
      ["{{roll:d6}}", true],
      ["{{// note}}", true],
      ["{{foo}}", false],
      ["{{ char }}", false],
    ]);
  });

  test("the token estimate is characters / 4, rounded up", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });
});

describe("CodeField", () => {
  test("decorates known macros and underlines unknown ones; shows the token estimate", () => {
    const { container } = render(<CodeField label="Description" value="Hi {{char}}, meet {{wat}}" onChange={() => undefined} />);
    expect(container.querySelector(".cm-macro")?.textContent).toBe("{{char}}");
    expect(container.querySelector(".cm-macro-unknown")?.textContent).toBe("{{wat}}");
    expect(screen.getByText("≈ 7 tokens (estimate)")).toBeTruthy();
  });

  test("onChange fires on every change", () => {
    const onChange = vi.fn();
    render(<CodeField label="Scenario" value="" onChange={onChange} />);
    typeCode("Scenario", "a");
    typeCode("Scenario", "ab");
    expect(onChange.mock.calls).toEqual([["a"], ["ab"]]);
  });

  test("language json: no macro marks, no token estimate", () => {
    const { container } = render(<CodeField label="Raw" value={'{"a": "{{char}}"}'} onChange={() => undefined} language="json" />);
    expect(container.querySelector(".cm-macro")).toBeNull();
    expect(screen.queryByText(/tokens \(estimate\)/)).toBeNull();
    expect(screen.getByRole("textbox", { name: "Raw" })).toBeTruthy();
  });

  test("a new value from outside replaces the text; readOnly makes it not editable", () => {
    function Host() {
      const [value, setValue] = useState("one");
      const [readOnly, setReadOnly] = useState(false);
      return (
        <>
          <CodeField label="Notes" value={value} readOnly={readOnly} onChange={() => undefined} />
          <button type="button" onClick={() => { setValue("two"); setReadOnly(true); }}>change</button>
        </>
      );
    }
    render(<Host />);
    expect(codeView("Notes").state.doc.toString()).toBe("one");
    expect(screen.getByRole("textbox", { name: "Notes" }).getAttribute("contenteditable")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "change" }));
    expect(codeView("Notes").state.doc.toString()).toBe("two");
    expect(screen.getByRole("textbox", { name: "Notes" }).getAttribute("contenteditable")).toBe("false");
  });
});

describe("BufferedCodeField", () => {
  test("a burst of typing is one commit, 500 ms after the last change", async () => {
    const onCommit = vi.fn();
    await renderWithWorkspace(await openWorkspace(), <BufferedCodeField label="Scenario" value="" onCommit={onCommit} />);
    typeCode("Scenario", "a");
    await sleep(150);
    typeCode("Scenario", "ab");
    await sleep(150);
    typeCode("Scenario", "abc");
    await sleep(300);
    expect(onCommit).not.toHaveBeenCalled();
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1));
    expect(onCommit).toHaveBeenCalledWith("abc");
    expect(screen.getByText("≈ 1 tokens (estimate)")).toBeTruthy();
  });

  test("blur commits at once", async () => {
    const onCommit = vi.fn();
    await renderWithWorkspace(await openWorkspace(), <BufferedCodeField label="Scenario" value="" onCommit={onCommit} />);
    typeCode("Scenario", "typed");
    fireEvent.blur(screen.getByRole("textbox", { name: "Scenario" }));
    expect(onCommit).toHaveBeenCalledWith("typed");
  });
});

describe("BufferedCodeField and the lock", () => {
  test("a draft is dropped, not committed, when the lock goes read-only", async () => {
    const onCommit = vi.fn();
    const name = `ccedit-lock-cf-drop-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={await openWorkspace()} lock={mine}><BufferedCodeField label="Scenario" value="orig" onCommit={onCommit} /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    typeCode("Scenario", "draft");
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    await waitFor(() => expect(codeView("Scenario").state.doc.toString()).toBe("orig"));
    await sleep(700);
    expect(onCommit).not.toHaveBeenCalled();
  });

  test("a draft is committed on hand-over", async () => {
    const onCommit = vi.fn();
    const workspace = await openWorkspace();
    const flushRef: { current: (() => Promise<void>) | null } = { current: null };
    const name = `ccedit-lock-cf-hand-${Math.random()}`;
    const mine = pageLock(workspace, flushRef, trackChannel(broadcastLockChannel(name)), { heartbeatMs: 20, timeoutMs: 500, now: testNow });
    render(<WorkspaceProvider workspace={workspace} lock={mine} flushRef={flushRef}><BufferedCodeField label="Scenario" value="orig" onCommit={onCommit} /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    typeCode("Scenario", "draft");
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(other.state).toBe("editor"));
    expect(onCommit).toHaveBeenCalledWith("draft");
  });
});
