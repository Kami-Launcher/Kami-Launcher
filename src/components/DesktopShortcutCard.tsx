import { useMemo, useState } from "react";
import { api } from "../lib/tauri";
import { useLocalPref } from "../lib/localPref";
import { usePlatformInfo } from "../lib/platformInfo";
import { useI18n } from "../lib/i18n";
import {
  DEFAULT_SHORTCUT_STYLE,
  SHORTCUT_STYLE_KEY,
  normalizeShortcutStyle,
  shortcutPngBytes,
  shortcutPreviewUrl,
  type ShortcutCat,
  type ShortcutShape,
  type ShortcutStyle,
} from "../lib/shortcutIcon";

import { SlidingChoice } from "./SlidingChoice";

const SHAPES: ShortcutShape[] = ["rounded", "square", "circle", "transparent"];
const CATS: ShortcutCat[] = ["white", "black"];

/** Windows only: choose how the desktop shortcut looks, then apply it to the real shortcut. */
export function DesktopShortcutCard() {
  const { pick } = useI18n();
  const platform = usePlatformInfo();
  const [stored, setStored] = useLocalPref<ShortcutStyle>(SHORTCUT_STYLE_KEY, DEFAULT_SHORTCUT_STYLE);
  const style = normalizeShortcutStyle(stored);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const preview = useMemo(() => shortcutPreviewUrl(style, 112), [style.shape, style.cat]);

  const isWindows = platform ? platform.os === "windows" : /Windows/i.test(navigator.userAgent);
  if (!isWindows) return null;

  const shapeLabels: Record<ShortcutShape, string> = {
    rounded: pick("Carré arrondi", "Rounded square", "Cuadrado redondeado", "Abgerundetes Quadrat", "Zaokrąglony kwadrat"),
    square: pick("Carré", "Square", "Cuadrado", "Quadrat", "Kwadrat"),
    circle: pick("Rond", "Circle", "Círculo", "Kreis", "Koło"),
    transparent: pick("Transparent", "Transparent", "Transparente", "Transparent", "Przezroczysty"),
  };
  const catLabels: Record<ShortcutCat, string> = {
    white: pick("Chat blanc", "White cat", "Gato blanco", "Weiße Katze", "Biały kot"),
    black: pick("Chat noir", "Black cat", "Gato negro", "Schwarze Katze", "Czarny kot"),
  };

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice({ ok: true, text: success });
    } catch (error) {
      setNotice({ ok: false, text: String(error) });
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  };

  const apply = () =>
    run(
      async () => api.applyDesktopShortcut(await shortcutPngBytes(style)),
      pick(
        "Raccourci du bureau mis à jour. Si l'icône ne change pas tout de suite, patiente quelques secondes.",
        "Desktop shortcut updated. If the icon does not change right away, wait a few seconds.",
        "Acceso directo del escritorio actualizado. Si el icono no cambia enseguida, espera unos segundos.",
        "Desktop-Verknüpfung aktualisiert. Ändert sich das Symbol nicht sofort, warte ein paar Sekunden.",
        "Skrót na pulpicie zaktualizowany. Jeśli ikona nie zmieni się od razu, poczekaj kilka sekund."
      )
    );
  const remove = () =>
    run(
      () => api.removeDesktopShortcut(),
      pick("Raccourci du bureau retiré.", "Desktop shortcut removed.", "Acceso directo del escritorio eliminado.", "Desktop-Verknüpfung entfernt.", "Skrót na pulpicie usunięty.")
    );

  const buttonClass = "rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50";

  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
        {pick("Raccourci du bureau", "Desktop shortcut", "Acceso directo del escritorio", "Desktop-Verknüpfung", "Skrót na pulpicie")}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <img src={preview} alt="" className="h-14 w-14 shrink-0 bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:12px_12px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="w-32 shrink-0 text-xs text-white/65">{pick("Forme du raccourci", "Shortcut shape", "Forma del acceso directo", "Form der Verknüpfung", "Kształt skrótu")}</span>
            <SlidingChoice value={style.shape} options={SHAPES.map((value) => ({ value, label: shapeLabels[value] }))} onChange={(shape) => setStored({ ...style, shape })} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="w-32 shrink-0 text-xs text-white/65">{pick("Couleur du raccourci", "Shortcut colour", "Color del acceso directo", "Farbe der Verknüpfung", "Kolor skrótu")}</span>
            <SlidingChoice value={style.cat} options={CATS.map((value) => ({ value, label: catLabels[value] }))} onChange={(cat) => setStored({ ...style, cat })} />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void apply()} disabled={busy} className={`${buttonClass} bg-white text-zinc-950 hover:bg-white/90`}>
          {busy ? pick("En cours…", "Working…", "En curso…", "Läuft…", "W toku…") : pick("Appliquer au raccourci du bureau", "Apply to the desktop shortcut", "Aplicar al acceso directo del escritorio", "Auf die Desktop-Verknüpfung anwenden", "Zastosuj do skrótu na pulpicie")}
        </button>
        <button
          type="button"
          onClick={() => (confirmRemove ? void remove() : setConfirmRemove(true))}
          onBlur={() => setConfirmRemove(false)}
          disabled={busy}
          className={`${buttonClass} ${confirmRemove ? "bg-red-500/20 text-red-200 hover:bg-red-500/30" : "bg-white/[0.08] text-white/80 hover:bg-white/[0.15]"}`}
        >
          {confirmRemove
            ? pick("Confirmer le retrait ?", "Confirm removal?", "¿Confirmar la eliminación?", "Entfernen bestätigen?", "Potwierdzić usunięcie?")
            : pick("Retirer le raccourci du bureau", "Remove the desktop shortcut", "Quitar el acceso directo del escritorio", "Desktop-Verknüpfung entfernen", "Usuń skrót z pulpitu")}
        </button>
      </div>
      {notice && <p className={`text-xs ${notice.ok ? "text-emerald-300" : "text-red-300"}`}>{notice.text}</p>}
    </div>
  );
}
