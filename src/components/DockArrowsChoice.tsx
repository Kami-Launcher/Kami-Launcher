import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, LayoutGrid } from "lucide-react";
import { useLocalPref } from "../lib/localPref";
import { DEFAULT_DOCK_ARROWS, DOCK_ARROWS_KEY, type DockArrows } from "../lib/dockArrows";
import { useI18n } from "../lib/i18n";

const pill = "gl-nav-dock flex h-10 items-center gap-1.5 rounded-full border border-white/10 px-2 shadow-[0_8px_22px_rgba(0,0,0,0.45)]";
const roundButton = "gl-nav-dock flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 text-white/65 shadow-[0_8px_22px_rgba(0,0,0,0.45)]";

/** Stand-in for the game icons: a lighter round dot. */
function Dots() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-6 w-6 shrink-0 rounded-full" style={{ backgroundColor: "color-mix(in srgb, var(--gl-dock-bg, #08090d) 70%, #fff)" }} />
      ))}
    </>
  );
}

/** Same bits as the real dock: separator, then the library button. */
function Library() {
  return (
    <>
      <span className="mx-0.5 h-5 shrink-0 border-l border-white/10" />
      <span className="flex h-7 w-7 shrink-0 items-center justify-center text-white/65">
        <LayoutGrid className="h-4 w-4" strokeWidth={1.75} />
      </span>
    </>
  );
}

/** The real dock with its arrows stuck inside (one pill). */
function AttachedDock() {
  return (
    <div className={pill}>
      <ChevronLeft className="h-4 w-4 shrink-0 text-white/65" strokeWidth={2} />
      <Dots />
      <Library />
      <ChevronRight className="h-4 w-4 shrink-0 text-white/65" strokeWidth={2} />
    </div>
  );
}

/** The real dock with a round arrow button on each side. */
function ApartDock() {
  return (
    <div className="flex items-center gap-2">
      <span className={roundButton}><ChevronLeft className="h-4 w-4" strokeWidth={2} /></span>
      <div className={pill}>
        <Dots />
        <Library />
      </div>
      <span className={roundButton}><ChevronRight className="h-4 w-4" strokeWidth={2} /></span>
    </div>
  );
}

/** Two-way choice showing the two docks; the highlight glides from one to the other like the settings tabs. */
export function DockArrowsChoice() {
  const { pick } = useI18n();
  const [value, setValue] = useLocalPref<DockArrows>(DOCK_ARROWS_KEY, DEFAULT_DOCK_ARROWS);
  const current: DockArrows = value === "attached" ? "attached" : "apart";
  const options: { id: DockArrows; label: string; preview: JSX.Element }[] = [
    { id: "attached", label: pick("Flèches collées au dock", "Arrows attached to the dock"), preview: <AttachedDock /> },
    { id: "apart", label: pick("Flèches séparées sur les côtés", "Arrows apart, on the sides"), preview: <ApartDock /> },
  ];
  const index = current === "attached" ? 0 : 1;
  return (
    <div role="radiogroup" aria-label={pick("Flèches du dock de l'accueil", "Home dock arrows")} className="relative grid w-full grid-cols-2 gap-2 rounded-[2rem] bg-white/[0.06] gl-track p-1.5">
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-1.5 left-1.5" style={{ width: "calc((100% - 20px) / 2)" }}>
        <motion.span className="block h-full rounded-[1.6rem] bg-white/15 ring-1 ring-white/70" initial={false} animate={{ x: `calc(${index * 100}% + ${index * 8}px)` }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} />
      </span>
      {options.map((option) => {
        const active = option.id === current;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option.label}
            title={option.label}
            onClick={() => setValue(option.id)}
            className={`relative z-[1] flex h-16 items-center justify-center rounded-[1.6rem] transition-opacity ${active ? "opacity-100" : "opacity-60 hover:opacity-100"}`}
          >
            {option.preview}
          </button>
        );
      })}
    </div>
  );
}
