import { useLocalPref } from "./localPref";

/** Per game, how the picture sits inside the round icon: zoom (1 = the picture fills the circle) and a background colour. */
export const ICON_STYLE_KEY = "game-launcher.icon-style";
export const ICON_ZOOM_MIN = 0.6;
export const ICON_ZOOM_MAX = 3;
/** Zoom of an icon nobody touched: it fills the circle. */
export const ICON_ZOOM_DEFAULT = 1;
/** x / y: the point of the picture kept in view (0-100 %, 50 = centred), for pictures that are not square. */
export type IconStyle = { zoom?: number; bg?: string; x?: number; y?: number };
const NONE: Record<string, IconStyle> = {};

/** Classes of the picture inside a round icon (the zoom is applied with `iconImgStyle`). */
export const ICON_IMG_CLASS = "h-full w-full object-cover";
export const iconImgStyle = (zoom: number, x = 50, y = 50) => ({ objectPosition: `${x}% ${y}%`, transformOrigin: `${x}% ${y}%`, transform: `scale(${zoom})` });

export function useIconStyle() {
  const [map, setMap] = useLocalPref<Record<string, IconStyle>>(ICON_STYLE_KEY, NONE);
  const patch = (gameId: string, change: IconStyle) => setMap({ ...map, [gameId]: { ...map[gameId], ...change } });
  return {
    zoom: (gameId: string) => map[gameId]?.zoom ?? ICON_ZOOM_DEFAULT,
    /** Background colour of the round icon; empty = transparent. */
    bg: (gameId: string) => map[gameId]?.bg ?? "",
    x: (gameId: string) => map[gameId]?.x ?? 50,
    y: (gameId: string) => map[gameId]?.y ?? 50,
    setPos: (gameId: string, x: number, y: number) => patch(gameId, { x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) }),
    setZoom: (gameId: string, zoom: number) => patch(gameId, { zoom: Math.max(ICON_ZOOM_MIN, Math.min(ICON_ZOOM_MAX, zoom)) }),
    setBg: (gameId: string, bg: string) => patch(gameId, { bg }),
    /** Back to the default framing (the background colour is kept). */
    resetFrame: (gameId: string) => patch(gameId, { zoom: ICON_ZOOM_DEFAULT, x: 50, y: 50 }),
    clear: (gameId: string) => {
      if (!(gameId in map)) return;
      const { [gameId]: _removed, ...rest } = map;
      setMap(rest);
    },
  };
}
