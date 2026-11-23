import { useEffect, useState } from "react";
import type { CardSummary } from "@ccedit/workspace";
import { useWorkspace } from "../state/WorkspaceContext.tsx";

/** The card's stripped image (workspace.image: the picture only, no assets) as an object URL, or its initial.
 * Read again only when the card, whether it has a picture, or its image revision (binaries replaced by reset or
 * restore) changes; not on every edit. */
export function Thumbnail({ summary }: { summary: CardSummary }) {
  const workspace = useWorkspace();
  const [url, setUrl] = useState<string | undefined>();
  const { id, hasImage } = summary;
  const imageRev = summary.imageRev ?? 0;
  useEffect(() => {
    setUrl(undefined);
    if (!hasImage || typeof URL.createObjectURL !== "function") return;
    let live = true;
    let made: string | undefined;
    void workspace.image(id).then((image) => {
      if (!live || !image) return;
      made = URL.createObjectURL(new Blob([image as Uint8Array<ArrayBuffer>], { type: "image/png" }));
      setUrl(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [workspace, id, hasImage, imageRev]);
  if (url) return <img className="thumb" src={url} alt="" width={40} height={40} />;
  return <span className="thumb thumb-letter" aria-hidden="true">{(summary.name.trim()[0] ?? "?").toUpperCase()}</span>;
}
