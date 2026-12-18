import { KAMI_BODY, KAMI_EYES } from "../components/BrandLogo";

export type ShortcutShape = "rounded" | "circle" | "square" | "transparent";
export type ShortcutCat = "white" | "black";
export interface ShortcutStyle { shape: ShortcutShape; cat: ShortcutCat }

export const SHORTCUT_STYLE_KEY = "game-launcher.shortcut-style";
export const DEFAULT_SHORTCUT_STYLE: ShortcutStyle = { shape: "rounded", cat: "white" };

const DARK = "#0b0c10";
const LIGHT = "#ffffff";

export function normalizeShortcutStyle(raw: Partial<ShortcutStyle> | null | undefined): ShortcutStyle {
  const shape = raw?.shape;
  const cat = raw?.cat;
  return {
    shape: shape === "circle" || shape === "square" || shape === "transparent" ? shape : "rounded",
    cat: cat === "black" ? "black" : "white",
  };
}

/** Draws the shortcut icon: the cat (body + eyes) on a background that takes the eyes' colour. */
export function drawShortcutIcon(canvas: HTMLCanvasElement, style: ShortcutStyle, size: number) {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, size, size);
  const body = style.cat === "white" ? LIGHT : DARK;
  const eyes = style.cat === "white" ? DARK : LIGHT;

  if (style.shape !== "transparent") {
    ctx.fillStyle = eyes;
    ctx.beginPath();
    if (style.shape === "circle") ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    else if (style.shape === "rounded") ctx.roundRect(0, 0, size, size, size * 0.22);
    else ctx.rect(0, 0, size, size);
    ctx.fill();
  }

  // The cat fits in the middle (smaller inside a circle so the ears stay inside it).
  // A white cat on a dark background looks bigger than a black one on white: it is drawn a little smaller.
  const light = style.cat === "white" && style.shape !== "transparent" ? 0.9 : 1;
  const catHeight = size * light * (style.shape === "circle" ? 0.66 : style.shape === "transparent" ? 0.92 : 0.74);
  const scale = catHeight / 108.1354;
  const catWidth = 104.88437 * scale;
  ctx.save();
  ctx.translate((size - catWidth) / 2, (size - catHeight) / 2);
  ctx.scale(scale, scale);
  ctx.fillStyle = body;
  ctx.fill(new Path2D(KAMI_BODY));
  ctx.fillStyle = eyes;
  ctx.fill(new Path2D(KAMI_EYES));
  ctx.restore();
}

export function shortcutPreviewUrl(style: ShortcutStyle, size = 96): string {
  const canvas = document.createElement("canvas");
  drawShortcutIcon(canvas, style, size);
  return canvas.toDataURL("image/png");
}

export async function shortcutPngBytes(style: ShortcutStyle, size = 256): Promise<number[]> {
  const canvas = document.createElement("canvas");
  drawShortcutIcon(canvas, style, size);
  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("PNG");
  return Array.from(new Uint8Array(await blob.arrayBuffer()));
}
