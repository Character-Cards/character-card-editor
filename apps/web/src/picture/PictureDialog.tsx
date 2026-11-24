import { useEffect, useRef, useState, type JSX } from "react";
import { Dialog } from "radix-ui";
import { formatBytes } from "../layout/StatusBar.tsx";

const startsWith = (bytes: Uint8Array, at: number, sig: readonly number[]): boolean => sig.every((b, i) => bytes[at + i] === b);
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** The picture's media type from its first bytes ("" when unknown: the browser then decides). */
export function pictureType(bytes: Uint8Array): string {
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, 0, ascii("GIF8"))) return "image/gif";
  if (startsWith(bytes, 0, ascii("RIFF")) && startsWith(bytes, 8, ascii("WEBP"))) return "image/webp";
  if (startsWith(bytes, 4, ascii("ftypavi"))) return "image/avif";
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart();
  if (head.startsWith("<") && /<svg[\s>]/i.test(head)) return "image/svg+xml";
  return "";
}

type Shown = { state: "loading" } | { state: "shown"; width: number; height: number } | { state: "broken" };

/**
 * Phase 6 §4: one picture at full size, in the app's Radix dialog. Fit (the whole picture in the window) or 100%
 * (natural size, scrolling); pixel and file size below. Read-only: it changes nothing. It makes its own blob URL from
 * `bytes` and revokes it when it closes, so the list's or tab's URLs are never touched. Focus returns to `opener` (the
 * button the click came from: Safari and Firefox on macOS don't focus a clicked button); when that is gone, to what
 * `restoreFocus` finds (the list row by card id); when neither is given, to the element that had focus on opening.
 */
export function PictureDialog({ open, onOpenChange, bytes, label, type, opener, restoreFocus }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  bytes: Uint8Array | undefined;
  label: string;
  /** The picture's media type when the caller knows it; the first bytes are only the fallback. */
  type?: string;
  /** The element the opening click came from. */
  opener?: HTMLElement | null | undefined;
  /** Where focus goes when `opener` is no longer in the page (a virtual row that unmounted). */
  restoreFocus?: (() => HTMLElement | null | undefined) | undefined;
}): JSX.Element {
  const [url, setUrl] = useState<string | undefined>();
  const [fit, setFit] = useState(true);
  const [shown, setShown] = useState<Shown>({ state: "loading" });
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setShown({ state: "loading" });
    setFit(true);
    if (!open || bytes === undefined || typeof URL.createObjectURL !== "function") {
      setUrl(undefined);
      return;
    }
    const made = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: type || pictureType(bytes) }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [open, bytes, type]);

  const size = bytes === undefined ? "" : formatBytes(bytes.length);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog picture-dialog"
          onOpenAutoFocus={() => { returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const target = [opener, restoreFocus?.(), returnTo.current].find((el) => el?.isConnected);
            target?.focus();
          }}>
          <Dialog.Title>{label}</Dialog.Title>
          <Dialog.Description className="visually-hidden">The picture at full size.</Dialog.Description>
          <div className="picture-modes" role="group" aria-label="Size">
            <button type="button" aria-pressed={fit} onClick={() => setFit(true)}>Fit</button>
            <button type="button" aria-pressed={!fit} onClick={() => setFit(false)}>100%</button>
          </div>
          <div className="picture-frame">
            {bytes === undefined ? <p role="status">Loading the picture…</p>
              : shown.state === "broken" ? <p role="alert">This picture can't be shown ({size}).</p>
              : url !== undefined && (
                <img className={`picture ${fit ? "fit" : "natural"}`} src={url} alt={label}
                  onLoad={(e) => setShown({ state: "shown", width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
                  onError={() => setShown({ state: "broken" })} />
              )}
          </div>
          {bytes !== undefined && shown.state !== "broken" && (
            <p className="hint">{shown.state === "shown" ? `${shown.width} × ${shown.height} pixels · ${size}` : size}</p>
          )}
          <div className="dialog-buttons">
            <Dialog.Close asChild><button type="button">Close</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
