import { useSyncExternalStore } from "react";

/** Where a movable element can sit: a slot on the top row, the left or right edge, or the bottom (quick dock only). */
export type Zone = "top-left" | "top-center" | "top-right" | "left" | "right" | "bottom";
export type DockItem = "menu" | "quick" | "friends" | "search";

export const ALL_ITEMS: DockItem[] = ["menu", "quick", "friends", "search"];
export const ZONE_LABELS: Record<Zone, string> = {
  "top-left": "Haut · gauche",
  "top-center": "Haut · centre",
  "top-right": "Haut · droite",
  left: "Côté gauche",
  right: "Côté droit",
  bottom: "Bas",
};
export const ITEM_LABELS: Record<DockItem, string> = {
  menu: "Menu de navigation",
  quick: "Dock rapide des jeux",
  friends: "Liste d'amis",
  search: "Recherche",
};

const TOP: Zone[] = ["top-left", "top-center", "top-right"];
export const ALLOWED_ZONES: Record<DockItem, Zone[]> = {
  menu: [...TOP, "left", "right"],
  quick: [...TOP, "left", "right", "bottom"],
  friends: [...TOP, "left", "right"],
  search: [...TOP],
};

export const isVertical = (zone: Zone) => zone === "left" || zone === "right";
export const isTop = (zone: Zone) => zone.startsWith("top");

export type DockLayout = { zones: Record<DockItem, Zone>; order: DockItem[]; friendsCount: number };

const KEY = "game-launcher.dock-layout.v2";
const EVENT = "game-launcher:dock-layout";
export const DEFAULT_DOCK_LAYOUT: DockLayout = {
  zones: { menu: "left", quick: "bottom", friends: "right", search: "top-right" },
  order: ["menu", "quick", "friends", "search"],
  friendsCount: 7,
};

let raw = "";
let cached: DockLayout = DEFAULT_DOCK_LAYOUT;

function snapshot(): DockLayout {
  let value = "";
  try {
    value = window.localStorage.getItem(KEY) ?? "";
  } catch { /* ignore */ }
  if (value !== raw) {
    raw = value;
    let parsed: Partial<DockLayout> = {};
    try { parsed = value ? (JSON.parse(value) as Partial<DockLayout>) : {}; } catch { /* ignore */ }
    const zones = { ...DEFAULT_DOCK_LAYOUT.zones };
    for (const item of ALL_ITEMS) {
      const z = parsed.zones?.[item];
      if (z && ALLOWED_ZONES[item].includes(z)) zones[item] = z;
    }
    const saved = Array.isArray(parsed.order) ? parsed.order.filter((i): i is DockItem => ALL_ITEMS.includes(i as DockItem)) : [];
    const order = [...new Set([...saved, ...DEFAULT_DOCK_LAYOUT.order])];
    cached = {
      zones,
      order,
      friendsCount:
        typeof parsed.friendsCount === "number" ? Math.max(3, Math.min(10, Math.round(parsed.friendsCount))) : DEFAULT_DOCK_LAYOUT.friendsCount,
    };
  }
  return cached;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function save(next: DockLayout) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* kept for this session only */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useDockLayout(): DockLayout {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Moves an item to a zone; `before` is the item it must sit in front of (null = after the others there). */
export function placeItem(item: DockItem, zone: Zone, before: DockItem | null = null) {
  const current = snapshot();
  if (!ALLOWED_ZONES[item].includes(zone)) return;
  const zones = { ...current.zones, [item]: zone };
  const rest = current.order.filter((i) => i !== item);
  let index = before ? rest.indexOf(before) : -1;
  if (index < 0) {
    const lastInZone = rest.map((i, n) => (zones[i] === zone ? n : -1)).filter((n) => n >= 0).pop();
    index = lastInZone === undefined ? rest.length : lastInZone + 1;
  }
  rest.splice(index, 0, item);
  save({ ...current, zones, order: rest });
}

export function setFriendsCount(count: number) {
  save({ ...snapshot(), friendsCount: Math.max(3, Math.min(10, Math.round(count))) });
}

/** Puts every element back where it started (the friends count is kept). */
export function resetDockLayout() {
  save({ ...DEFAULT_DOCK_LAYOUT, friendsCount: snapshot().friendsCount });
  window.dispatchEvent(new Event("game-launcher:reset-secondary-dock-position"));
}
