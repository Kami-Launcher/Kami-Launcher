import { useEffect, useRef, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDockLayout, type DockItem, type Zone } from "../lib/dockLayout";

/** The item currently picked up by the user: it folds into a small dot until it lands somewhere. */
let collapsedItem: DockItem | null = null;
const collapseListeners = new Set<() => void>();
export function setCollapsedItem(item: DockItem | null) {
  if (collapsedItem === item) return;
  collapsedItem = item;
  collapseListeners.forEach((l) => l());
}
const subscribeCollapsed = (cb: () => void) => {
  collapseListeners.add(cb);
  return () => collapseListeners.delete(cb);
};
const useCollapsed = () => useSyncExternalStore(subscribeCollapsed, () => collapsedItem, () => collapsedItem);

/** Latest scroll progress (0 → 1) of the home page, so a re-mounted quick dock starts with the right fade. */
export const heroFade = { progress: 0 };

type Slots = Partial<Record<Zone, HTMLElement>>;
let slots: Slots = {};
const listeners = new Set<() => void>();
function registerSlot(zone: Zone, el: HTMLElement | null) {
  if (el ? slots[zone] === el : !slots[zone]) return;
  slots = { ...slots };
  if (el) slots[zone] = el;
  else delete slots[zone];
  listeners.forEach((l) => l());
}
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const useSlots = () => useSyncExternalStore(subscribe, () => slots, () => slots);

export function getZoneElement(zone: Zone): HTMLElement | undefined {
  return slots[zone];
}

/**
 * The containers the movable elements are placed in: one row at the top (left / centre / right slots,
 * aligned with the logo and the window buttons), and one column group on each side, plus the bottom.
 * Elements in the same zone sit side by side in order, so they never overlap.
 */
export function DockZones() {
  const leftRef = useRef<HTMLDivElement | null>(null);
  const rightRef = useRef<HTMLDivElement | null>(null);

  // Pages keep their content clear of whatever occupies the side zones.
  useEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      const l = leftRef.current?.getBoundingClientRect().width ?? 0;
      const r = rightRef.current?.getBoundingClientRect().width ?? 0;
      root.style.setProperty("--gl-left-pad", `${Math.max(96, l > 0 ? 20 + l + 36 : 0)}px`);
      root.style.setProperty("--gl-right-pad", `${r > 0 ? 20 + r + 28 : 40}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (leftRef.current) ro.observe(leftRef.current);
    if (rightRef.current) ro.observe(rightRef.current);
    return () => ro.disconnect();
  }, []);

  const slot = (zone: Zone, extra = "") => (el: HTMLDivElement | null) => {
    registerSlot(zone, el);
    if (zone === "left") leftRef.current = el;
    if (zone === "right") rightRef.current = el;
    void extra;
  };

  return (
    <>
      <div
        className="pointer-events-none fixed top-4 z-40 flex h-12 items-center justify-between gap-3"
        style={{ left: 190, right: "calc(var(--gl-header-w, 330px) + 28px)" }}
      >
        <div ref={slot("top-left")} className="flex min-w-0 items-center gap-2.5" />
        <div ref={slot("top-center")} className="flex min-w-0 items-center justify-center gap-2.5" />
        <div ref={slot("top-right")} className="flex min-w-0 items-center justify-end gap-2.5" />
      </div>
      <div className="pointer-events-none fixed bottom-0 left-0 top-0 z-30 flex items-center pl-5">
        <div ref={slot("left")} className="flex max-h-[calc(100vh-9rem)] items-center gap-3 self-center" />
      </div>
      <div className="pointer-events-none fixed bottom-0 right-0 top-0 z-30 flex items-center pr-5">
        <div ref={slot("right")} className="flex max-h-[calc(100vh-9rem)] items-center gap-3 self-center" />
      </div>
      <div className="pointer-events-none fixed bottom-5 left-[90px] right-[90px] z-30 flex justify-center">
        <div ref={slot("bottom")} className="flex min-w-0 max-w-full items-center gap-3" />
      </div>
    </>
  );
}

/** Renders an element into the zone it is currently assigned to. `fade` ties it to the home-page scroll. */
export function DockItemSlot({
  item,
  fade = false,
  children,
}: {
  item: DockItem;
  fade?: boolean;
  children: (zone: Zone) => ReactNode;
}) {
  const layout = useDockLayout();
  const all = useSlots();
  const zone = layout.zones[item];
  const target = all[zone];
  const collapsed = useCollapsed() === item;
  if (!target) return null;
  const fadeStyle: React.CSSProperties = {};
  if (fade) {
    fadeStyle.opacity = "calc(1 - var(--hero-scroll, 0))";
    fadeStyle.scale = "calc(1 - var(--hero-scroll, 0) * 0.06)";
    fadeStyle.visibility = "var(--hero-dock-vis, visible)" as never;
    (fadeStyle as Record<string, string>)["--hero-scroll"] = heroFade.progress.toFixed(3);
    (fadeStyle as Record<string, string>)["--hero-dock-vis"] = heroFade.progress >= 1 ? "hidden" : "visible";
  }
  // Outer: takes part in the zone's flex row and glides when its neighbours change.
  // Inner: folds into a dot while the element is being dragged and unfolds when it lands.
  return createPortal(
    <motion.div
      layout="position"
      transition={{ type: "spring", stiffness: 420, damping: 38 }}
      data-dock-item={item}
      style={{ order: layout.order.indexOf(item) }}
      className={`pointer-events-auto min-h-0 min-w-0 ${item === "quick" || item === "friends" ? "shrink" : "shrink-0"}`}
    >
      <div style={fadeStyle} className="min-h-0 min-w-0">
        <motion.div
          initial={{ scale: 0.15, opacity: 0 }}
          animate={collapsed ? { scale: 0.15, opacity: 0 } : { scale: 1, opacity: 1 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="min-h-0 min-w-0"
        >
          {children(zone)}
        </motion.div>
      </div>
    </motion.div>,
    target
  );
}
