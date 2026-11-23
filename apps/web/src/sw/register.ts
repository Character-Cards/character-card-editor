import { page } from "../state/WorkspaceContext.tsx";

/** true in the static build, false in the offline file (vite define); undefined in unit tests and Node. */
declare const __CCEDIT_SW__: boolean | undefined;

/** A service worker is used only by a production static build served from a secure context (https or localhost):
 * never in `vite dev`, the offline file (file:// can't run one) or unit tests (phase 4 §4.3). */
export function serviceWorkerWanted(): boolean {
  return import.meta.env.PROD && typeof __CCEDIT_SW__ !== "undefined" && __CCEDIT_SW__ === true
    && globalThis.isSecureContext === true && "serviceWorker" in navigator;
}

/**
 * Registers ./sw.js. When a new version has installed and waits, `onUpdate` gets `activate`, which tells the waiting
 * worker to take over and then reloads this page; nothing reloads on its own. A page whose worker another tab
 * switched gets `onUpdate` with a plain reload. A failed registration is logged once; the app works without it.
 */
export function registerServiceWorker(onUpdate: (activate: () => void) => void): void {
  // Checked here too, not only in serviceWorkerWanted(): with the define false, the minifier drops the rest, so the
  // offline file carries no service-worker code at all.
  if (typeof __CCEDIT_SW__ === "undefined" || __CCEDIT_SW__ !== true) return;
  if (!serviceWorkerWanted()) return;
  const container = navigator.serviceWorker;
  // The first worker installs with no page to replace: only a page already controlled has an update to offer.
  const controlled = container.controller !== null;
  let switching = false;
  container.addEventListener("controllerchange", () => {
    if (switching) page.reload();
    else if (controlled) onUpdate(() => page.reload());
  });
  const offer = (waiting: ServiceWorker): void => {
    if (container.controller === null) return;
    onUpdate(() => {
      // Another tab may have switched already: then this page only needs the reload.
      if (waiting.state !== "installed") {
        page.reload();
        return;
      }
      switching = true;
      waiting.postMessage({ type: "skip-waiting" });
    });
  };
  container.register("./sw.js").then(
    (registration) => {
      if (registration.waiting) offer(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed") offer(installing);
        });
      });
    },
    (e: unknown) => console.warn("ccedit: the service worker couldn't be registered; the editor works without it.", e),
  );
}
