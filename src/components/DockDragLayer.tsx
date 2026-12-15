import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { ALLOWED_ZONES, placeItem, useDockLayout, type DockItem, type Zone } from "../lib/dockLayout";
import { getZoneElement, setCollapsedItem } from "./DockZones";

const EDGE = 110; // px from an edge in which a drop snaps

const zoneAt = (item: DockItem, x: number, y: number): Zone | null => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const cands: [Zone, number][] = [];
  if (y < EDGE) cands.push([x < w / 3 ? "top-left" : x < (2 * w) / 3 ? "top-center" : "top-right", y]);
  if (x < EDGE) cands.push(["left", x]);
  if (w - x < EDGE) cands.push(["right", w - x]);
  if (h - y < EDGE) cands.push(["bottom", h - y]);
  const ok = cands.filter(([z]) => ALLOWED_ZONES[item].includes(z)).sort((a, b) => a[1] - b[1]);
  return ok.length ? ok[0][0] : null;
};

/** The item that must come right after the dropped one: the first one in that zone lying beyond the pointer. */
const insertionPoint = (item: DockItem, zone: Zone, x: number): DockItem | null => {
  const container = getZoneElement(zone);
  if (!container) return null;
  let best: { id: DockItem; cx: number } | null = null;
  container.querySelectorAll<HTMLElement>("[data-dock-item]").forEach((el) => {
    const id = el.dataset.dockItem as DockItem;
    if (id === item) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    if (cx > x && (!best || cx < best.cx)) best = { id, cx };
  });
  return best ? (best as { id: DockItem }).id : null;
};

const ZONE_BOX: Record<Zone, string> = {
  "top-left": "left-0 top-0 h-[110px] w-1/3",
  "top-center": "left-1/3 top-0 h-[110px] w-1/3",
  "top-right": "left-2/3 top-0 h-[110px] w-1/3",
  left: "left-0 top-[110px] bottom-[110px] w-[110px]",
  right: "right-0 top-[110px] bottom-[110px] w-[110px]",
  bottom: "bottom-0 left-0 right-0 h-[110px]",
};

/**
 * Drag helper for a movable element. While dragging, the element is hidden and a small circle follows the
 * pointer; the zones it may go to light up. Dropping on one places it there (next to its neighbours, in
 * the order of the drop position); dropping anywhere else sends the circle back to where it came from.
 */
export function useDockDrag(item: DockItem) {
  const layout = useDockLayout();
  const [drag, setDrag] = useState<{ x: number; y: number; zone: Zone | null } | null>(null);
  const [ret, setRet] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  const originRef = useRef({ x: 40, y: 40 });

  const start = useCallback((event: React.PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const el = document.querySelector<HTMLElement>(`[data-dock-item="${item}"]`);
    if (el) {
      const r = el.getBoundingClientRect();
      originRef.current = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    setRet(null);
    setDrag({ x: event.clientX, y: event.clientY, zone: zoneAt(item, event.clientX, event.clientY) });
  }, [item]);

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const goBack = (x: number, y: number) => {
      setDrag(null);
      setRet({ from: { x, y }, to: originRef.current });
    };
    const move = (e: PointerEvent) => setDrag({ x: e.clientX, y: e.clientY, zone: zoneAt(item, e.clientX, e.clientY) });
    const up = (e: PointerEvent) => {
      const zone = zoneAt(item, e.clientX, e.clientY);
      if (!zone) return goBack(e.clientX, e.clientY);
      const before = insertionPoint(item, zone, e.clientX);
      setDrag(null);
      placeItem(item, zone, before);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setDrag((d) => {
        if (d) setRet({ from: { x: d.x, y: d.y }, to: originRef.current });
        return null;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key, true);
    };
  }, [dragging, item]);

  const layer =
    drag || ret
      ? createPortal(
          <div className="pointer-events-none fixed inset-0 z-[95]" data-dock-drag-layer>
            {drag &&
              ALLOWED_ZONES[item].map((zone) => {
                const active = drag.zone === zone;
                return (
                  <div
                    key={zone}
                    className={`absolute ${ZONE_BOX[zone]} transition-colors duration-150 ${active ? "bg-white/20 border-2" : zone === layout.zones[item] ? "bg-white/5 border border-dashed" : "bg-white/[0.07] border border-dashed"} border-white/40`}
                  />
                );
              })}
            {drag && <div className="absolute h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 bg-black shadow-2xl" style={{ left: drag.x, top: drag.y }} />}
            {ret && (
              <motion.div
                className="absolute h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 bg-black shadow-2xl"
                initial={{ left: ret.from.x, top: ret.from.y, opacity: 1 }}
                animate={{ left: ret.to.x, top: ret.to.y, opacity: 0.2 }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                onAnimationComplete={() => setRet(null)}
              />
            )}
          </div>,
          document.body
        )
      : null;

  const hidden = dragging || ret !== null;
  useEffect(() => {
    setCollapsedItem(hidden ? item : null);
    return () => setCollapsedItem(null);
  }, [hidden, item]);

  return { start, dragging, hidden, layer };
}
