import { useCallback, useSyncExternalStore } from "react";
import { THEMED_KEYS, THEME_EVENT, themedKey } from "./themeScope";

/** Tiny persisted preferences (localStorage) that several components can read and change reactively. */
const EVENT = "game-launcher:local-pref";
const cache = new Map<string, { raw: string | null; value: unknown }>();

function read<T>(key: string, fallback: T): T {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(THEMED_KEYS.includes(key) ? themedKey(key) : key);
  } catch { /* storage unavailable */ }
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  let value: unknown = hit ? hit.value : fallback;
  if (raw === null) value = hit && hit.raw === null ? hit.value : fallback;
  else {
    try { value = JSON.parse(raw); } catch { value = fallback; }
  }
  cache.set(key, { raw, value });
  return value as T;
}

export function readPref<T>(key: string, fallback: T): T {
  return read(key, fallback);
}

export function writePref<T>(key: string, value: T) {
  try {
    window.localStorage.setItem(THEMED_KEYS.includes(key) ? themedKey(key) : key, JSON.stringify(value));
  } catch { /* kept for this session only */ }
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};

export function useLocalPref<T>(key: string, fallback: T): [T, (value: T) => void] {
  const value = useSyncExternalStore(subscribe, () => read(key, fallback), () => fallback);
  const set = useCallback((next: T) => writePref(key, next), [key]);
  return [value, set];
}
