import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import type { PatternResult } from "./pattern-protocol.ts";
import { sharedPatternTester, type PatternTester as Tester } from "./testPattern.ts";

/** Lets a test supply the tester; the app uses the shared pattern Worker. */
export const PatternTesterContext = createContext<Tester | undefined>(undefined);

const count = (n: number) => `${n} ${n === 1 ? "match" : "matches"}`;

/** The Test panel of one script (phase 3 §5.3): sample text in, the replaced text and the matches out. The pattern
 * runs only in the pattern Worker, for at most 250 ms. Testing changes nothing on the card, so it stays usable in a
 * read-only tab (like "Download original"). */
export function PatternTester({ pattern, flags, replacement, label = "Test" }: {
  pattern: string; flags: string; replacement: string; label?: string;
}) {
  const tester = useContext(PatternTesterContext) ?? sharedPatternTester();
  const [text, setText] = useState("");
  const [state, setState] = useState<{ result: PatternResult; for: string } | undefined>();
  const inputs = JSON.stringify([pattern, flags, replacement, text]);
  const sampleId = useId();
  // A result is for the inputs it was made from: change any of them and it is cleared.
  useEffect(() => setState(undefined), [inputs]);

  const [running, setRunning] = useState(false);
  // A test is for the inputs it was started with; if they changed meanwhile its result is dropped, but the panel
  // stays busy until it settles.
  const current = useRef(inputs);
  current.current = inputs;
  const run = async () => {
    const started = inputs;
    setRunning(true);
    setState(undefined);
    let result: PatternResult;
    try {
      result = await tester.test(pattern, flags, replacement, text);
    } catch (e) {
      result = { ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) };
    }
    setRunning(false);
    if (current.current === started) setState({ result, for: started });
  };
  const result = state?.for === inputs ? state.result : undefined;

  return (
    <section className="pattern-tester" aria-label={label}>
      <div className="field">
        <label className="field-label" htmlFor={sampleId}>Sample text</label>
        <textarea id={sampleId} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <button type="button" onClick={() => void run()} disabled={running}>Run test</button>
      {running && <p role="status">Testing…</p>}
      {result && !result.ok && <p role="alert" className="inline-error">{result.message}</p>}
      {result?.ok && (
        <div role="status" aria-label="Test result">
          {/* One notice whether the match cap or the reply budget cut the list (§3.2.2). */}
          <p className="hint">{count(result.matches.length)}{result.truncated || result.matchesTruncated ? " (only the first are listed)" : ""}</p>
          {result.outputTruncated && <p className="hint">Output truncated at 100,000 characters.</p>}
          {result.matches.length > 0 && (
            <ol className="pattern-matches" aria-label="Matches">
              {result.matches.map((m, i) => (
                <li key={i}>
                  <code>{m.text}</code>{m.truncated ? "…" : ""} at {m.index}
                  {m.groups.length > 0 && <> — groups: {m.groups.map((g, j) => <code key={j}>{g ?? "(none)"}</code>)}</>}
                </li>
              ))}
            </ol>
          )}
          <div className="field">
            <span className="field-label">Result</span>
            <pre className="pattern-output">{result.output}</pre>
          </div>
        </div>
      )}
    </section>
  );
}
