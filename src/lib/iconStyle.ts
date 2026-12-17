import { useLocalPref } from "./localPref";

/** Per game, how the picture sits inside the round icon: zoom (1 = the picture fills the circle) and a background colour. */
export const ICON_STYLE_KEY = "game-launcher.icon-style";
export const ICON_ZOOM_MIN = 0.6;
export const ICON_ZOOM_MAX = 3;
/** Zoom of an icon nobody touched: it fills the circle. */
export const ICON_ZOOM_DEFAULT = 1;
/** dx / dy: how far the picture is moved inside the circle, in % of the circle size (0 = centred). */
export type IconStyle = { zoom?: number; bg?: string; dx?: number; dy?: number };
const NONE: Record<string, IconStyle> = {};

/** Classes of the picture inside a round icon (the zoom is applied with `iconImgStyle`). */
export const ICON_IMG_CLASS = "h-full w-full object-cover";
export const iconImgStyle = (zoom: number, dx = 0, dy = 0) => ({ transform: `translate(${dx}%, ${dy}%) scale(${zoom})` });

export function useIconStyle() {
  const [map, setMap] = useLocalPref<Record<string, IconStyle>>(ICON_STYLE_KEY, NONE);
  const patch = (gameId: string, change: IconStyle) => setMap({ ...map, [gameId]: { ...map[gameId], ...change } });
  return {
    zoom: (gameId: string) => map[gameId]?.zoom ?? ICON_ZOOM_DEFAULT,
    /** Background colour of the round icon; empty = transparent. */
    bg: (gameId: string) => map[gameId]?.bg ?? "",
    dx: (gameId: string) => map[gameId]?.dx ?? 0,
    dy: (gameId: string) => map[gameId]?.dy ?? 0,
    setOffset: (gameId: string, dx: number, dy: number) => patch(gameId, { dx: Math.max(-100, Math.min(100, dx)), dy: Math.max(-100, Math.min(100, dy)) }),
    setZoom: (gameId: string, zoom: number) => patch(gameId, { zoom: Math.max(ICON_ZOOM_MIN, Math.min(ICON_ZOOM_MAX, zoom)) }),
    setBg: (gameId: string, bg: string) => patch(gameId, { bg }),
    /** Puts the picture back in the middle (zoom and background are kept). */
    recenter: (gameId: string) => patch(gameId, { dx: 0, dy: 0 }),
    clear: (gameId: string) => {
      if (!(gameId in map)) return;
      const { [gameId]: _removed, ...rest } = map;
      setMap(rest);
    },
  };
}
