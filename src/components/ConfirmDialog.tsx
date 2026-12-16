import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../lib/i18n";

/** Opaque confirmation window for actions that cannot be undone. */
export function ConfirmDialog({ title, message, confirmLabel, secondaryLabel, onSecondary, onConfirm, onCancel }: {
  title: string;
  message: string;
  confirmLabel?: string;
  secondaryLabel?: string;
  onSecondary?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { pick } = useI18n();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-6" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div role="alertdialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#141416] p-5 shadow-2xl">
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        <p className="mt-2 text-xs leading-relaxed text-white/60">{message}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus onClick={onCancel} className="rounded-full bg-[#27272a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3f3f46]">
            {pick("Annuler", "Cancel", "Cancelar", "Abbrechen")}
          </button>
          {secondaryLabel && onSecondary && (
            <button type="button" onClick={onSecondary} className="rounded-full bg-[#27272a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3f3f46]">
              {secondaryLabel}
            </button>
          )}
          <button type="button" onClick={onConfirm} className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200">
            {confirmLabel ?? pick("Réinitialiser", "Reset", "Restablecer", "Zurücksetzen")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
