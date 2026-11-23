import ValidationWorker from "../validate/validate.worker.ts?worker&inline";

/** The app's Workers in the offline file: their code is inlined and each starts from a blob: URL (CSP
 * `worker-src blob:`), since a file:// page can't load a Worker from a file. Same exports as spawn.ts. */
export const spawnValidationWorker = (): Worker => new ValidationWorker({ name: "ccedit-validate" });
