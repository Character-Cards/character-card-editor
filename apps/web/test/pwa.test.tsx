import { afterEach, describe, expect, test, vi } from "vitest";
import { useEffect } from "react";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryStore, Workspace } from "@ccedit/workspace";
import { UPDATE_BANNER, UpdateBanner } from "../src/banners/UpdateBanner.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { page, useFlushRegistry } from "../src/state/WorkspaceContext.tsx";
import { registerServiceWorker, serviceWorkerWanted } from "../src/sw/register.ts";
import { listenForInstall, offerUpdate, resetPwaState } from "../src/sw/updates.ts";
import { Toolbar } from "../src/Toolbar.tsx";
import { importCard, renderReadOnly, renderWithWorkspace, v2Card } from "./helpers.tsx";

afterEach(() => {
  act(() => resetPwaState());
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
});

class FakeWorker extends EventTarget {
  state: ServiceWorkerState;
  constructor(state: ServiceWorkerState) {
    super();
    this.state = state;
  }
  postMessage = vi.fn();
  become(state: ServiceWorkerState): void {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}
class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
}
class FakeContainer extends EventTarget {
  controller: object | null;
  registration = new FakeRegistration();
  constructor(controller: object | null) {
    super();
    this.controller = controller;
  }
  register = vi.fn(async (_url: string) => this.registration);
}

/** A production static build over a secure context, with `container` as navigator.serviceWorker. */
function productionStatic(container: FakeContainer): void {
  vi.stubEnv("PROD", true);
  vi.stubGlobal("__CCEDIT_SW__", true);
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("registerServiceWorker", () => {
  test("registers ./sw.js only in a production static build over a secure context", async () => {
    const container = new FakeContainer(null);
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
    expect(serviceWorkerWanted()).toBe(false); // unit tests: not a production build
    vi.stubEnv("PROD", true);
    vi.stubGlobal("isSecureContext", true);
    expect(serviceWorkerWanted()).toBe(false); // no __CCEDIT_SW__: not the static build's define
    vi.stubGlobal("__CCEDIT_SW__", false);
    expect(serviceWorkerWanted()).toBe(false); // the offline file
    vi.stubGlobal("__CCEDIT_SW__", true);
    vi.stubGlobal("isSecureContext", false);
    registerServiceWorker(() => {});
    expect(container.register).not.toHaveBeenCalled(); // plain http on another host
    vi.stubGlobal("isSecureContext", true);
    registerServiceWorker(() => {});
    expect(container.register).toHaveBeenCalledExactlyOnceWith("./sw.js");
  });

  test("a waiting worker on a controlled page is offered; activate hands over, then the page reloads", async () => {
    const container = new FakeContainer({});
    const waiting = new FakeWorker("installed");
    container.registration.waiting = waiting;
    productionStatic(container);
    const reload = vi.spyOn(page, "reload").mockImplementation(() => {});
    const onUpdate = vi.fn<(activate: () => void) => void>();
    registerServiceWorker(onUpdate);
    await settle();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled(); // nothing reloads on its own
    onUpdate.mock.calls[0]![0]();
    expect(waiting.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "skip-waiting" });
    expect(reload).not.toHaveBeenCalled();
    container.dispatchEvent(new Event("controllerchange"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("an update found later is offered once installed; the first install is not an update", async () => {
    for (const controller of [{}, null]) {
      const container = new FakeContainer(controller);
      productionStatic(container);
      const onUpdate = vi.fn();
      registerServiceWorker(onUpdate);
      await settle();
      const installing = new FakeWorker("installing");
      container.registration.installing = installing;
      container.registration.dispatchEvent(new Event("updatefound"));
      expect(onUpdate).not.toHaveBeenCalled();
      installing.become("installed");
      expect(onUpdate).toHaveBeenCalledTimes(controller ? 1 : 0);
    }
  });

  test("another tab's switch offers a plain reload; a worker already switched just reloads", async () => {
    const container = new FakeContainer({});
    const waiting = new FakeWorker("installed");
    container.registration.waiting = waiting;
    productionStatic(container);
    const reload = vi.spyOn(page, "reload").mockImplementation(() => {});
    const onUpdate = vi.fn<(activate: () => void) => void>();
    registerServiceWorker(onUpdate);
    await settle();
    waiting.become("activated");
    container.dispatchEvent(new Event("controllerchange"));
    expect(reload).not.toHaveBeenCalled();
    expect(onUpdate).toHaveBeenCalledTimes(2);
    onUpdate.mock.calls[0]![0]();
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    onUpdate.mock.calls[1]![0]();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  test("a failed registration is logged once and otherwise ignored", async () => {
    const container = new FakeContainer(null);
    container.register.mockRejectedValue(new Error("blocked"));
    productionStatic(container);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => registerServiceWorker(() => {})).not.toThrow();
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

/** Registers a flusher that fails, as a draft that can't be committed does. */
function FailingDraft() {
  const { register } = useFlushRegistry();
  useEffect(() => register(async () => { throw new Error("the draft is invalid"); }), [register]);
  return null;
}

describe("update banner", () => {
  test("hidden until a new version waits", async () => {
    const store = new MemoryStore();
    await renderWithWorkspace(await Workspace.open({ store }), <UpdateBanner />);
    expect(screen.queryByText(UPDATE_BANNER)).toBeNull();
    act(() => offerUpdate(() => {}));
    expect(screen.getByRole("status").textContent).toContain(UPDATE_BANNER);
  });

  test("Reload commits a draft typed just before and saves it, then hands over", async () => {
    const store = new MemoryStore();
    const workspace = await Workspace.open({ store });
    const id = await importCard(workspace, v2Card());
    await renderWithWorkspace(workspace, <><UpdateBanner /><EditorTabs id={id} /></>);
    const user = userEvent.setup();
    const name = await screen.findByRole("textbox", { name: "Name" });
    let unsavedAtActivate: number | undefined;
    const activate = vi.fn(() => { unsavedAtActivate = workspace.unsaved().length; });
    act(() => offerUpdate(activate));
    await user.clear(name);
    await user.type(name, "Bea");
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(activate).toHaveBeenCalledTimes(1));
    expect(unsavedAtActivate).toBe(0);
    // Saved, not only applied: a fresh workspace over the same storage reads the edit.
    const reopened = await Workspace.open({ store });
    expect(((await reopened.card(id))!.card.data as { name: string }).name).toBe("Bea");
  });

  test("a draft that can't be committed stops the reload and says why", async () => {
    const workspace = await Workspace.open({ store: new MemoryStore() });
    await renderWithWorkspace(workspace, <><UpdateBanner /><FailingDraft /></>);
    const activate = vi.fn();
    act(() => offerUpdate(activate));
    await userEvent.setup().click(screen.getByRole("button", { name: "Reload" }));
    expect((await screen.findByRole("alert")).textContent).toContain("the draft is invalid");
    expect(activate).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Reload" }).disabled).toBe(false);
  });

  test("a read-only tab has nothing to save and just reloads", async () => {
    const workspace = await Workspace.open({ store: new MemoryStore() });
    await renderReadOnly(workspace, <><UpdateBanner /><FailingDraft /></>);
    const activate = vi.fn();
    act(() => offerUpdate(activate));
    await userEvent.setup().click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(activate).toHaveBeenCalledTimes(1));
  });
});

describe("Install", () => {
  test("shown only after the browser offers its install prompt; it shows the prompt once", async () => {
    const target = new EventTarget();
    listenForInstall(target);
    await renderWithWorkspace(await Workspace.open({ store: new MemoryStore() }), <Toolbar />);
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    const prompt = vi.fn(async () => ({ outcome: "accepted" }));
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt });
    act(() => void target.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true); // the browser's own mini-infobar is held back
    await userEvent.setup().click(screen.getByRole("button", { name: "Install" }));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
  });

  test("appinstalled hides it", async () => {
    const target = new EventTarget();
    listenForInstall(target);
    await renderWithWorkspace(await Workspace.open({ store: new MemoryStore() }), <Toolbar />);
    act(() => void target.dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: vi.fn() })));
    expect(screen.getByRole("button", { name: "Install" })).toBeTruthy();
    act(() => void target.dispatchEvent(new Event("appinstalled")));
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
  });
});
