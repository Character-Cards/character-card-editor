// Started by pattern-worker.test.ts with node:worker_threads: the pattern Worker's own handler on a real thread, so a
// runaway pattern can be stopped only by terminating the thread, as in a browser.
import { parentPort } from "node:worker_threads";
import { attach, type Port } from "../src/scripts/pattern.worker.ts";

const port: Port = { onmessage: null, postMessage: (m) => parentPort!.postMessage(m) };
attach(port);
parentPort!.on("message", (data) => port.onmessage?.({ data } as MessageEvent));
