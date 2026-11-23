import { handleValidate, type ValidateRequest } from "./protocol.ts";

/** The end of a channel the Worker answers on: its global scope in a browser, a MessagePort in tests. */
export interface Port {
  onmessage: ((e: MessageEvent<ValidateRequest>) => void) | null;
  postMessage(message: unknown): void;
}

/** Answers every request on `port` with handleValidate's response. */
export function attach(port: Port): void {
  port.onmessage = (e) => port.postMessage(handleValidate(e.data));
}

// Only inside a Worker: importing this module elsewhere (tests) attaches nothing.
if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === "function") attach(self as unknown as Port);
