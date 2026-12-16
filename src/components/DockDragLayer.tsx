import { tr } from "../lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { notifyDock, ALL_ITEMS, ALLOWED_ZONES, ZONE_LABELS, isVertical, placeItem, useDockLayout, type DockItem, type EffectiveLayout, type Zone } from "../lib/dockLayout";
import { getZoneElement, setCollapsedItem, setSlidingItem } from "./DockZones";

const EDGE = 110; // px from an edge in which a drop is accepted
const MAGNET = 26; // px: closer than this to the middle / an end, the element snaps there
const GAP = 12; // minimal space kept between two elements of the same zone

const zoneAt = (item: DockItem, x: number, y: number): Zone | null => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const cands: [Zone, number][] = [];
  if (y < EDGE) cands.push(["top", y]);
  if (x < EDGE) cands.push(["left", x]);
  if (w - x < EDGE) cands.push(["right", w - x]);
  if (h - y < EDGE) cands.push(["bottom", h - y]);
  const ok = cands.filter(([z]) => ALLOWED_ZONES[item].includes(z)).sort((a, b) => a[1] - b[1]);
  return ok.length ? ok[0][0] : null;
};

type Placement = { pos: number; left: number; top: number; width: number; height: number; moves: { id: DockItem; pos: number }[] };

const BAND = 130; // px: while the pointer stays this close to its current edge the element just slides

const inBand = (zone: Zone, x: number, y: number) =>
  zone === "top" ? y < BAND : zone === "left" ? x < BAND : zone === "right" ? window.innerWidth - x < BAND : window.innerHeight - y < BAND;

/**
 * Where an element of the given size lands in `zone` for a pointer at (x, y).
 * - grab: distance between the element's leading edge and the point where it was grabbed (sliding); null = centred on the pointer.
 * - magnet: snap to the middle / the ends when close to them.
 * The other elements of that edge make way, like icons on a phone home screen: moving over a neighbour swaps the two
 * (the neighbour glides aside), and dropping where there is no visible gap pushes the others if everything can still fit.
 * Returns null when, even pushing everything, there is not enough room.
 */
function computePlacement(
  item: DockItem,
  zone: Zone,
  size: { w: number; h: number },
  x: number,
  y: number,
  layout: EffectiveLayout,
  opts: { grab: number | null; magnet: boolean }
): Placement | null {
  const zoneEl = getZoneElement(zone);
  const box = zoneEl?.getBoundingClientRect();
  if (!zoneEl || !box) return null;
  const vertical = isVertical(zone);
  const start = vertical ? box.top : box.left;
  const length = vertical ? box.height : box.width;
  const extent = vertical ? size.h : size.w;
  const free = Math.max(1, length - extent);
  const pointer = vertical ? y : x;
  let lead = (opts.grab !== null ? pointer - opts.grab : pointer - extent / 2) - start;
  lead = Math.max(0, Math.min(free, lead));

  // The other elements of this edge, from where they logically are (not mid-animation), in order.
  const list: { id: DockItem; a: number; ext: number }[] = [];
  for (const id of ALL_ITEMS) {
    if (id === item || layout.zones[id] !== zone) continue;
    const node = zoneEl.querySelector<HTMLElement>(`[data-dock-item="${id}"]`);
    if (!node) continue;
    const r = node.getBoundingClientRect();
    const ext = vertical ? r.height : r.width;
    list.push({ id, a: layout.pos[id] * Math.max(0, length - ext), ext });
  }
  list.sort((p, q) => p.a - q.a);

  const magnet = (l: number) => {
    if (!opts.magnet) return l;
    if (l < MAGNET) return 0;
    if (free - l < MAGNET) return free;
    if (Math.abs(l - free / 2) < MAGNET) return free / 2;
    return l;
  };
  lead = magnet(lead);

  // Order (swap): a neighbour changes side as soon as the moving element covers a good part of it (40 % of the
  // smaller of the two), like icons on a phone. From where the element was, so it does not flicker back and forth.
  const centre = lead + extent / 2;
  const previousCentre = layout.zones[item] === zone ? layout.pos[item] * free + extent / 2 : null;
  const before: typeof list = [];
  const after: typeof list = [];
  for (const o of list) {
    const oc = o.a + o.ext / 2;
    const wasBefore = previousCentre === null ? centre > oc : previousCentre > oc;
    const overlap = Math.min(lead + extent, o.a + o.ext) - Math.max(lead, o.a);
    const flips = previousCentre !== null && overlap >= 0.4 * Math.min(extent, o.ext);
    const isBefore = previousCentre === null ? wasBefore : flips ? !wasBefore : wasBefore;
    (isBefore ? before : after).push(o);
  }
  const lo = before.reduce((sum, o) => sum + o.ext + GAP, 0);
  const hi = length - extent - after.reduce((sum, o) => sum + o.ext + GAP, 0);
  if (hi < lo - 0.5) return null; // not enough room even if everyone moves
  lead = Math.max(lo, Math.min(hi, lead));

  const moves: { id: DockItem; pos: number }[] = [];
  const posOf = (o: { ext: number }, at: number) => (length - o.ext > 0 ? Math.max(0, Math.min(1, at / (length - o.ext))) : 0);
  let cursor = lead - GAP;
  for (let n = before.length - 1; n >= 0; n--) {
    const o = before[n];
    const at = Math.min(o.a, cursor - o.ext);
    cursor = at - GAP;
    if (Math.abs(at - o.a) > 0.5) moves.push({ id: o.id, pos: posOf(o, at) });
  }
  cursor = lead + extent + GAP;
  for (const o of after) {
    const at = Math.max(o.a, cursor);
    cursor = at + o.ext + GAP;
    if (Math.abs(at - o.a) > 0.5) moves.push({ id: o.id, pos: posOf(o, at) });
  }

  const pos = lead / free;
  const outer = zone === "left" ? 20 : zone === "right" ? window.innerWidth - 20 - size.w : 0;
  return vertical
    ? { pos, left: outer, top: start + lead, width: size.w, height: size.h, moves }
    : { pos, left: start + lead, top: box.top, width: size.w, height: size.h, moves };
}

/**
 * Drag helper for a movable element, in two phases:
 * - "slide": while the pointer stays near the edge the element sits on, it simply follows the handle along that
 *   edge (it never passes over its neighbours). Nothing else is shown; it snaps to the middle / the ends on release.
 * - "fold": as soon as the pointer leaves that edge, the element folds into a small circle, the allowed edges light
 *   up with a dashed outline of where it will land, and releasing on one moves it there. Releasing anywhere else
 *   sends the circle back.
 */
export function useDockDrag(item: DockItem) {
  const layout = useDockLayout();
  const zoneNow = useRef<Zone>(layout.zones[item]);
  zoneNow.current = layout.zones[item];
  const commitRef = useRef<(zone: Zone, place: Placement) => void>(() => {});
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  /** Puts the element where the drag says and makes its neighbours move aside. */
  const commit = (zone: Zone, place: Placement) => {
    placeItem(item, zone, place.pos);
    for (const m of place.moves) placeItem(m.id, zone, m.pos);
  };
  commitRef.current = commit;
  type DragState = { x: number; y: number; mode: "slide" | "fold"; zone: Zone | null; place: Placement | null };
  const [drag, setDrag] = useState<DragState | null>(null);
  const [ret, setRet] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  const originRef = useRef({ x: 40, y: 40 });
  const sizeRef = useRef({ w: 48, h: 48 });
  const horizontalRef = useRef(true);
  const grabRef = useRef(0);

  const sizeFor = (zone: Zone) => {
    // The element turns when it changes orientation: swap its dimensions.
    const swap = isVertical(zone) === horizontalRef.current;
    return swap ? { w: sizeRef.current.h, h: sizeRef.current.w } : sizeRef.current;
  };

  const evaluate = useCallback(
    (x: number, y: number, final = false): DragState => {
      const current = zoneNow.current;
      if (inBand(current, x, y)) {
        const place = computePlacement(item, current, sizeRef.current, x, y, layoutRef.current, { grab: grabRef.current, magnet: final });
        return { x, y, mode: "slide", zone: current, place };
      }
      const zone = zoneAt(item, x, y);
      const place = zone ? computePlacement(item, zone, sizeFor(zone), x, y, layoutRef.current, { grab: null, magnet: true }) : null;
      return { x, y, mode: "fold", zone, place };
    },
    [item]
  );

  const start = useCallback(
    (event: React.PointerEvent) => {
      // Ctrl+click is the right click on a Mac: leave it to the context menu instead of starting a drag.
      if (event.button !== 0 || event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const el = document.querySelector<HTMLElement>(`[data-dock-item="${item}"]`);
      if (el) {
        const r = el.getBoundingClientRect();
        originRef.current = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        sizeRef.current = { w: r.width, h: r.height };
        horizontalRef.current = r.width >= r.height;
        grabRef.current = isVertical(zoneNow.current) ? event.clientY - r.top : event.clientX - r.left;
      }
      setRet(null);
      setDrag(evaluate(event.clientX, event.clientY));
    },
    [item, evaluate]
  );

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const goBack = (x: number, y: number) => {
      setDrag(null);
      setRet({ from: { x, y }, to: originRef.current });
    };
    const move = (e: PointerEvent) => {
      const state = evaluate(e.clientX, e.clientY);
      setDrag(state);
      // Sliding: the element follows the handle live (no animation, so it sticks to the pointer).
      if (state.mode === "slide" && state.place && state.zone) commitRef.current(state.zone, state.place);
    };
    const up = (e: PointerEvent) => {
      const result = evaluate(e.clientX, e.clientY, true);
      if (result.mode === "slide") {
        setDrag(null);
        if (result.place && result.zone) commitRef.current(result.zone, result.place);
        return;
      }
      if (result.zone && !result.place) notifyDock(tr("Pas assez de place ici : le dock revient à sa place d'origine."));
      if (!result.zone || !result.place) return goBack(e.clientX, e.clientY);
      setDrag(null);
      commitRef.current(result.zone, result.place);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setDrag((d) => {
        if (d && d.mode === "fold") setRet({ from: { x: d.x, y: d.y }, to: originRef.current });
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
  }, [dragging, item, evaluate]);

  const bands: Record<Zone, string> = {
    top: "left-3 right-3 top-2 h-[84px]",
    left: "left-2 top-[96px] bottom-[96px] w-[84px]",
    right: "right-2 top-[96px] bottom-[96px] w-[84px]",
    bottom: "left-3 right-3 bottom-2 h-[84px]",
  };

  const folded = drag?.mode === "fold";
  const layer =
    folded || ret
      ? createPortal(
          <div className="pointer-events-none fixed inset-0 z-[95]" data-dock-drag-layer>
            {folded && drag &&
              ALLOWED_ZONES[item].map((zone) => {
                const active = drag.zone === zone;
                return (
                  <div
                    key={zone}
                    className={`absolute ${bands[zone]} flex items-center justify-center rounded-[28px] border-[1.5px] border-dashed backdrop-blur-md transition-all duration-200 ${
                      active
                        ? "border-white/70 bg-white/[0.16] shadow-[0_0_40px_rgba(255,255,255,0.18)]"
                        : "border-white/25 bg-white/[0.04]"
                    }`}
                  >
                    <span className={`text-[10px] font-semibold uppercase tracking-[0.2em] transition-opacity ${active ? "text-white/80" : "text-white/30"}`}>
                      {ZONE_LABELS[zone]}
                    </span>
                  </div>
                );
              })}
            {folded && drag?.place && (
              <div
                className="absolute rounded-full border-[1.5px] border-dashed border-white/80 bg-white/10 transition-[left,top] duration-100"
                style={{ left: drag.place.left, top: drag.place.top, width: drag.place.width, height: drag.place.height }}
              />
            )}
            {folded && drag && <div className="absolute h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 bg-black shadow-2xl" style={{ left: drag.x, top: drag.y }} />}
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

  // Folded into a dot only while outside the edge (or while the circle flies back); sliding keeps it fully visible.
  const hidden = folded || ret !== null;
  const sliding = drag?.mode === "slide";
  useEffect(() => {
    setCollapsedItem(hidden ? item : null);
    setSlidingItem(sliding ? item : null);
    return () => {
      setCollapsedItem(null);
      setSlidingItem(null);
    };
  }, [hidden, sliding, item]);

  return { start, dragging, hidden, layer };
}
