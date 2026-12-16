import type { CSSProperties } from "react";

/** How a wallpaper is framed: the point of the picture kept in view (0-100 % each way) and a zoom. One entry per picture. */
export interface HeroCrop {
  x: number;
  y: number;
  zoom: number;
}

export const HERO_CROPS_KEY = "game-launcher.hero-crops";
export const NO_CROPS: Record<string, HeroCrop> = {};
export const DEFAULT_CROP: HeroCrop = { x: 50, y: 50, zoom: 1 };

export const isDefaultCrop = (crop: HeroCrop) => crop.x === 50 && crop.y === 50 && crop.zoom === 1;

/** The same framing is drawn in the editor and behind the whole launcher. */
export function cropStyle(crop: HeroCrop): CSSProperties {
  return { objectPosition: `${crop.x}% ${crop.y}%`, transformOrigin: `${crop.x}% ${crop.y}%` };
}
