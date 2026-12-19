import { tr } from "../lib/i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { autoCapItem, autoPlaceItem, clearAutoLayout, notifyDock, ALL_ITEMS, DEFAULT_DOCK_LAYOUT, isVertical, useDockLayout, type DockItem, type Zone } from "../lib/dockLayout";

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

/** The item being slid along its edge: it must follow the pointer without the gliding animation. */
let slidingItem: DockItem | null = null;
const slidingListeners = new Set<() => void>();
export function setSlidingItem(item: DockItem | null) {
  if (slidingItem === item) return;
  slidingItem = item;
  slidingListeners.forEach((l) => l());
}
const subscribeSliding = (cb: () => void) => {
  slidingListeners.add(cb);
  return () => slidingListeners.delete(cb);
};
const useSliding = () => useSyncExternalStore(subscribeSliding, () => slidingItem, () => slidingItem);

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
 * The containers the movable elements are placed in: the top line (aligned with the logo and the window
 * buttons), one column on each side and the bottom line. Inside a container every element sits at its own
 * position along the line (free, with magnets when it is dropped), so they can be slid anywhere.
 */
const MIN_FRIENDS = 3;
const MIN_ICONS = 4;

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

  // Two elements of the same edge must never overlap (window resized, friends list longer…): push them apart.
  const layout = useDockLayout();
  const lastSize = useRef({ w: window.innerWidth, h: window.innerHeight });
  // Which elements are on screen and how long each edge is: when an element goes away (changing page) or an edge gets
  // longer, the temporary adjustments are forgotten so everything returns to where the person put it.
  const lastPresent = useRef("");
  const lastLengths = useRef<Partial<Record<Zone, number>>>({});
  useEffect(() => {
    const GAP = 12;
    const resolve = () => {
      if (slidingItem || collapsedItem) return;
      const present = ALL_ITEMS.filter((id) => Object.values(slots).some((el) => el?.querySelector(`[data-dock-item="${id}"]`))).join(",");
      let longer = false;
      const lengths: Partial<Record<Zone, number>> = {};
      for (const zone of ["top", "left", "right", "bottom"] as Zone[]) {
        const box = slots[zone]?.getBoundingClientRect();
        if (!box) continue;
        const len = isVertical(zone) ? box.height : box.width;
        lengths[zone] = len;
        if (len > (lastLengths.current[zone] ?? len) + 4) longer = true;
      }
      lastLengths.current = lengths;
      if (present !== lastPresent.current || longer) {
        lastPresent.current = present;
        // The layout changes, which runs this check again with the restored positions.
        if (clearAutoLayout()) return;
      }
      for (const zone of ["top", "left", "right", "bottom"] as Zone[]) {
        const el = slots[zone];
        if (!el) continue;
        const box = el.getBoundingClientRect();
        const vertical = isVertical(zone);
        const start = vertical ? box.top : box.left;
        const length = vertical ? box.height : box.width;
        const items = ALL_ITEMS.filter((i) => layout.zones[i] === zone)
          .map((id) => {
            const node = el.querySelector<HTMLElement>(`[data-dock-item="${id}"]`);
            if (!node) return null;
            const r = node.getBoundingClientRect();
            const extent = vertical ? r.height : r.width;
            return { id, lead: (vertical ? r.top : r.left) - start, extent };
          })
          .filter((v): v is { id: DockItem; lead: number; extent: number } => v !== null)
          .sort((a, b) => a.lead - b.lead);
        if (items.length < 2) continue;
        // Not enough room on this edge for everything. 1) squeeze: fewer friends / icons, whatever the settings say,
        // down to a minimum. 2) if even that is not enough, the biggest movable element goes to its original edge
        // (with a message). None of this is saved: it all returns to normal when the window is large again.
        const total = items.reduce((sum, it) => sum + it.extent, 0) + GAP * (items.length - 1);
        if (total > length + 1) {
          const shrinkable = items
            .map((it) => {
              if (it.id === "friends") {
                const current = Math.min(layout.friendsCount, layout.caps.friends ?? 99);
                return current > MIN_FRIENDS ? { it, key: "friends" as const, current } : null;
              }
              if (it.id === "quick" || it.id === "quick2") {
                const node = el.querySelector<HTMLElement>(`[data-dock-item="${it.id}"]`);
                const current = node ? node.querySelectorAll("[data-game-id]").length : 0;
                return current > MIN_ICONS ? { it, key: it.id, current } : null;
              }
              return null;
            })
            .filter((v): v is { it: (typeof items)[number]; key: "friends" | "quick" | "quick2"; current: number } => v !== null)
            .sort((a, b) => b.it.extent - a.it.extent)[0];
          if (shrinkable) {
            // Remove as many friends / icons as the missing space needs (one is about 42 px / 34 px), never below the minimum.
            const unit = shrinkable.key === "friends" ? 42 : 34;
            const min = shrinkable.key === "friends" ? MIN_FRIENDS : MIN_ICONS;
            autoCapItem(shrinkable.key, Math.max(min, shrinkable.current - Math.max(1, Math.ceil((total - length) / unit))));
            fast();
            continue;
          }
          const movable = items.filter((it) => layout.zones[it.id] !== DEFAULT_DOCK_LAYOUT.zones[it.id]).sort((a, b) => b.extent - a.extent)[0];
          if (movable) {
            autoPlaceItem(movable.id, DEFAULT_DOCK_LAYOUT.zones[movable.id], DEFAULT_DOCK_LAYOUT.pos[movable.id]);
            notifyDock(tr("Pas assez de place : un dock est passé sur son bord d'origine. Il reviendra quand la fenêtre sera plus grande."));
            fast();
            continue;
          }
          notifyDock(tr("Pas assez de place pour tout afficher : agrandis la fenêtre ou masque un élément (clic droit)."));
        }
        let cursor = -Infinity;
        const placed = items.map((it) => {
          const lead = Math.max(it.lead, cursor);
          cursor = lead + it.extent + GAP;
          return { ...it, lead };
        });
        // If the last one runs out of room, pull everything back towards the start.
        let overflow = placed[placed.length - 1].lead + placed[placed.length - 1].extent - length;
        for (let n = placed.length - 1; n >= 0 && overflow > 0; n--) {
          const prevEnd = n > 0 ? placed[n - 1].lead + placed[n - 1].extent + GAP : 0;
          const shift = Math.min(overflow, placed[n].lead - prevEnd);
          placed[n].lead -= Math.max(0, shift);
          overflow = placed[placed.length - 1].lead + placed[placed.length - 1].extent - length;
        }
        placed.forEach((it, n) => {
          if (Math.abs(it.lead - items[n].lead) < 1) return;
          const free = Math.max(1, length - it.extent);
          autoPlaceItem(it.id, zone, Math.max(0, Math.min(1, it.lead / free)));
        });
      }
    };
    // Throttled, not debounced: while the window is being dragged larger or smaller the check runs every ~50 ms,
    // so the elements squeeze / move in real time instead of only when the mouse is released.
    // A dock that grows / shrinks pushes its neighbours within the same frame (no waiting): the check runs right
    // before the next paint. Window resizes keep the light throttle.
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        resolve();
      });
    };
    // Re-check quickly while squeezing (one step at a time) so the window feels responsive.
    const fast = () => schedule();
    // A bigger window: forget the temporary adjustments (elements go back to where they were) and check again.
    const onResize = () => {
      if (window.innerWidth > lastSize.current.w || window.innerHeight > lastSize.current.h) clearAutoLayout();
      lastSize.current = { w: window.innerWidth, h: window.innerHeight };
      schedule();
    };
    schedule();
    const interval = window.setInterval(resolve, 1500); // sizes also change on their own (longer friends list…)
    window.addEventListener("resize", onResize);
    const ro = new ResizeObserver(schedule);
    Object.values(slots).forEach((el) => el && ro.observe(el));
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(interval);
      window.removeEventListener("resize", onResize);
      ro.disconnect();
    };
  }, [layout]);

  const slot = (zone: Zone) => (el: HTMLDivElement | null) => {
    registerSlot(zone, el);
    if (zone === "left") leftRef.current = el;
    if (zone === "right") rightRef.current = el;
  };

  return (
    <>
      <div
        ref={slot("top")}
        className="pointer-events-none fixed top-4 z-40 h-11 transition-[left] duration-200 ease-out"
        style={{ left: "var(--gl-top-left, 166px)", right: "calc(var(--gl-header-w, 330px) + 28px)" }}
      />
      <div ref={slot("left")} className="pointer-events-none fixed bottom-[84px] left-5 top-[72px] z-30 grid" />
      <div ref={slot("right")} className="pointer-events-none fixed bottom-[84px] right-5 top-[72px] z-30 grid" />
      <div ref={slot("bottom")} className="pointer-events-none fixed bottom-5 left-[90px] right-[90px] z-30 h-12" />
      <DockNotice />
    </>
  );
}

/** Short-lived message (no room, etc.). The same text is not repeated more than once every few seconds. */
function DockNotice() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let timer = 0;
    let last = { text: "", at: 0 };
    const on = (e: Event) => {
      const text = String((e as CustomEvent).detail ?? "");
      const now = Date.now();
      if (!text || (text === last.text && now - last.at < 8000)) return;
      last = { text, at: now };
      setMessage(text);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage(null), 5000);
    };
    window.addEventListener("game-launcher:dock-notice", on);
    return () => {
      window.removeEventListener("game-launcher:dock-notice", on);
      window.clearTimeout(timer);
    };
  }, []);
  if (!message) return null;
  return (
    <div role="status" className="pointer-events-none fixed bottom-24 left-1/2 z-[120] max-w-[min(90vw,520px)] -translate-x-1/2 gl-nav-dock rounded-xl border border-white/10 px-4 py-2.5 text-center text-xs text-white shadow-2xl">
      {message}
    </div>
  );
}

/** CSS placing an element at `pos` (0 → 1) along its zone, inside the zone's box. */
function placementStyle(zone: Zone, pos: number, animate: boolean): React.CSSProperties {
  const pct = `${(pos * 100).toFixed(3)}%`;
  if (zone === "left" || zone === "right") {
    return {
      gridArea: "1 / 1",
      position: "relative",
      top: pct,
      translate: `0 -${pct}`,
      justifySelf: zone === "left" ? "start" : "end",
      alignSelf: "start",
      maxHeight: "100%",
      transition: animate ? "top .12s cubic-bezier(.22,1,.36,1), translate .12s cubic-bezier(.22,1,.36,1)" : "none",
    };
  }
  return {
    position: "absolute",
    top: 0,
    left: pct,
    translate: `-${pct} 0`,
    maxWidth: "100%",
    transition: animate ? "left .12s cubic-bezier(.22,1,.36,1), translate .12s cubic-bezier(.22,1,.36,1)" : "none",
  };
}

/** Renders an element into the zone it is currently assigned to. `fade` ties it to the home-page scroll. */
export function DockItemSlot({
  item,
  fade = false,
  children,
}: {
  item: DockItem;
  fade?: boolean;
  children: (zone: Zone, pos: number) => ReactNode;
}) {
  const layout = useDockLayout();
  const all = useSlots();
  const zone = layout.zones[item];
  const pos = layout.pos[item];
  const target = all[zone];
  const collapsed = useCollapsed() === item;
  const sliding = useSliding() === item;
  if (!target) return null;
  const fadeStyle: React.CSSProperties = {};
  if (fade) {
    fadeStyle.opacity = "calc(1 - var(--hero-scroll, 0))";
    fadeStyle.scale = "calc(1 - var(--hero-scroll, 0) * 0.06)";
    fadeStyle.visibility = "var(--hero-dock-vis, visible)" as never;
    (fadeStyle as Record<string, string>)["--hero-scroll"] = heroFade.progress.toFixed(3);
    (fadeStyle as Record<string, string>)["--hero-dock-vis"] = heroFade.progress >= 1 ? "hidden" : "visible";
  }
  // Outer: positioned along the zone. Inner: folds into a dot while dragged and unfolds when it lands.
  return createPortal(
    <div data-dock-item={item} style={placementStyle(zone, pos, !sliding)} className="pointer-events-auto min-h-0 min-w-0">
      <div style={fadeStyle} className="min-h-0 min-w-0">
        <motion.div
          initial={{ scale: 0.15, opacity: 0 }}
          animate={collapsed ? { scale: 0.15, opacity: 0 } : { scale: 1, opacity: 1 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="min-h-0 min-w-0"
        >
          {children(zone, pos)}
        </motion.div>
      </div>
    </div>,
    target
  );
}
