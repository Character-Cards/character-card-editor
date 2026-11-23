import { useEffect, useState } from "react";
import { applyTheme, loadTheme, nextTheme, type Theme } from "./theme.ts";

const LABEL: Record<Theme, string> = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" };

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  useEffect(() => applyTheme(theme), [theme]);
  return (
    <button type="button" className="ghost" onClick={() => setTheme(nextTheme)} title="Switch between system, light and dark">
      {LABEL[theme]}
    </button>
  );
}
