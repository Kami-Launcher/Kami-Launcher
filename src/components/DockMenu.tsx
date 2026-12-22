import { useCallback, useEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { createPortal } from "react-dom";

/** Right-click handling for a movable dock: returns the handler to put on the element and the menu to render. */
export function useDockMenu() {
  const [pos, setPos] = useState<{ x: number; y: number; top?: number } | null>(null);
  const onContextMenu = useCallback((event: ReactMouseEvent) => {
    // Games inside a dock keep their own menu (hide, Discord RPC, vignette…).
    if ((event.target as Element).closest("[data-game-id]")) return;
    event.preventDefault();
    event.stopPropagation();
    // `top` = upper edge of the dock itself, so a menu opening upwards sits above the dock and not on it.
    setPos({ x: event.clientX, y: event.clientY, top: (event.currentTarget as Element).getBoundingClientRect().top });
  }, []);
  const close = useCallback(() => setPos(null), []);
  return { pos, onContextMenu, close };
}

/** Opaque small menu opened by the right click. */
export function DockMenu({ pos, onClose, title, children }: { pos: { x: number; y: number; top?: number } | null; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!pos) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", onClose);
    };
  }, [pos, onClose]);
  if (!pos) return null;
  const x = Math.max(8, Math.min(pos.x, window.innerWidth - 280));
  // Stays fully on screen: opens downwards when there is room, otherwise upwards, just above the dock (scrollable).
  const below = window.innerHeight - pos.y - 8;
  const down = below >= 340;
  const anchor = pos.top ?? pos.y;
  const maxHeight = down ? below : Math.max(120, anchor - 16);
  const place = down ? { top: pos.y } : { bottom: window.innerHeight - anchor + 8 };
  return createPortal(
    <>
      <div className="fixed inset-0 z-[97]" onPointerDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div
        role="menu"
        aria-label={title}
        className="fixed z-[98] w-64 overflow-y-auto rounded-xl border border-white/15 gl-menu-glass p-1.5 shadow-2xl backdrop-blur-2xl"
        style={{ left: x, ...place, maxHeight }}
      >
        <div className="truncate px-3 py-2 text-xs font-semibold text-white/55">{title}</div>
        {children}
      </div>
    </>,
    document.body
  );
}

export const menuItemClass = "mb-1.5 w-full rounded-xl px-3 py-2 text-left text-xs text-white hover:bg-white/15 flex items-center justify-between gap-3 transition-colors";

/** A row with a check mark, used for on/off choices. */
export function MenuCheck({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="menuitemcheckbox" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className={`${menuItemClass} disabled:opacity-40`}>
      <span>{label}</span>
      <span className={`h-4 w-4 rounded border ${checked ? "border-white bg-white text-zinc-950" : "border-white/30"} flex items-center justify-center text-[10px] font-bold`}>{checked ? "✓" : ""}</span>
    </button>
  );
}

/** A row of mutually exclusive choices shown as small pills. */
export function MenuChoices<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (next: T) => void }) {
  return (
    <div className="px-3 py-2">
      <div className="mb-1.5 text-[11px] text-white/55">{label}</div>
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            onClick={() => onChange(o.value)}
            className={`h-7 min-w-[2rem] rounded-full px-2.5 text-xs font-semibold transition ${o.value === value ? "bg-white text-zinc-950" : "bg-white/[0.08] text-white/75 hover:bg-white/[0.16]"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
