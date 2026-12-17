import { useLocalPref } from "./localPref";

/** Per game, how the picture sits inside the round icon: zoom (1 = whole picture in the circle) and a background colour. */
export const ICON_STYLE_KEY = "game-launcher.icon-style";
export const ICON_ZOOM_MIN = 1;
export const ICON_ZOOM_MAX = 3;
/** Zoom of an icon nobody touched: about what fills the circle. */
export const ICON_ZOOM_DEFAULT = 1.4;
export type IconStyle = { zoom?: number; bg?: string };
const NONE: Record<string, IconStyle> = {};

/** Classes of the picture inside a round icon (the zoom is applied with `iconImgStyle`). */
export const ICON_IMG_CLASS = "h-full w-full object-contain p-[14.6%]";
export const iconImgStyle = (zoom: number) => ({ transform: `scale(${zoom})` });

export function useIconStyle() {
  const [map, setMap] = useLocalPref<Record<string, IconStyle>>(ICON_STYLE_KEY, NONE);
  const patch = (gameId: string, change: IconStyle) => setMap({ ...map, [gameId]: { ...map[gameId], ...change } });
  return {
    zoom: (gameId: string) => map[gameId]?.zoom ?? ICON_ZOOM_DEFAULT,
    /** Background colour of the round icon; empty = transparent. */
    bg: (gameId: string) => map[gameId]?.bg ?? "",
    setZoom: (gameId: string, zoom: number) => patch(gameId, { zoom: Math.max(ICON_ZOOM_MIN, Math.min(ICON_ZOOM_MAX, zoom)) }),
    setBg: (gameId: string, bg: string) => patch(gameId, { bg }),
    clear: (gameId: string) => {
      if (!(gameId in map)) return;
      const { [gameId]: _removed, ...rest } = map;
      setMap(rest);
    },
  };
}
