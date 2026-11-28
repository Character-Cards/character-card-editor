// Reading a caught value (character-card-specs 70658ea, V6): a thrown value can be anything the caller's own code
// throws, a getter's included, and a bare `instanceof` on a revoked Proxy throws a TypeError of its own, which would
// replace what was thrown (or make a function that never throws throw). Every `catch` in the core that reads a thrown
// value reads it through this.

/** `e instanceof C`, false where the check itself throws (a revoked Proxy). */
export function isInstance<T>(e: unknown, C: abstract new (...args: never[]) => T): e is T {
  try {
    return e instanceof C;
  } catch {
    return false;
  }
}

