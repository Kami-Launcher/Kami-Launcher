import { motion } from "framer-motion";
import { useLocalPref } from "../lib/localPref";
import { DEFAULT_DOCK_ARROWS, DOCK_ARROWS_KEY, type DockArrows } from "../lib/dockArrows";
import { useI18n } from "../lib/i18n";

/** Tiny symbol of the dock with its arrows stuck inside (one pill). */
function AttachedIcon() {
  return (
    <svg viewBox="0 0 64 22" className="h-5 w-16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="1" y="1.5" width="62" height="19" rx="9.5" />
      <path d="M9 7.5 6 11l3 3.5" />
      <circle cx="21" cy="11" r="3.2" />
      <circle cx="31" cy="11" r="3.2" />
      <circle cx="41" cy="11" r="3.2" />
      <rect x="48" y="8" width="3.4" height="3.4" rx=".8" />
      <path d="m58 7.5 3 3.5-3 3.5" />
    </svg>
  );
}

/** Tiny symbol of the dock with its arrows apart: a round button on each side of the pill. */
function ApartIcon() {
  return (
    <svg viewBox="0 0 64 22" className="h-5 w-16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="11" r="8" />
      <path d="M10.5 7.5 7.5 11l3 3.5" />
      <rect x="20" y="2.5" width="24" height="17" rx="8.5" />
      <circle cx="27" cy="11" r="2.6" />
      <circle cx="34" cy="11" r="2.6" />
      <rect x="39" y="9.4" width="3" height="3" rx=".7" />
      <circle cx="55" cy="11" r="8" />
      <path d="m53.5 7.5 3 3.5-3 3.5" />
    </svg>
  );
}

/** Two-way switch with the two dock symbols; the highlight glides from one to the other like the settings tabs. */
export function DockArrowsChoice() {
  const { pick } = useI18n();
  const [value, setValue] = useLocalPref<DockArrows>(DOCK_ARROWS_KEY, DEFAULT_DOCK_ARROWS);
  const current: DockArrows = value === "attached" ? "attached" : "apart";
  const options: { id: DockArrows; label: string; icon: JSX.Element }[] = [
    { id: "attached", label: pick("Flèches collées au dock", "Arrows attached to the dock"), icon: <AttachedIcon /> },
    { id: "apart", label: pick("Flèches séparées sur les côtés", "Arrows apart, on the sides"), icon: <ApartIcon /> },
  ];
  const index = current === "attached" ? 0 : 1;
  return (
    <div role="radiogroup" aria-label={pick("Flèches du dock de l'accueil", "Home dock arrows")} className="relative inline-grid shrink-0 auto-cols-fr grid-flow-col rounded-full bg-white/[0.06] p-[3px]">
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-[3px] left-[3px]" style={{ width: "calc((100% - 6px) / 2)" }}>
        <motion.span className="block h-full rounded-full bg-white shadow-sm" initial={false} animate={{ x: `${index * 100}%` }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} />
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
            className={`relative z-[1] flex h-9 items-center justify-center rounded-full px-4 transition-colors ${active ? "text-zinc-950" : "text-white/60 hover:text-white"}`}
          >
            {option.icon}
          </button>
        );
      })}
    </div>
  );
}
