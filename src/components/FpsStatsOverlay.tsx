import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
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
      className="flex h-full min-h-0 min-w-0 max-w-none flex-col justify-center rounded-lg border"
      style={{
        padding: "clamp(4px, 1cqw, 10px)",
        borderColor: "var(--gl-border, rgba(255,255,255,0.08))",
        backgroundColor: "color-mix(in srgb, var(--gl-surface, #ffffff) 12%, transparent)",
      }}
    >
      <div
        className="min-w-0 truncate font-medium uppercase tracking-[0.12em]"
        style={{
          fontSize: "clamp(7px, 0.95cqh, 9px)",
          color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.55)) ${Math.round(textOpacity * 100)}%, transparent)`,
        }}
      >
        {label}
      </div>
      <div className="mt-1 min-h-0 min-w-0">
        <div
          className="break-words font-semibold leading-tight tabular-nums"
          style={{
            fontSize: "clamp(10px, 1.8cqh, 16px)",
            color: `color-mix(in srgb, ${accent ? "var(--gl-accent, #bae6fd)" : "var(--gl-text-primary, #ffffff)"} ${Math.round(textOpacity * 100)}%, transparent)`,
          }}
        >
          {primaryValue || value}
        </div>
        {secondaryValue && (
          <div
            className="mt-0.5 break-words font-medium leading-tight tabular-nums opacity-80"
            style={{
              fontSize: "clamp(8px, 1.05cqh, 10px)",
              color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.65)) ${Math.round(textOpacity * 100)}%, transparent)`,
            }}
          >
            {secondaryValue}
          </div>
        )}
      </div>
    </div>
  );
}

type OverlayResizeEdges = {
  left: boolean;
  right: boolean;
  top: boolean;
  bottom: boolean;
};

type OverlayBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type OverlayInteractionSession = {
  pointerId: number;
  mode: "move" | "resize";
  edges: OverlayResizeEdges;
  startScreenX: number;
  startScreenY: number;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  scaleFactor: number;
  lastBounds: OverlayBounds | null;
};

const OVERLAY_EDGE_GRAB_SIZE = 12;
const OVERLAY_MIN_WIDTH = 190;
const OVERLAY_MIN_HEIGHT = 90;
const OVERLAY_MAX_WIDTH = 1600;
const OVERLAY_MAX_HEIGHT = 1000;

function getOverlayResizeEdges(
  x: number,
  y: number,
  width: number,
  height: number,
): OverlayResizeEdges {
  return {
    left: x <= OVERLAY_EDGE_GRAB_SIZE,
    right: x >= width - OVERLAY_EDGE_GRAB_SIZE,
    top: y <= OVERLAY_EDGE_GRAB_SIZE,
    bottom: y >= height - OVERLAY_EDGE_GRAB_SIZE,
  };
}

function getOverlayCursor(edges: OverlayResizeEdges) {
  if ((edges.left && edges.top) || (edges.right && edges.bottom)) return "nwse-resize";
  if ((edges.right && edges.top) || (edges.left && edges.bottom)) return "nesw-resize";
  if (edges.left || edges.right) return "ew-resize";
  if (edges.top || edges.bottom) return "ns-resize";
  return "move";
}

export function FpsStatsOverlay() {
  const [active, setActive] = useState<FpsBenchmarkActive | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [overlayCursor, setOverlayCursor] = useState("default");
  const interactionRef = useRef<OverlayInteractionSession | null>(null);
  const pendingPointerIdRef = useRef<number | null>(null);
  const pendingBoundsRef = useRef<OverlayBounds | null>(null);
  const updateFrameRef = useRef(0);
  const updateQueueRef = useRef<Promise<void>>(Promise.resolve());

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

  useEffect(() => {
    return () => {
      if (updateFrameRef.current) {
        window.cancelAnimationFrame(updateFrameRef.current);
      }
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

  const backgroundOpacity = Math.min(1, Math.max(0.1, gameOverlaySettings?.fps_overlay_background_opacity ?? settings?.fps_overlay_background_opacity ?? 0.88));
  const textOpacity = Math.min(1, Math.max(0.1, gameOverlaySettings?.fps_overlay_text_opacity ?? settings?.fps_overlay_text_opacity ?? 0.88));
  const moduleValues = useMemo(() => active ? buildModuleValues(active) : {}, [active]);
  const visibleModuleCount = layout.reduce((count, row) => count + row.filter((id) => Boolean(id && moduleValues[id])).length, 0);

  const queueBoundsUpdate = (bounds: OverlayBounds) => {
    updateQueueRef.current = updateQueueRef.current
      .catch(() => undefined)
      .then(() => api.updateFpsStatsOverlayBounds(
        Math.round(bounds.x),
        Math.round(bounds.y),
        bounds.width,
        bounds.height,
      ));
  };

  const flushPendingBounds = () => {
    if (updateFrameRef.current) {
      window.cancelAnimationFrame(updateFrameRef.current);
      updateFrameRef.current = 0;
    }
    const bounds = pendingBoundsRef.current;
    pendingBoundsRef.current = null;
    if (bounds) queueBoundsUpdate(bounds);
  };

  const startOverlayInteraction = async (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !event.ctrlKey || interactionRef.current) return;

    event.preventDefault();
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    const edges = getOverlayResizeEdges(localX, localY, rect.width, rect.height);
    const hasResizeEdge = edges.left || edges.right || edges.top || edges.bottom;

    try {
      pendingPointerIdRef.current = event.pointerId;
      target.setPointerCapture(event.pointerId);
      const currentWindow = getCurrentWindow();
      const [position, size, scaleFactor] = await Promise.all([
        currentWindow.outerPosition(),
        currentWindow.innerSize(),
        currentWindow.scaleFactor(),
        api.setFpsStatsOverlayInteractionActive(true),
      ]);

      if (pendingPointerIdRef.current !== event.pointerId) {
        void api.setFpsStatsOverlayInteractionActive(false).catch(() => undefined);
        return;
      }
      pendingPointerIdRef.current = null;
      interactionRef.current = {
        pointerId: event.pointerId,
        mode: hasResizeEdge ? "resize" : "move",
        edges,
        startScreenX: event.screenX,
        startScreenY: event.screenY,
        startX: position.x,
        startY: position.y,
        startWidth: size.width / scaleFactor,
        startHeight: size.height / scaleFactor,
        scaleFactor,
        lastBounds: null,
      };
      setOverlayCursor(hasResizeEdge ? getOverlayCursor(edges) : "grabbing");
    } catch (error) {
      pendingPointerIdRef.current = null;
      interactionRef.current = null;
      void api.setFpsStatsOverlayInteractionActive(false).catch(() => undefined);
      setRefreshError(String(error));
    }
  };

  const moveOverlayPointer = (event: ReactPointerEvent<HTMLElement>) => {
    const session = interactionRef.current;
    if (!session) {
      if (event.ctrlKey) {
        const rect = event.currentTarget.getBoundingClientRect();
        const edges = getOverlayResizeEdges(
          event.clientX - rect.left,
          event.clientY - rect.top,
          rect.width,
          rect.height,
        );
        setOverlayCursor(getOverlayCursor(edges));
      } else {
        setOverlayCursor("default");
      }
      return;
    }

    if (event.pointerId !== session.pointerId) return;
    event.preventDefault();

    const deltaX = event.screenX - session.startScreenX;
    const deltaY = event.screenY - session.startScreenY;
    let x = session.startX;
    let y = session.startY;
    let width = session.startWidth;
    let height = session.startHeight;

    if (session.mode === "move") {
      x += Math.round(deltaX * session.scaleFactor);
      y += Math.round(deltaY * session.scaleFactor);
    } else {
      if (session.edges.left) {
        width = Math.min(OVERLAY_MAX_WIDTH, Math.max(OVERLAY_MIN_WIDTH, session.startWidth - deltaX));
        x += Math.round((session.startWidth - width) * session.scaleFactor);
      } else if (session.edges.right) {
        width = Math.min(OVERLAY_MAX_WIDTH, Math.max(OVERLAY_MIN_WIDTH, session.startWidth + deltaX));
      }

      if (session.edges.top) {
        height = Math.min(OVERLAY_MAX_HEIGHT, Math.max(OVERLAY_MIN_HEIGHT, session.startHeight - deltaY));
        y += Math.round((session.startHeight - height) * session.scaleFactor);
      } else if (session.edges.bottom) {
        height = Math.min(OVERLAY_MAX_HEIGHT, Math.max(OVERLAY_MIN_HEIGHT, session.startHeight + deltaY));
      }
    }

    const bounds = { x, y, width, height };
    session.lastBounds = bounds;
    pendingBoundsRef.current = bounds;
    if (!updateFrameRef.current) {
      updateFrameRef.current = window.requestAnimationFrame(() => {
        updateFrameRef.current = 0;
        const nextBounds = pendingBoundsRef.current;
        pendingBoundsRef.current = null;
        if (nextBounds) queueBoundsUpdate(nextBounds);
      });
    }
  };

  const finishOverlayInteraction = (event: ReactPointerEvent<HTMLElement>) => {
    const session = interactionRef.current;
    if (!session) {
      if (pendingPointerIdRef.current === event.pointerId) {
        pendingPointerIdRef.current = null;
        void api.setFpsStatsOverlayInteractionActive(false).catch(() => undefined);
      }
      return;
    }
    if (event.pointerId !== session.pointerId) return;

    interactionRef.current = null;
    flushPendingBounds();
    updateQueueRef.current = updateQueueRef.current
      .catch(() => undefined)
      .then(() => api.saveFpsStatsOverlayBounds())
      .catch((error) => {
        setRefreshError(String(error));
      });
    setOverlayCursor("default");
  };

  const handlePointerLeave = () => {
    if (!interactionRef.current) setOverlayCursor("default");
  };

  return (
    <main
      className="fps-stats-overlay-root h-full w-full select-none"
      style={{
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        touchAction: "none",
        cursor: overlayCursor,
        color: "var(--gl-text-primary, #ffffff)",
        backgroundColor: "transparent",
      }}
      onPointerDown={(event) => void startOverlayInteraction(event)}
      onPointerMove={moveOverlayPointer}
      onPointerUp={finishOverlayInteraction}
      onPointerCancel={finishOverlayInteraction}
      onPointerLeave={handlePointerLeave}
    >
      <section
        className="flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border p-2"
        style={{
          containerType: "size",
          backgroundColor: `color-mix(in srgb, var(--gl-glass-solid, #080b12) ${Math.round(backgroundOpacity * 100)}%, transparent)`,
          borderColor: "var(--gl-border, rgba(255,255,255,0.14))",
        }}
      >
        <header className="mb-1.5 flex min-w-0 flex-none items-center justify-between gap-2">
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
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
              {layout.map((row, rowIndex) => {
                const hasVisibleModules = row.some((moduleId) => Boolean(moduleId && moduleValues[moduleId]));
                if (!hasVisibleModules) return null;
                return (
                  <div
                    key={rowIndex}
                    className="grid min-h-0 min-w-0 w-full flex-1 gap-1.5"
                    style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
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
            <div className="flex min-h-0 flex-1 items-center justify-center py-4 text-center text-[11px]" style={{ color: `color-mix(in srgb, var(--gl-text-secondary, rgba(255,255,255,0.55)) ${Math.round(textOpacity * 100)}%, transparent)` }}>
              Aucun module affiché. Ajoute des statistiques dans Paramètres → Performance.
            </div>
          )
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center px-4 py-4 text-center">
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
