import { useEffect, useState } from "react";
import type { FpsBenchmarkActive } from "../lib/tauri";
import type { AppSettings } from "../types";
import { api } from "../lib/tauri";
import { activeAppearanceProfileId, restoreAppearanceProfile } from "../lib/appearanceProfile";

function formatMetric(value: number | null | undefined, digits = 0, suffix = "") {
  return value == null || !Number.isFinite(value) ? "—" : `${value.toFixed(digits)}${suffix}`;
}

function formatGb(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : `${(value / 1024 ** 3).toFixed(1)} GB`;
}

function OverlayStat({ label, value, accent = false, textOpacity }: { label: string; value: string; accent?: boolean; textOpacity: number }) {
  return (
    <div
      className="min-w-0 rounded-lg border px-2.5 py-2"
      style={{
        borderColor: "var(--gl-border, rgba(255,255,255,0.08))",
        backgroundColor: "color-mix(in srgb, var(--gl-surface, #ffffff) 12%, transparent)",
      }}
    >
      <div
        className="truncate text-[9px] font-medium uppercase tracking-[0.12em]"
        style={{ color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.55)) ${Math.round(textOpacity * 100)}%, transparent)` }}
      >
        {label}
      </div>
      <div
        className="mt-1 truncate text-[17px] font-semibold leading-none tabular-nums"
        style={{ color: `color-mix(in srgb, ${accent ? "var(--gl-accent, #bae6fd)" : "var(--gl-text-primary, #ffffff)"} ${Math.round(textOpacity * 100)}%, transparent)` }}
      >
        {value}
      </div>
    </div>
  );
}

export function FpsStatsOverlay() {
  const [active, setActive] = useState<FpsBenchmarkActive | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let inFlight = false;

    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const [status, appSettings] = await Promise.all([
          api.getFpsBenchmarkStatus(),
          api.getSettings(),
        ]);
        if (alive) {
          setActive(status);
          setSettings(appSettings);
          setRefreshError(null);
        }
      } catch (error) {
        if (alive) setRefreshError(String(error));
      } finally {
        inFlight = false;
      }
    };

    void refresh();
    const interval = window.setInterval(() => void refresh(), 1000);
    return () => {
      alive = false;
      window.clearInterval(interval);
    };
  }, []);

  // The overlay lives in its own WebView. Restore the selected launcher
  // appearance there and refresh it when the main window changes profiles.
  useEffect(() => {
    restoreAppearanceProfile();
    let currentThemeId = activeAppearanceProfileId();
    const refreshTheme = () => {
      currentThemeId = activeAppearanceProfileId();
      restoreAppearanceProfile();
    };
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === "game-launcher.appearance-active.v1" ||
        event.key === "game-launcher.appearance-profiles.v1"
      ) {
        refreshTheme();
      }
    };
    window.addEventListener("storage", onStorage);
    const interval = window.setInterval(() => {
      const nextThemeId = activeAppearanceProfileId();
      if (nextThemeId !== currentThemeId) refreshTheme();
    }, 1000);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.clearInterval(interval);
    };
  }, []);

  const hardware = active?.live_hardware_telemetry ?? null;
  const gpu = hardware?.gpus[0] ?? null;
  const gpuVramUsed = gpu?.memory_used_bytes?.average;
  const gpuVramTotal = gpu?.memory_total_bytes;
  const vramValue = gpuVramUsed == null
    ? "—"
    : gpuVramTotal == null
      ? formatGb(gpuVramUsed)
      : `${formatGb(gpuVramUsed)} / ${formatGb(gpuVramTotal)}`;
  const ramUsed = hardware?.ram_used_bytes?.average;
  const ramTotal = hardware?.ram_total_bytes;
  const ramValue = ramUsed == null
    ? "—"
    : ramTotal == null
      ? formatGb(ramUsed)
      : `${formatGb(ramUsed)} / ${formatGb(ramTotal)}`;

  const backgroundOpacity = Math.min(1, Math.max(0.1, settings?.fps_overlay_background_opacity ?? 0.88));
  const textOpacity = Math.min(1, Math.max(0.1, settings?.fps_overlay_text_opacity ?? 0.88));

  return (
    <main className="fps-stats-overlay-root h-full w-full select-none p-2" style={{ color: "var(--gl-text-primary, #ffffff)", backgroundColor: "transparent" }}>
      <section
        className="h-full overflow-hidden rounded-xl border px-3 py-2.5 shadow-[0_12px_42px_rgba(0,0,0,0.55)]"
        style={{
          backgroundColor: `color-mix(in srgb, var(--gl-glass-solid, #080b12) ${Math.round(backgroundOpacity * 100)}%, transparent)`,
          borderColor: "var(--gl-border, rgba(255,255,255,0.14))",
        }}
      >
        <>
          <header className="mb-2 flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="relative flex h-2 w-2 flex-none">
                {active && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-60" />}
                <span className={`relative inline-flex h-2 w-2 rounded-full ${active ? "bg-emerald-300" : "bg-white/25"}`} />
              </span>
              <span className="text-[9px] font-bold uppercase tracking-[0.18em]" style={{ color: `color-mix(in srgb, var(--gl-text-primary, #ffffff) ${Math.round(textOpacity * 100)}%, transparent)` }}>
                Kami performance
              </span>
              <span
                className="rounded-full border px-1.5 py-0.5 text-[8px] font-semibold"
                style={{
                  borderColor: "var(--gl-border, rgba(255,255,255,0.1))",
                  backgroundColor: "color-mix(in srgb, var(--gl-surface, #ffffff) 10%, transparent)",
                  color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.55)) ${Math.round(textOpacity * 100)}%, transparent)`,
                }}
              >
                {active ? "LIVE" : "EN ATTENTE"}
              </span>
            </div>
            <span className="max-w-[48%] truncate text-right text-[9px]" style={{ color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.5)) ${Math.round(textOpacity * 100)}%, transparent)` }}>
              {active?.game_name || active?.process_name || "FPS Overlay"}
            </span>
          </header>

          {active ? (
            <>
              <div className="grid grid-cols-4 gap-1.5">
                <OverlayStat label="FPS actuel" textOpacity={textOpacity} value={formatMetric(active.live_current_fps, 0)} accent />
                <OverlayStat label="FPS moy." textOpacity={textOpacity} value={formatMetric(active.live_average_fps, 0)} />
                <OverlayStat label="1% low" textOpacity={textOpacity} value={formatMetric(active.live_one_percent_low_fps, 0)} />
                <OverlayStat label="Temp GPU" textOpacity={textOpacity} value={formatMetric(gpu?.temperature_celsius?.average, 0, " °C")} />
                <OverlayStat label="Charge GPU" textOpacity={textOpacity} value={formatMetric(gpu?.usage_percent?.average, 0, "%")} />
                <OverlayStat label="VRAM utilisée" textOpacity={textOpacity} value={vramValue} />
                <OverlayStat label="CPU" textOpacity={textOpacity} value={formatMetric(hardware?.cpu_usage_percent?.average, 0, "%")} />
              </div>
              <footer className="mt-2 flex min-w-0 items-center justify-between gap-2 text-[9px]" style={{ color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.45)) ${Math.round(textOpacity * 100)}%, transparent)` }}>
                <span className="truncate">
                  {gpu?.name || active.process_name}
                  {gpu?.provider ? ` · ${gpu.provider}` : ""}
                </span>
                <span className="flex-none tabular-nums">
                  RAM {ramValue} · {active.live_sample_count.toLocaleString()} frames
                </span>
              </footer>
            </>
          ) : (
            <div className="flex h-[118px] flex-col items-center justify-center px-4 text-center">
              <div className="text-[12px] font-semibold" style={{ color: `color-mix(in srgb, var(--gl-text-primary, #ffffff) ${Math.round(textOpacity * 100)}%, transparent)` }}>
                Aucune capture FPS active
              </div>
              <div className="mt-1 max-w-[330px] text-[10px] leading-relaxed" style={{ color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.45)) ${Math.round(textOpacity * 100)}%, transparent)` }}>
                Arme l’enregistrement FPS dans Kami puis lance ton jeu. Les statistiques apparaîtront ici automatiquement.
              </div>
              {refreshError && <div className="mt-1 max-w-full truncate text-[9px]" style={{ color: `color-mix(in srgb, #fecdd3 ${Math.round(textOpacity * 75)}%, transparent)` }}>{refreshError}</div>}
            </div>
          )}
        </>
      </section>
    </main>
  );
}
