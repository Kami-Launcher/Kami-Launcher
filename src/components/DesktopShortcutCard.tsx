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

const SHAPES: ShortcutShape[] = ["rounded", "circle", "square", "transparent"];
const CATS: ShortcutCat[] = ["white", "black"];

/** Windows only: choose how the desktop shortcut looks, then apply it to the real shortcut. */
export function DesktopShortcutCard() {
  const { pick } = useI18n();
  const platform = usePlatformInfo();
  const [stored, setStored] = useLocalPref<ShortcutStyle>(SHORTCUT_STYLE_KEY, DEFAULT_SHORTCUT_STYLE);
  const style = normalizeShortcutStyle(stored);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const shapeLabels: Record<ShortcutShape, string> = {
    rounded: pick("Carré arrondi", "Rounded square", "Cuadrado redondeado", "Abgerundetes Quadrat", "Zaokrąglony kwadrat"),
    circle: pick("Rond", "Circle", "Círculo", "Kreis", "Koło"),
    square: pick("Carré", "Square", "Cuadrado", "Quadrat", "Kwadrat"),
    transparent: pick("Transparent", "Transparent", "Transparente", "Transparent", "Przezroczysty"),
  };
  const catLabels: Record<ShortcutCat, string> = {
    white: pick("Chat blanc, yeux noirs", "White cat, black eyes", "Gato blanco, ojos negros", "Weiße Katze, schwarze Augen", "Biały kot, czarne oczy"),
    black: pick("Chat noir, yeux blancs", "Black cat, white eyes", "Gato negro, ojos blancos", "Schwarze Katze, weiße Augen", "Czarny kot, białe oczy"),
  };
  const shapePreviews = useMemo(
    () => Object.fromEntries(SHAPES.map((shape) => [shape, shortcutPreviewUrl({ ...style, shape })])) as Record<ShortcutShape, string>,
    [style.cat]
  );
  const catPreviews = useMemo(
    () => Object.fromEntries(CATS.map((cat) => [cat, shortcutPreviewUrl({ ...style, cat })])) as Record<ShortcutCat, string>,
    [style.shape]
  );

  const isWindows = platform ? platform.os === "windows" : /Windows/i.test(navigator.userAgent);
  if (!isWindows) return null;

  const apply = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await api.applyDesktopShortcut(await shortcutPngBytes(style));
      setNotice({
        ok: true,
        text: pick(
          "Raccourci du bureau mis à jour. Si l'icône ne change pas tout de suite, patiente quelques secondes.",
          "Desktop shortcut updated. If the icon does not change right away, wait a few seconds.",
          "Acceso directo del escritorio actualizado. Si el icono no cambia enseguida, espera unos segundos.",
          "Desktop-Verknüpfung aktualisiert. Ändert sich das Symbol nicht sofort, warte ein paar Sekunden.",
          "Skrót na pulpicie zaktualizowany. Jeśli ikona nie zmieni się od razu, poczekaj kilka sekund."
        ),
      });
    } catch (error) {
      setNotice({ ok: false, text: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const option = (active: boolean, onClick: () => void, src: string, label: string) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-3 rounded-xl p-2.5 text-left text-xs transition ${active ? "bg-white/15 ring-1 ring-white/70 text-white" : "bg-white/[0.05] text-white/70 hover:bg-white/10"}`}
    >
      <img src={src} alt="" className="h-12 w-12 shrink-0 rounded-lg bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:12px_12px]" />
      <span className="min-w-0 flex-1">{label}</span>
    </button>
  );

  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div>
        <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
          {pick("Raccourci du bureau", "Desktop shortcut", "Acceso directo del escritorio", "Desktop-Verknüpfung", "Skrót na pulpicie")}
        </div>
        <p className="mt-1 text-xs text-white/50">
          {pick(
            "Choisis la forme de l'icône et la couleur du chat. Le fond prend la couleur des yeux (sauf en transparent).",
            "Pick the icon shape and the cat's colour. The background takes the eyes' colour (except when transparent).",
            "Elige la forma del icono y el color del gato. El fondo toma el color de los ojos (salvo en transparente).",
            "Wähle die Form des Symbols und die Farbe der Katze. Der Hintergrund übernimmt die Augenfarbe (außer bei transparent).",
            "Wybierz kształt ikony i kolor kota. Tło przyjmuje kolor oczu (poza trybem przezroczystym)."
          )}
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {SHAPES.map((shape) => option(style.shape === shape, () => setStored({ ...style, shape }), shapePreviews[shape], shapeLabels[shape]))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {CATS.map((cat) => option(style.cat === cat, () => setStored({ ...style, cat }), catPreviews[cat], catLabels[cat]))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void apply()}
          disabled={busy}
          className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white/90 disabled:opacity-50"
        >
          {busy
            ? pick("Application…", "Applying…", "Aplicando…", "Wird angewendet…", "Stosowanie…")
            : pick("Appliquer au raccourci du bureau", "Apply to the desktop shortcut", "Aplicar al acceso directo del escritorio", "Auf die Desktop-Verknüpfung anwenden", "Zastosuj do skrótu na pulpicie")}
        </button>
        {notice && <span className={`text-xs ${notice.ok ? "text-emerald-300" : "text-red-300"}`}>{notice.text}</span>}
      </div>
    </div>
  );
}
