import { useState } from "react";
import { useBackUp } from "../backup/useBackUp.ts";

/** "Back up workspace": every stored card, original included, as one zip download (§4.4). */
export function BackupButton({ className }: { className?: string }) {
  const backUp = useBackUp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const run = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await backUp();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className={className} onClick={() => void run()} disabled={busy}>
        {busy ? "Backing up…" : "Back up workspace"}
      </button>
      {error && <span role="alert" className="inline-error">The backup failed: {error}</span>}
    </>
  );
}
