import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Pipette } from "lucide-react";

/** A round colour dot that opens a small rounded colour picker (instead of the system's square one). */
function hexToHsv(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}

function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, "0");
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`;
}

const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

export function ColorDot({
  value, onChange, label, className = "", style, size = 28,
}: { value: string; onChange: (hex: string) => void; label: string; className?: string; style?: CSSProperties; size?: number }) {
  const safe = isHex(value) ? value : "#64748b";
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState<[number, number, number]>(() => hexToHsv(safe));
  const [hexText, setHexText] = useState(safe);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const svRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);
  const hasEyeDropper = typeof window !== "undefined" && "EyeDropper" in window;

  // Follow outside changes (reset, other colour picked from the recent list…) while the popup is closed or the hex differs.
  useEffect(() => {
    if (!isHex(value)) return;
    setHexText(value);
    if (hsvToHex(...hsv).toLowerCase() !== value.toLowerCase()) setHsv(hexToHsv(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const w = 232, h = 270;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const top = r.bottom + 10 + h > window.innerHeight ? Math.max(8, r.top - h - 10) : r.bottom + 10;
    setPos({ left, top });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("keydown", key, true); };
  }, [open]);

  const commit = (next: [number, number, number]) => {
    setHsv(next);
    const hex = hsvToHex(...next);
    setHexText(hex);
    onChange(hex);
  };

  const drag = (el: HTMLDivElement | null, apply: (x: number, y: number) => void) => (e: React.PointerEvent) => {
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    const move = (ev: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      apply(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
    };
    move(e);
    const onMove = (ev: PointerEvent) => move(ev);
    const up = () => { el.removeEventListener("pointermove", onMove); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", up);
  };

  const pickFromScreen = async () => {
    try {
      const Ctor = (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
      const { sRGBHex } = await new Ctor().open();
      if (isHex(sRGBHex)) commit(hexToHsv(sRGBHex));
    } catch { /* cancelled */ }
  };

  const [h, s, v] = hsv;
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`relative block shrink-0 rounded-full border border-white/30 transition hover:scale-110 ${className}`}
        style={{ width: size, height: size, background: safe, ...style }}
      />
      {open && createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label={label}
          className="fixed z-[300] w-[232px] select-none rounded-3xl border border-white/15 bg-zinc-950/95 p-3 shadow-[0_18px_50px_rgba(0,0,0,0.7)] backdrop-blur-xl"
          style={{ left: pos.left, top: pos.top }}
        >
          <div
            ref={svRef}
            onPointerDown={drag(svRef.current, (x, y) => commit([h, x, 1 - y]))}
            className="relative h-[140px] w-full cursor-crosshair touch-none overflow-hidden rounded-2xl"
            style={{ backgroundColor: `hsl(${h} 100% 50%)`, backgroundImage: "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)" }}
          >
            <span className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: hsvToHex(h, s, v) }} />
          </div>
          <div
            ref={hueRef}
            onPointerDown={drag(hueRef.current, (x) => commit([x * 359.99, s || 0.0001, v || 0.0001]))}
            className="relative mt-3 h-4 w-full cursor-pointer touch-none rounded-full"
            style={{ backgroundImage: "linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" }}
          >
            <span className="pointer-events-none absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]" style={{ left: `${(h / 360) * 100}%`, background: `hsl(${h} 100% 50%)` }} />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="h-8 w-8 shrink-0 rounded-full border border-white/25" style={{ background: hsvToHex(h, s, v) }} />
            <input
              value={hexText}
              onChange={(e) => {
                const text = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
                setHexText(text);
                if (isHex(text)) { setHsv(hexToHsv(text)); onChange(text.toLowerCase()); }
              }}
              spellCheck={false}
              maxLength={7}
              aria-label="Code couleur"
              className="h-8 min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.06] px-3 text-xs uppercase text-white outline-none focus:border-white/30"
            />
            {hasEyeDropper && (
              <button type="button" onClick={pickFromScreen} title="Pipette" aria-label="Pipette" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20">
                <Pipette className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
