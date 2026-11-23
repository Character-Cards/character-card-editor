/** A tiny typed event emitter. A listener that throws is reported to the console and does not stop the others. */
export class Emitter<E> {
  readonly #listeners = new Set<(e: E) => void>();

  on(listener: (e: E) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  emit(event: E): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(event);
      } catch (e) {
        console.error("A workspace event listener threw:", e);
      }
    }
  }
}
