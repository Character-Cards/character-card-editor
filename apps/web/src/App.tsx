import { CORE_VERSION } from "@ccedit/core";

export function App() {
  return (
    <main>
      <h1>Character Card Editor</h1>
      <p data-testid="core-version">core {CORE_VERSION}</p>
    </main>
  );
}
