import { useSyncExternalStore } from "react";
import { THEME_EVENT, themedKey } from "./themeScope";

export type VignetteMode = "none" | "light" | "normal" | "dark" | "color";
/** `spread` 100 = the whole picture (classic), lower = darkening kept near the edges, centre left clear. */
export type VignetteConfig = { mode: VignetteMode; color: string; intensity: number; spread: number };

const GLOBAL_BASE = "game-launcher.vignette-global";
const GAMES_BASE = "game-launcher.vignette-games";
/** Stored per appearance profile (see themeScope). */
const globalKey = () => themedKey(GLOBAL_BASE);
const gamesKey = () => themedKey(GAMES_BASE);
const EVENT = "game-launcher:vignette-changed";

export const DEFAULT_VIGNETTE: VignetteConfig = { mode: "normal", color: "#1e3a8a", intensity: 100, spread: 100 };

function clean(raw: unknown, fallback: VignetteConfig): VignetteConfig {
  const v = (raw ?? {}) as Partial<VignetteConfig>;
  const modes: VignetteMode[] = ["none", "light", "normal", "dark", "color"];
  return {
    mode: modes.includes(v.mode as VignetteMode) ? (v.mode as VignetteMode) : fallback.mode,
    color: typeof v.color === "string" && /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : fallback.color,
    intensity: typeof v.intensity === "number" ? Math.max(0, Math.min(100, v.intensity)) : fallback.intensity,
    spread: typeof v.spread === "number" ? Math.max(0, Math.min(100, v.spread)) : fallback.spread,
  };
}

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* kept in memory only */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Snapshot cache so useSyncExternalStore gets stable references. */
let cache = { global: "", games: "" };
let cached: { global: VignetteConfig | null; games: Record<string, VignetteConfig> } = { global: null, games: {} };

function snapshot() {
  let g = "", s = "";
  try {
    g = window.localStorage.getItem(globalKey()) ?? "";
    s = window.localStorage.getItem(gamesKey()) ?? "";
  } catch { /* ignore */ }
  if (g !== cache.global || s !== cache.games) {
    cache = { global: g, games: s };
    const rawGames = read<Record<string, unknown>>(gamesKey()) ?? {};
    const games: Record<string, VignetteConfig> = {};
    for (const [id, value] of Object.entries(rawGames)) games[id] = clean(value, DEFAULT_VIGNETTE);
    const rawGlobal = read<unknown>(globalKey());
    cached = { global: rawGlobal ? clean(rawGlobal, DEFAULT_VIGNETTE) : null, games };
  }
  return cached;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useVignetteStore() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function setGlobalVignette(config: VignetteConfig) {
  write(globalKey(), config);
}

export function setGameVignette(gameId: string, config: VignetteConfig | null) {
  const games = { ...snapshot().games };
  if (config) games[gameId] = config;
  else delete games[gameId];
  write(gamesKey(), games);
}

export function clearAllGameVignettes() {
  write(gamesKey(), {});
}

/** Effective vignette for a game: its own, else the global one, else the old backend setting. */
export function resolveVignette(
  store: ReturnType<typeof useVignetteStore>,
  gameId: string | null | undefined,
  legacy: "light" | "normal" | "dark" = "normal"
): VignetteConfig {
  if (gameId && store.games[gameId]) return store.games[gameId];
  return store.global ?? { ...DEFAULT_VIGNETTE, mode: legacy };
}

const ALPHAS: Record<Exclude<VignetteMode, "none">, { h: [number, number, number]; b: [number, number]; t: number }> = {
  light: { h: [0.7, 0.25, 0.25], b: [0.75, 0.3], t: 0.35 },
  normal: { h: [0.85, 0.35, 0.4], b: [0.9, 0.4], t: 0.45 },
  dark: { h: [0.95, 0.5, 0.55], b: [0.95, 0.55], t: 0.55 },
  color: { h: [0.85, 0.35, 0.4], b: [0.9, 0.4], t: 0.45 },
};

function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `${n >> 16},${(n >> 8) & 255},${n & 255}`;
}

/** CSS gradients (right-to-left horizontal, bottom, top) for a vignette; empty for "none". */
export function vignetteLayers(config: VignetteConfig): string[] {
  if (config.mode === "none") return [];
  const a = ALPHAS[config.mode];
  const k = config.intensity / 100;
  const c = config.mode === "color" ? rgb(config.color) : "0,0,0";
  const f = (x: number) => (x * k).toFixed(3);
  // t = 1 spreads the shade over the whole picture; lower pulls it towards the edges.
  // Left/right and top/bottom use the same strength, so the picture stays centred.
  const t = Math.max(0, Math.min(1, config.spread / 100));
  const side = 12 + 38 * t;
  const sideEdge = (a.h[0] + a.h[2]) / 2;
  const edge = (a.b[0] + a.t) / 2;
  const mid = (x: number) => (x * t * k).toFixed(3);
  // Top and bottom overlap in the middle, so each keeps a lighter share there.
  const vmid = mid(a.b[1] * 0.75);
  return [
    `linear-gradient(to right, rgba(${c},${f(sideEdge)}), rgba(${c},${mid(a.h[1])}) ${side}%, rgba(${c},${mid(a.h[1])}) ${100 - side}%, rgba(${c},${f(sideEdge)}))`,
    `linear-gradient(to top, rgba(${c},${f(edge)}), rgba(${c},${vmid}) ${6 + 44 * t}%, rgba(${c},0) ${18 + 82 * t}%)`,
    `linear-gradient(to bottom, rgba(${c},${f(edge)}), rgba(${c},${vmid}) ${6 + 44 * t}%, rgba(${c},0) ${18 + 82 * t}%)`,
  ];
}
