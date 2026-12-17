import { useLocalPref } from "./localPref";

/** Per game: does the round icon fill the circle (cropped) or show the whole picture inside it? */
export const ICON_FILL_KEY = "game-launcher.icon-fill";
const NONE: Record<string, boolean> = {};

/** Classes for the picture inside a round icon. Without fill, the whole picture fits in the inscribed square. */
export const iconImgClass = (fill: boolean) => (fill ? "h-full w-full object-cover" : "h-full w-full object-contain p-[14.6%]");

export function useIconFill() {
  const [map, setMap] = useLocalPref<Record<string, boolean>>(ICON_FILL_KEY, NONE);
  return {
    /** Fills the circle unless the game was set to show its whole icon. */
    isFill: (gameId: string) => map[gameId] !== false,
    setFill: (gameId: string, fill: boolean) => setMap({ ...map, [gameId]: fill }),
    clear: (gameId: string) => {
      if (!(gameId in map)) return;
      const { [gameId]: _removed, ...rest } = map;
      setMap(rest);
    },
  };
}
