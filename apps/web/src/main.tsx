import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/app.css";
import { App } from "./App.tsx";
import { applyTheme, loadTheme } from "./layout/theme.ts";
import { registerServiceWorker } from "./sw/register.ts";
import { listenForInstall, offerUpdate } from "./sw/updates.ts";

applyTheme(loadTheme());
// Static build only (a no-op elsewhere): offline use, and the update banner when a new version is ready.
registerServiceWorker(offerUpdate);
listenForInstall();
const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
