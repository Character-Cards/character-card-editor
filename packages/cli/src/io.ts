/** Where a command writes. Tests pass collectors; main passes process streams. */
export interface Io {
  out(text: string): void;
  err(text: string): void;
}
