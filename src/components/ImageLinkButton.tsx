import { useState } from "react";
import { Link2 } from "lucide-react";
import { useI18n } from "../lib/i18n";

/** "Lien" button next to "Image locale": opens a small field where an image address (https://…) is pasted. */
export function ImageLinkButton({ onSubmit }: { onSubmit: (url: string) => void | Promise<void> }) {
  const { pick } = useI18n();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);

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
        type="button"
        onClick={() => {
          const opening = !open;
          setOpen(opening);
          setError(false);
          // An image address already copied (e.g. from SteamGridDB) is proposed straight away.
          if (opening) {
            navigator.clipboard?.readText().then((text) => {
              const copied = text.trim();
              if (/^https?:\/\/\S+$/i.test(copied)) setValue((current) => current || copied);
            }).catch(() => undefined);
          }
        }}
        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
      >
        <Link2 className="h-3.5 w-3.5" />
        <span>{pick("Lien", "Link")}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 flex w-80 max-w-[85vw] flex-col gap-2 rounded-2xl border border-white/15 bg-[#101014] p-3 shadow-2xl">
          <input
            autoFocus
            value={value}
            onChange={(event) => { setValue(event.target.value); setError(false); }}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); void submit(); }
              if (event.key === "Escape") { event.stopPropagation(); setOpen(false); }
            }}
            placeholder="https://…"
            className={`h-9 rounded-lg border bg-black/30 px-3 text-xs text-white outline-none ${error ? "border-rose-400/70" : "border-white/10 focus:border-white/30"}`}
          />
          {error && <p className="text-[11px] text-rose-300">{pick("Colle une adresse qui commence par http:// ou https://", "Paste an address starting with http:// or https://")}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs text-white hover:bg-white/15">{pick("Annuler", "Cancel")}</button>
            <button type="button" onClick={() => void submit()} className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-zinc-200">OK</button>
          </div>
        </div>
      )}
    </div>
  );
}
