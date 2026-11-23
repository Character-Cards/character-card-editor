import { useSyncExternalStore } from "react";

/** A tiny external store: set outside React (main.tsx, browser events), read with useSyncExternalStore. */
function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: (): T => value,
    set: (next: T): void => {
      value = next;
      for (const l of listeners) l();
    },
    subscribe: (l: () => void): (() => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

const update = store<(() => void) | undefined>(undefined);

/** registerServiceWorker's onUpdate: a new version is ready, and `activate` switches to it (and reloads). */
export function offerUpdate(activate: () => void): void {
  update.set(activate);
}

/** The pending update's activate, or undefined when there is none. */
export function useUpdate(): (() => void) | undefined {
  return useSyncExternalStore(update.subscribe, update.get);
}

/** Chromium's deferred install prompt (beforeinstallprompt); other browsers have their own install UI. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

const install = store<InstallPromptEvent | undefined>(undefined);

/** Keeps the browser's install prompt for the toolbar's Install button instead of letting the browser show it. */
export function listenForInstall(target: EventTarget = globalThis): void {
  target.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    install.set(e as InstallPromptEvent);
  });
  target.addEventListener("appinstalled", () => install.set(undefined));
}

/** Shows the browser's install prompt (each prompt can be used once), or undefined when the browser offered none. */
export function useInstall(): (() => Promise<void>) | undefined {
  const prompt = useSyncExternalStore(install.subscribe, install.get);
  if (prompt === undefined) return undefined;
  return async () => {
    install.set(undefined);
    await prompt.prompt();
  };
}

/** Tests: forget any offered update and install prompt. */
export function resetPwaState(): void {
  update.set(undefined);
  install.set(undefined);
}
