import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardPaste, Link2 } from "lucide-react";
import { useI18n } from "../lib/i18n";

const POPUP_WIDTH = 340;

/** "Lien" button next to "Image locale": opens a small field where an image address (https://…) is pasted. */
export function ImageLinkButton({ onSubmit }: { onSubmit: (url: string) => void | Promise<void> }) {
  const { pick } = useI18n();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);

  // The popup lives on top of the page (not inside the row), so no other block can cover it; it follows the button when the page scrolls.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      setPos({
        left: Math.max(8, Math.min(rect.right - POPUP_WIDTH, window.innerWidth - POPUP_WIDTH - 8)),
        top: Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 170)),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  const readClipboard = async () => {
    try {
      const copied = (await navigator.clipboard.readText()).trim();
      if (/^https?:\/\/\S+$/i.test(copied)) {
        setValue(copied);
        setError(false);
        return true;
      }
    } catch {
      /* clipboard not readable: the address can still be pasted by hand */
    }
    return false;
  };

  const submit = async () => {
    const url = value.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      setError(true);
      return;
    }
    await onSubmit(url);
    setValue("");
    setError(false);
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          const opening = !open;
          setOpen(opening);
          setError(false);
          // An image address already copied (e.g. from SteamGridDB) is proposed straight away.
          if (opening) void readClipboard();
        }}
        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
      >
        <Link2 className="h-3.5 w-3.5" />
        <span>{pick("Lien", "Link")}</span>
      </button>
      {open &&
        createPortal(
          <div
            style={{ position: "fixed", left: pos.left, top: pos.top, width: POPUP_WIDTH, zIndex: 1000 }}
            className="flex flex-col gap-2 rounded-2xl border border-white/15 bg-[#101014] p-3 shadow-2xl"
          >
            <div className="flex gap-2">
              <input
                autoFocus
                value={value}
                onChange={(event) => { setValue(event.target.value); setError(false); }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); void submit(); }
                  if (event.key === "Escape") { event.stopPropagation(); setOpen(false); }
                }}
                placeholder="https://…"
                className={`h-9 min-w-0 flex-1 rounded-lg border bg-black/30 px-3 text-xs text-white outline-none ${error ? "border-rose-400/70" : "border-white/10 focus:border-white/30"}`}
              />
              <button
                type="button"
                onClick={() => void readClipboard().then((ok) => { if (!ok) setError(true); })}
                title={pick("Coller l'adresse copiée", "Paste the copied address")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/15"
              >
                <ClipboardPaste className="h-4 w-4" />
              </button>
            </div>
            {error && <p className="text-[11px] text-rose-300">{pick("Colle une adresse qui commence par http:// ou https://", "Paste an address starting with http:// or https://")}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs text-white hover:bg-white/15">{pick("Annuler", "Cancel")}</button>
              <button type="button" onClick={() => void submit()} className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-zinc-200">OK</button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
