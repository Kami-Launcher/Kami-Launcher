import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../lib/i18n";

type Pending = { message: string; resolve: (ok: boolean) => void };
const EVENT = "game-launcher:confirm";

/**
 * In-app replacement for window.confirm (the native dialog is unreliable in the desktop webview: it can answer
 * "yes" before the user clicks). Resolves true only when the user presses the confirm button.
 */
export function askConfirm(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent<Pending>(EVENT, { detail: { message, resolve } }));
  });
}

/** Renders the confirmation dialog; mounted once at the app root. */
export function ConfirmHost() {
  const { pick } = useI18n();
  const [queue, setQueue] = useState<Pending[]>([]);
  useEffect(() => {
    const on = (event: Event) => setQueue((current) => [...current, (event as CustomEvent<Pending>).detail]);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      answer(false);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  if (!current) return null;
  const answer = (ok: boolean) => {
    current.resolve(ok);
    setQueue((items) => items.slice(1));
  };
  return createPortal(
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-4" onPointerDown={() => answer(false)}>
      <div role="alertdialog" aria-modal="true" onPointerDown={(event) => event.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#101014] p-5 shadow-2xl">
        <p className="text-sm leading-relaxed text-white">{current.message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" autoFocus onClick={() => answer(false)} className="rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15">
            {pick("Annuler", "Cancel")}
          </button>
          <button type="button" onClick={() => answer(true)} className="rounded-full bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400">
            {pick("Confirmer", "Confirm")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
