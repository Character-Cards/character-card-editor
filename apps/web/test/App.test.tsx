import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { CORE_VERSION } from "@ccedit/core";
import { App } from "../src/App.tsx";

test("the app renders the core version", () => {
  render(<App />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Character Card Editor");
  expect(screen.getByTestId("core-version").textContent).toBe(`core ${CORE_VERSION}`);
});
