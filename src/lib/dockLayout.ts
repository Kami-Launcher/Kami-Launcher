import { useSyncExternalStore } from "react";

/** Where a movable element can sit: along the top line, the left or right edge, or the bottom (quick dock only). */
export type Zone = "top" | "left" | "right" | "bottom";
export type DockItem = "menu" | "quick" | "quick2" | "friends" | "search";

export const ALL_ITEMS: DockItem[] = ["menu", "quick", "quick2", "friends", "search"];
export const ZONE_LABELS: Record<Zone, string> = {
  top: "Haut",
  left: "Gauche",
  right: "Droite",
  bottom: "Bas",
};
export const ITEM_LABELS: Record<DockItem, string> = {
  menu: "Menu de navigation",
  quick: "Dock rapide de l'accueil",
  quick2: "Dock rapide des autres pages",
  friends: "Liste d'amis",
  search: "Recherche",
};

export const ALLOWED_ZONES: Record<DockItem, Zone[]> = {
  menu: ["top", "left", "right"],
  quick: ["bottom"],
  quick2: ["top", "left", "right", "bottom"],
  friends: ["top", "left", "right"],
  search: ["top"],
};

export const isVertical = (zone: Zone) => zone === "left" || zone === "right";
export const isTop = (zone: Zone) => zone === "top";

/**
 * zones: the edge each element sits on.
 * pos: where it sits along that edge, from 0 (start) to 1 (end); 0.5 is centred. It is free (any value), the
 * drop only snaps to the middle / the ends when it lands close to them (magnets).
 */
export type DockLayout = { zones: Record<DockItem, Zone>; pos: Record<DockItem, number>; friendsCount: number };

const KEY = "game-launcher.dock-layout.v3";
const OLD_KEY = "game-launcher.dock-layout.v2";
const EVENT = "game-launcher:dock-layout";
export const DEFAULT_DOCK_LAYOUT: DockLayout = {
  zones: { menu: "left", quick: "bottom", quick2: "top", friends: "right", search: "top" },
  pos: { menu: 0.5, quick: 0.5, quick2: 0, friends: 0.5, search: 1 },
  friendsCount: 7,
};

let raw = "";
let cached: DockLayout = DEFAULT_DOCK_LAYOUT;

function snapshot(): DockLayout {
  let value = "";
  let legacy = false;
  try {
    value = window.localStorage.getItem(KEY) ?? "";
    if (!value) {
      value = window.localStorage.getItem(OLD_KEY) ?? "";
      legacy = value !== "";
    }
  } catch { /* ignore */ }
  const signature = (legacy ? "old:" : "") + value;
  if (signature !== raw) {
    raw = signature;
    let parsed: { zones?: Record<string, string>; pos?: Record<string, number>; friendsCount?: number } = {};
    try { parsed = value ? JSON.parse(value) : {}; } catch { /* ignore */ }
    const zones = { ...DEFAULT_DOCK_LAYOUT.zones };
    const pos = { ...DEFAULT_DOCK_LAYOUT.pos };
    for (const item of ALL_ITEMS) {
      let z = parsed.zones?.[item];
      let p = parsed.pos?.[item];
      if (legacy && typeof z === "string" && z.startsWith("top-")) {
        p = z === "top-left" ? 0 : z === "top-center" ? 0.5 : 1;
        z = "top";
      }
      if (z && (ALLOWED_ZONES[item] as string[]).includes(z)) zones[item] = z as Zone;
      if (typeof p === "number" && Number.isFinite(p)) pos[item] = Math.max(0, Math.min(1, p));
      else if (z && z !== DEFAULT_DOCK_LAYOUT.zones[item] && !(typeof p === "number")) pos[item] = 0.5;
    }
    // The dock of the other pages used to start at the bottom centre: an untouched saved value moves to the new start (top left).
    if (parsed.zones?.quick2 === "bottom" && (parsed.pos?.quick2 === undefined || parsed.pos.quick2 === 0.5)) {
      zones.quick2 = DEFAULT_DOCK_LAYOUT.zones.quick2;
      pos.quick2 = DEFAULT_DOCK_LAYOUT.pos.quick2;
    }
    // The home page dock never moves: always at its original place.
    zones.quick = "bottom";
    pos.quick = 0.5;
    cached = {
      zones,
      pos,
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

/** Small message shown at the bottom of the window (no room for a dock, etc.). */
export function notifyDock(message: string) {
  window.dispatchEvent(new CustomEvent("game-launcher:dock-notice", { detail: message }));
}

/**
 * Temporary adjustments made when the window is too small: elements are squeezed (fewer friends / icons) or pushed to
 * another edge. They live in memory only: the saved layout is never touched, and everything goes back to where the
 * person put it as soon as the window is large enough again.
 */
export type CapKey = "friends" | "quick" | "quick2";
export type EffectiveLayout = DockLayout & { caps: Partial<Record<CapKey, number>> };
const auto: { zones: Partial<Record<DockItem, Zone>>; pos: Partial<Record<DockItem, number>>; caps: Partial<Record<CapKey, number>> } = { zones: {}, pos: {}, caps: {} };
let autoVersion = 0;
let effective: { base: DockLayout; version: number; value: EffectiveLayout } | null = null;
const bumpAuto = () => {
  autoVersion++;
  window.dispatchEvent(new Event(EVENT));
};

function effectiveSnapshot(): EffectiveLayout {
  const base = snapshot();
  if (!effective || effective.base !== base || effective.version !== autoVersion) {
    effective = {
      base,
      version: autoVersion,
      value: {
        ...base,
        zones: { ...base.zones, ...(auto.zones as Record<DockItem, Zone>) },
        pos: { ...base.pos, ...(auto.pos as Record<DockItem, number>) },
        caps: { ...auto.caps },
      },
    };
  }
  return effective.value;
}

export function useDockLayout(): EffectiveLayout {
  return useSyncExternalStore(subscribe, effectiveSnapshot, effectiveSnapshot);
}

/** Subscribes to one value of the layout only: the component re-renders when that value changes, not on every move. */
export function useDockLayoutValue<T extends string | number | undefined>(select: (layout: EffectiveLayout) => T): T {
  return useSyncExternalStore(subscribe, () => select(effectiveSnapshot()), () => select(effectiveSnapshot()));
}

/** Temporary (not saved) placement used when there is no room. */
export function autoPlaceItem(item: DockItem, zone: Zone, pos: number) {
  if (!ALLOWED_ZONES[item].includes(zone)) return;
  auto.zones[item] = zone;
  auto.pos[item] = Math.max(0, Math.min(1, pos));
  bumpAuto();
}

/** Temporary cap on how many friends / icons are shown. */
export function autoCapItem(key: CapKey, count: number) {
  auto.caps[key] = count;
  bumpAuto();
}

/** Forgets every temporary adjustment: elements return to the saved layout. */
export function clearAutoLayout(): boolean {
  if (!Object.keys(auto.zones).length && !Object.keys(auto.pos).length && !Object.keys(auto.caps).length) return false;
  auto.zones = {};
  auto.pos = {};
  auto.caps = {};
  bumpAuto();
  return true;
}

/** Puts an element on an edge at a given position (0 → 1 along that edge). */
export function placeItem(item: DockItem, zone: Zone, pos: number) {
  const current = snapshot();
  if (!ALLOWED_ZONES[item].includes(zone)) return;
  delete auto.zones[item];
  delete auto.pos[item];
  save({
    ...current,
    zones: { ...current.zones, [item]: zone },
    pos: { ...current.pos, [item]: Math.max(0, Math.min(1, pos)) },
  });
}

export function setFriendsCount(count: number) {
  save({ ...snapshot(), friendsCount: Math.max(3, Math.min(10, Math.round(count))) });
}

/** Puts every element back where it started (the friends count is kept). */
export function resetDockLayout() {
  auto.zones = {};
  auto.pos = {};
  auto.caps = {};
  save({ ...DEFAULT_DOCK_LAYOUT, friendsCount: snapshot().friendsCount });
  window.dispatchEvent(new Event("game-launcher:reset-secondary-dock-position"));
}
