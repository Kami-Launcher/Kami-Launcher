import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type {
  FpsBenchmarkActive,
  FpsHardwareGpuSummary,
  FpsHardwareMetricStats,
} from "../lib/tauri";
import type { AppSettings } from "../types";
import { api } from "../lib/tauri";
import { activeAppearanceProfileId, restoreAppearanceProfile } from "../lib/appearanceProfile";

const DEFAULT_LAYOUT = [
  ["current_fps", "average_fps", "one_percent_low", "gpu_temperature"],
  ["gpu_usage", "gpu_vram", "cpu_usage", "ram_usage"],
];

type OverlayModuleValue = { label: string; value: string; accent?: boolean };

function formatMetric(value: number | null | undefined, digits = 0, suffix = "") {
  return value == null || !Number.isFinite(value) ? "—" : `${value.toFixed(digits)}${suffix}`;
}

function formatStats(stats: FpsHardwareMetricStats | null | undefined, digits = 0, suffix = "") {
  return stats
    ? `${formatMetric(stats.average, digits, suffix)} (${formatMetric(stats.min, digits, suffix)}–${formatMetric(stats.max, digits, suffix)})`
    : "—";
}

function formatGb(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : `${(value / 1024 ** 3).toFixed(1)} GB`;
}

function formatDuration(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${minutes}:${String(secs).padStart(2, "0")}`;
}

function gpuMetric(
  gpus: FpsHardwareGpuSummary[],
  key: keyof Pick<FpsHardwareGpuSummary, "usage_percent" | "temperature_celsius" | "power_watts" | "core_clock_mhz" | "memory_clock_mhz" | "fan_percent">,
  digits: number,
  suffix: string,
) {
  const entries = gpus.flatMap((gpu) => {
    const stats = gpu[key];
    return stats ? [`GPU ${gpu.index}: ${formatStats(stats, digits, suffix)}`] : [];
  });
  return entries.join(" · ") || "—";
}

function gpuNames(active: FpsBenchmarkActive, gpus: FpsHardwareGpuSummary[]) {
  const liveNames = gpus.flatMap((gpu) => gpu.name ? [`GPU ${gpu.index}: ${gpu.name}`] : []);
  if (liveNames.length) return liveNames.join(" · ");
  return active.system_info.gpus.flatMap((gpu, index) => gpu.name ? [`GPU ${index}: ${gpu.name}`] : []).join(" · ") || "—";
}

function buildModuleValues(active: FpsBenchmarkActive): Record<string, OverlayModuleValue> {
  const hardware = active.live_hardware_telemetry;
  const gpus = hardware?.gpus ?? [];
  const frameTimes = active.live_frame_times_ms.filter((value) => Number.isFinite(value) && value >= 0);
  const averageFrameTime = frameTimes.length
    ? frameTimes.reduce((sum, value) => sum + value, 0) / frameTimes.length
    : null;
  const sortedFrameTimes = [...frameTimes].sort((left, right) => left - right);
  const p99FrameTime = sortedFrameTimes.length
    ? sortedFrameTimes[Math.min(sortedFrameTimes.length - 1, Math.floor((sortedFrameTimes.length - 1) * 0.99))]
    : null;
  const minFrameTime = sortedFrameTimes.length ? sortedFrameTimes[0] : null;
  const maxFrameTime = sortedFrameTimes.length ? sortedFrameTimes[sortedFrameTimes.length - 1] : null;
  const ramStats = hardware?.ram_used_bytes;
  const ramUsed = ramStats?.average;
  const ramTotal = hardware?.ram_total_bytes ?? active.system_info.total_ram_bytes;
  const ramUsedValue = ramStats
    ? `${formatGb(ramStats.average)} (${formatGb(ramStats.min)}–${formatGb(ramStats.max)})`
    : "—";
  const ramValue = ramUsed == null
    ? "—"
    : ramTotal == null
      ? ramUsedValue
      : `${ramUsedValue} / ${formatGb(ramTotal)}`;
  const gpuVramEntries = gpus.flatMap((gpu) => {
    if (!gpu.memory_used_bytes) return [];
    const memory = gpu.memory_used_bytes;
    const used = `${formatGb(memory.average)} (${formatGb(memory.min)}–${formatGb(memory.max)})`;
    return [`GPU ${gpu.index}: ${used}${gpu.memory_total_bytes == null ? "" : ` / ${formatGb(gpu.memory_total_bytes)}`}`];
  });
  const gpuDriver = active.system_info.gpus.flatMap((gpu, index) => (
    gpu.driver_version ? [`GPU ${index}: ${gpu.driver_version}`] : []
  )).join(" · ");
  const gpuProviders = Array.from(new Set(gpus.flatMap((gpu) => gpu.provider ? [gpu.provider] : [])));
  const osName = [active.system_info.os_name, active.system_info.os_version].filter(Boolean).join(" ");
  const phaseLabel = active.phase === "session"
    ? "Session complète"
    : active.phase === "overlay"
      ? "Overlay temporaire"
      : active.phase === "before"
        ? "Avant optimisation"
        : "Après optimisation";
  const elapsedSecs = (Date.now() - active.started_at_ms) / 1000;

  return {
    current_fps: { label: "FPS actuel", value: formatMetric(active.live_current_fps), accent: true },
    average_fps: { label: "FPS moyen", value: formatMetric(active.live_average_fps) },
    one_percent_low: { label: "1 % low", value: formatMetric(active.live_one_percent_low_fps) },
    one_tenth_percent_low: { label: "0,1 % low", value: formatMetric(active.live_one_tenth_percent_low_fps) },
    min_fps: { label: "FPS minimum", value: formatMetric(active.live_min_fps) },
    max_fps: { label: "FPS maximum", value: formatMetric(active.live_max_fps) },
    average_frame_time: { label: "Frametime moyen", value: formatMetric(averageFrameTime, 2, " ms") },
    p99_frame_time: { label: "Frametime P99", value: formatMetric(p99FrameTime, 2, " ms") },
    frame_time_range: { label: "Plage de frametime", value: minFrameTime == null || maxFrameTime == null ? "—" : `${minFrameTime.toFixed(2)}–${maxFrameTime.toFixed(2)} ms` },
    frame_time_buckets: { label: "Buckets de frametime", value: active.live_frame_time_bucket_durations_ms.length.toLocaleString("fr-FR") },
    frame_samples: { label: "Frames analysées", value: active.live_sample_count.toLocaleString("fr-FR") },
    capture_duration: { label: "Durée de capture", value: formatDuration(elapsedSecs) },
    capture_started_at: { label: "Début de capture", value: new Date(active.started_at_ms).toLocaleTimeString("fr-FR") },
    capture_phase: { label: "Phase du benchmark", value: phaseLabel },
    capture_preset: { label: "Préréglage", value: active.preset_name || "—" },
    game_name: { label: "Nom du jeu", value: active.game_name || "—" },
    game_id: { label: "Identifiant du jeu", value: active.game_id || "—" },
    process_name: { label: "Processus", value: active.process_name || "—" },
    process_id: { label: "PID du processus", value: formatMetric(active.process_id) },
    comparison_id: { label: "Comparaison", value: active.comparison_id || "—" },
    capture_id: { label: "Capture", value: active.id || "—" },
    target_duration: { label: "Durée cible", value: formatDuration(active.duration_secs) },
    warmup_duration: { label: "Préchauffage", value: formatDuration(active.warmup_secs) },
    frame_time_samples: { label: "Échantillons frametime", value: frameTimes.length.toLocaleString("fr-FR") },
    cpu_model: { label: "Processeur", value: active.system_info.cpu_name || "—" },
    cpu_usage: { label: "Charge CPU", value: formatStats(hardware?.cpu_usage_percent, 0, "%") },
    cpu_frequency: { label: "Fréquence CPU", value: formatStats(hardware?.cpu_frequency_mhz, 0, " MHz") },
    cpu_temperature: { label: "Température CPU", value: formatStats(hardware?.cpu_temperature_celsius, 0, " °C") },
    ram_usage: { label: "RAM utilisée", value: ramValue },
    ram_total: { label: "RAM totale", value: formatGb(ramTotal) },
    gpu_name: { label: "Carte graphique", value: gpuNames(active, gpus) },
    gpu_driver: { label: "Pilote GPU", value: gpuDriver || "—" },
    gpu_provider: { label: "Source GPU", value: gpuProviders.join(" · ") || "—" },
    gpu_usage: { label: "Charge GPU", value: gpuMetric(gpus, "usage_percent", 0, "%") },
    gpu_temperature: { label: "Température GPU", value: gpuMetric(gpus, "temperature_celsius", 0, " °C") },
    gpu_power: { label: "Consommation GPU", value: gpuMetric(gpus, "power_watts", 0, " W") },
    gpu_core_clock: { label: "Fréquence cœur GPU", value: gpuMetric(gpus, "core_clock_mhz", 0, " MHz") },
    gpu_memory_clock: { label: "Fréquence mémoire GPU", value: gpuMetric(gpus, "memory_clock_mhz", 0, " MHz") },
    gpu_vram: { label: "VRAM utilisée", value: gpuVramEntries.join(" · ") || "—" },
    gpu_fan: { label: "Ventilateur GPU", value: gpuMetric(gpus, "fan_percent", 0, "%") },
    gpu_samples: { label: "Échantillons GPU", value: gpus.map((gpu) => `GPU ${gpu.index}: ${gpu.usage_percent?.sample_count ?? gpu.temperature_celsius?.sample_count ?? 0}`).join(" · ") || "—" },
    hardware_samples: { label: "Échantillons matériels", value: formatMetric(hardware?.sample_count, 0) },
    telemetry_providers: { label: "Fournisseurs télémétrie", value: hardware?.providers.join(" · ") || "—" },
    os: { label: "Système", value: osName || "—" },
    os_build: { label: "Version / build", value: active.system_info.os_build || "—" },
    resolution: { label: "Résolution", value: active.system_info.resolution || "—" },
    motherboard: { label: "Carte mère", value: active.system_info.motherboard || "—" },
    battery: { label: "Batterie", value: active.system_info.battery_percentage == null ? "—" : `${active.system_info.battery_percentage}%` },
  };
}

function OverlayStat({
  label,
  value,
  accent = false,
  textOpacity,
}: {
  label: string;
  value: string;
  accent?: boolean;
  textOpacity: number;
}) {
  const valueParts = value.split(/(\s*\([^)]*\))/g).filter(Boolean);
  const primaryValue = valueParts
    .filter((part) => !part.trimStart().startsWith("("))
    .join("")
    .trim();
  const secondaryValue = valueParts
    .filter((part) => part.trimStart().startsWith("("))
    .map((part) => part.trim())
    .join(" ");

  return (
    <div
      className="flex min-h-[52px] min-w-[112px] max-w-[220px] flex-col justify-center rounded-lg border px-2.5 py-2"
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
      <div className="mt-1 min-w-0">
        <div
          className="break-words text-[16px] font-semibold leading-tight tabular-nums"
          style={{ color: `color-mix(in srgb, ${accent ? "var(--gl-accent, #bae6fd)" : "var(--gl-text-primary, #ffffff)"} ${Math.round(textOpacity * 100)}%, transparent)` }}
        >
          {primaryValue || value}
        </div>
        {secondaryValue && (
          <div
            className="mt-0.5 break-words text-[10px] font-medium leading-tight tabular-nums opacity-80"
            style={{ color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.65)) ${Math.round(textOpacity * 100)}%, transparent)` }}
          >
            {secondaryValue}
          </div>
        )}
      </div>
    </div>
  );
}

export function FpsStatsOverlay() {
  const [active, setActive] = useState<FpsBenchmarkActive | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [overlayScale, setOverlayScale] = useState(1);
  const initialScaleLoadedRef = useRef(false);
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
          if (!initialScaleLoadedRef.current) {
            setOverlayScale(Math.min(2, Math.max(0.5, appSettings.fps_overlay_scale ?? 1)));
            initialScaleLoadedRef.current = true;
          }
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

  useEffect(() => {
    let alive = true;
    const unlisten = listen<number>("fps-overlay-scale-preview", (event) => {
      if (alive) setOverlayScale(Math.min(2, Math.max(0.5, event.payload)));
    });
    return () => {
      alive = false;
      void unlisten.then((fn) => fn());
    };
  }, []);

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

  const gameOverlaySettings = active?.game_id
    ? settings?.fps_overlay_game_overrides?.[active.game_id]
    : undefined;
  const layout = useMemo(() => {
    const source = gameOverlaySettings?.fps_overlay_layout ?? settings?.fps_overlay_layout;
    if (!Array.isArray(source)) return DEFAULT_LAYOUT;
    return source
      .slice(0, 8)
      .map((row) => (Array.isArray(row) ? row.filter((moduleId) => Boolean(moduleId)).slice(0, 8) : []))
      .filter((row) => row.length > 0);
  }, [gameOverlaySettings?.fps_overlay_layout, settings?.fps_overlay_layout]);
  const panelRef = useRef<HTMLElement | null>(null);
  const lastRequestedSizeRef = useRef<string>("");

  // Measure unscaled content dimensions. The native window receives the
  // scaled size while the WebView transforms the complete UI uniformly.
  useEffect(() => {
    const panel = panelRef.current;
    if (!initialScaleLoadedRef.current || !panel || typeof ResizeObserver === "undefined") return;

    let animationFrame = 0;
    let disposed = false;

    const requestNativeResize = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        if (disposed) return;
        // offsetWidth/offsetHeight are unaffected by the CSS scale transform.
        const width = Math.ceil(panel.offsetWidth + 16);
        const height = Math.ceil(panel.offsetHeight + 16);
        const signature = `${width}x${height}@${overlayScale.toFixed(3)}`;
        if (width <= 0 || height <= 0 || signature === lastRequestedSizeRef.current) return;

        lastRequestedSizeRef.current = signature;
        void api.resizeFpsStatsOverlay(width, height, overlayScale).catch((error) => {
          if (lastRequestedSizeRef.current === signature) {
            lastRequestedSizeRef.current = "";
            setRefreshError((current) => current ?? String(error));
          }
        });
      });
    };

    const observer = new ResizeObserver(requestNativeResize);
    observer.observe(panel);
    requestNativeResize();

    return () => {
      disposed = true;
      observer.disconnect();
      window.cancelAnimationFrame(animationFrame);
    };
  }, [overlayScale, settings?.fps_overlay_scale]);

  const backgroundOpacity = Math.min(1, Math.max(0.1, gameOverlaySettings?.fps_overlay_background_opacity ?? settings?.fps_overlay_background_opacity ?? 0.88));
  const textOpacity = Math.min(1, Math.max(0.1, gameOverlaySettings?.fps_overlay_text_opacity ?? settings?.fps_overlay_text_opacity ?? 0.88));
  const moduleValues = useMemo(() => active ? buildModuleValues(active) : {}, [active]);
  const visibleModuleCount = layout.reduce((count, row) => count + row.filter((id) => Boolean(id && moduleValues[id])).length, 0);

  return (
    <main
      className="fps-stats-overlay-root w-max max-w-none select-none p-2"
      style={{
        color: "var(--gl-text-primary, #ffffff)",
        backgroundColor: "transparent",
        width: "max-content",
        transform: `scale(${overlayScale})`,
        transformOrigin: "top left",
      }}
    >
      <section
        ref={panelRef}
        className="flex w-max max-w-none flex-col overflow-hidden rounded-xl border px-3 py-2.5"
        style={{
          backgroundColor: `color-mix(in srgb, var(--gl-glass-solid, #080b12) ${Math.round(backgroundOpacity * 100)}%, transparent)`,
          borderColor: "var(--gl-border, rgba(255,255,255,0.14))",
        }}
      >
        <header className="mb-2 flex min-w-0 flex-none items-center justify-between gap-2 pl-[32px]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="relative flex h-2 w-2 flex-none">
              {active && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-60" />}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${active ? "bg-emerald-300" : "bg-white/25"}`} />
            </span>
            <span className="truncate text-[9px] font-bold uppercase tracking-[0.18em]" style={{ color: `color-mix(in srgb, var(--gl-text-primary, #ffffff) ${Math.round(textOpacity * 100)}%, transparent)` }}>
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
          visibleModuleCount > 0 ? (
            <div className="flex flex-col gap-1.5">
              {layout.map((row, rowIndex) => {
                const hasVisibleModules = row.some((moduleId) => Boolean(moduleId && moduleValues[moduleId]));
                if (!hasVisibleModules) return null;
                return (
                  <div
                    key={rowIndex}
                    className="grid w-max gap-1.5"
                    style={{ gridTemplateColumns: `repeat(${row.length}, minmax(112px, max-content))` }}
                  >
                    {row.map((moduleId, columnIndex) => {
                      const module = moduleValues[moduleId];
                      return module ? (
                        <OverlayStat
                          key={`${rowIndex}-${columnIndex}-${moduleId}`}
                          label={module.label}
                          value={module.value}
                          accent={module.accent}
                          textOpacity={textOpacity}
                        />
                      ) : (
                        <div key={`empty-${rowIndex}-${columnIndex}`} aria-hidden="true" />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center justify-center py-8 text-center text-[11px]" style={{ color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.55)) ${Math.round(textOpacity * 100)}%, transparent)` }}>
              Aucun module affiché. Ajoute des statistiques dans Paramètres → Performance.
            </div>
          )
        ) : (
          <div className="flex max-w-[340px] flex-col items-center justify-center px-4 py-8 text-center">
            <div className="text-[12px] font-semibold" style={{ color: `color-mix(in srgb, var(--gl-text-primary, #ffffff) ${Math.round(textOpacity * 100)}%, transparent)` }}>
              Aucune capture FPS active
            </div>
            <div className="mt-1 max-w-[330px] text-[10px] leading-relaxed" style={{ color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.45)) ${Math.round(textOpacity * 100)}%, transparent)` }}>
              Arme l’enregistrement FPS dans Kami puis lance ton jeu. Les statistiques apparaîtront ici automatiquement.
            </div>
            {refreshError && <div className="mt-1 max-w-full truncate text-[9px]" style={{ color: `color-mix(in srgb, #fecdd3 ${Math.round(textOpacity * 75)}%, transparent)` }}>{refreshError}</div>}
          </div>
        )}
      </section>
    </main>
  );
}
