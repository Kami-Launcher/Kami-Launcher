import { useLayoutEffect, useRef, useState } from "react";

/** Small selector whose highlight slides from one choice to the next (measured, so it also works inside sliding panels). */
export function SlidingChoice<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (next: T) => void }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = refs.current[value];
    if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
  }, [value, options.map((o) => o.label).join("|")]);
  return (
    <div className="relative inline-flex rounded-full bg-white/[0.06] p-1">
      {pill && <span className="absolute top-1 bottom-1 rounded-full transition-[left,width] duration-200 ease-out" style={{ left: pill.left, width: pill.width, backgroundColor: "#ffffff" }} />}
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[o.value] = el; }}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={active}
            className={`relative h-7 rounded-full px-3 text-xs font-semibold transition-colors ${active ? "text-zinc-950" : "text-white/70 hover:text-white"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
