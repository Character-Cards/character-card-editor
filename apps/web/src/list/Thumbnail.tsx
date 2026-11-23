import { useEffect, useState } from "react";
import type { CardSummary } from "@ccedit/workspace";
import { useWorkspace } from "../state/WorkspaceContext.tsx";

/** The card's stripped image (binaries "image") as an object URL, or its initial. */
export function Thumbnail({ summary }: { summary: CardSummary }) {
  const workspace = useWorkspace();
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    if (!summary.hasImage || typeof URL.createObjectURL !== "function") return;
    let live = true;
    let made: string | undefined;
    void workspace.binaries(summary.id).then((b) => {
      if (!live || !b.image) return;
      made = URL.createObjectURL(new Blob([b.image as Uint8Array<ArrayBuffer>], { type: "image/png" }));
      setUrl(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [workspace, summary.id, summary.hasImage, summary.updatedAt]);
  if (url) return <img className="thumb" src={url} alt="" width={40} height={40} />;
  return <span className="thumb thumb-letter" aria-hidden="true">{(summary.name.trim()[0] ?? "?").toUpperCase()}</span>;
}
