import { useIsPresent, type Variants } from "framer-motion";

/**
 * Fade for full-screen overlays. `custom` (set on AnimatePresence) is true when one overlay
 * replaces another: the new one appears fully opaque and the old one is dropped at once,
 * so the hero screen underneath never shows through between them.
 */
export const OVERLAY_FADE: Variants = {
  hidden: (instant: boolean) => ({ opacity: instant ? 1 : 0 }),
  shown: { opacity: 1, transition: { duration: 0.2 } },
  // Captures hides its grid behind the full-screen preview; one motion owner, no CSS opacity fight
  preview: { opacity: 0, transition: { duration: 0.15 } },
  leave: (instant: boolean) => ({
    opacity: instant ? 1 : 0,
    transition: { duration: instant ? 0 : 0.2 },
  }),
};

/**
 * An overlay that is playing its exit animation is still mounted for a moment (and can even get
 * stuck there if the user navigates very fast). It must never catch clicks meant for the page that
 * is now on screen, so it becomes click-through and hidden from keyboard/AT as soon as it is leaving.
 */
export function useLeavingGuard() {
  const isPresent = useIsPresent();
  return {
    isPresent,
    style: isPresent ? undefined : ({ pointerEvents: "none" } as const),
    "aria-hidden": isPresent ? undefined : true,
  };
}
