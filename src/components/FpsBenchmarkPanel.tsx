import { useEffect, useMemo, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  Download,
  FolderOpen,
  Gauge,
  Keyboard,
  Loader2,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { Game } from "../types";
import { useI18n } from "../lib/i18n";
import { useLocalPref } from "../lib/localPref";
import {
  api,
  type FpsBenchmarkActive,
  type FpsBenchmarkEnvironment,
  type FpsBenchmarkRecord,
  type FpsRecordingConfig,
} from "../lib/tauri";

function dateLabel(value: number) {
  return new Date(value).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatFps(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : Math.round(value).toLocaleString();
}

function formatHardwareMetric(value: number | null | undefined, digits = 1, suffix = "") {
  return value == null || !Number.isFinite(value) ? "—" : `${value.toFixed(digits)}${suffix}`;
}

function formatHardwareGb(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : `${(value / 1024 ** 3).toFixed(1)} GB`;
}

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  return hours > 0
    ? `${hours} h ${String(minutes).padStart(2, "0")} min`
    : minutes > 0
      ? `${minutes} min ${String(secs).padStart(2, "0")} s`
      : `${secs} s`;
}

function formatKeyEvent(event: KeyboardEvent) {
  const ignored = new Set(["Control", "Shift", "Alt", "Meta", "OS"]);
  if (ignored.has(event.key)) return null;
  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push("CTRL");
  if (event.altKey) modifiers.push("ALT");
  if (event.shiftKey) modifiers.push("SHIFT");
  let key = event.key;
  if (key === " ") key = "SPACE";
  else if (key.length === 1) key = key.toUpperCase();
  else if (/^f\d+$/i.test(key)) key = key.toUpperCase();
  return [...modifiers, key].join("+");
}

function HotkeyField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setListening(false);
        return;
      }
      const shortcut = formatKeyEvent(event);
      if (shortcut) {
        onChange(shortcut);
        setListening(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [listening, onChange]);

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2.5">
      <span className="text-[11px] text-white/55">{label}</span>
      <button
        type="button"
        onClick={() => setListening((current) => !current)}
        className={`inline-flex min-w-32 items-center justify-center gap-2 rounded-lg px-3 py-2 text-[10px] font-mono font-semibold transition ${listening ? "animate-pulse bg-white text-zinc-950" : "bg-white/[0.07] text-white hover:bg-white/[0.12]"}`}
      >
        <Keyboard className="h-3.5 w-3.5" />
        {listening ? "Appuie sur les touches…" : value || "Définir"}
      </button>
    </div>
  );
}

function formatChartTime(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const remaining = total % 60;
  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

type FpsChartSeries = {
  id: string;
  label: string;
  frameTimesMs: number[];
  elapsedPerPointMs: number[];
  durationSecs: number;
};

const FPS_CHART_COLORS = ["#7dd3fc", "#c4b5fd", "#86efac", "#fda4af", "#fcd34d"];
const FPS_RESULT_MODULE_GROUPS = [
  { label: "Performances FPS", modules: [
    ["average_fps", "FPS moyen"], ["min_fps", "FPS minimum"], ["max_fps", "FPS maximum"],
    ["one_percent_low", "1 % low"], ["one_tenth_percent_low", "0,1 % low"],
    ["average_frame_time", "Frametime moyen"], ["p99_frame_time", "Frametime P99"],
  ] },
  { label: "Latence et rendu · PresentMon", modules: [
    ["MsRenderPresentLatency", "Latence rendu-présentation"], ["MsUntilDisplayed", "Délai avant affichage"],
    ["MsInPresentAPI", "Temps dans Present API"], ["MsPCLatency", "Latence PC"],
    ["MsAllInputToPhotonLatency", "Latence entrée-photon"], ["MsClickToPhotonLatency", "Latence clic-photon"],
    ["MsInstrumentedLatency", "Latence instrumentée"], ["MsFlipDelay", "Délai Flip"],
  ] },
  { label: "CPU et GPU · PresentMon", modules: [
    ["MsCPUBusy", "CPU occupé / frame"], ["MsCPUWait", "Attente CPU / frame"],
    ["MsGPULatency", "Latence GPU / frame"], ["MsGPUTime", "Temps GPU / frame"],
    ["MsGPUBusy", "GPU occupé / frame"], ["MsGPUWait", "Attente GPU / frame"],
    ["MsVideoBusy", "Moteur vidéo occupé"], ["MsBetweenAppStart", "Intervalle entre images"],
    ["MsBetweenDisplayChange", "Intervalle affichage"],
  ] },
  { label: "Matériel · CSV hardware", modules: [
    ["hw_cpu_usage", "Utilisation CPU"], ["hw_cpu_frequency", "Fréquence CPU"],
    ["hw_cpu_temperature", "Température CPU"], ["hw_ram_used", "RAM utilisée"],
    ["hw_gpu_usage", "Utilisation GPU"], ["hw_gpu_temperature", "Température GPU"],
    ["hw_gpu_power", "Puissance GPU"], ["hw_gpu_core_clock", "Fréquence GPU"],
    ["hw_gpu_memory_clock", "Fréquence mémoire GPU"], ["hw_gpu_vram", "VRAM utilisée"],
    ["hw_gpu_fan", "Ventilateur GPU"],
  ] },
  { label: "Session", modules: [["duration", "Durée de la session"]] },
] as const;
type FpsResultModuleOption = readonly [id: string, label: string];
const FPS_RESULT_MODULE_OPTIONS: FpsResultModuleOption[] = FPS_RESULT_MODULE_GROUPS.reduce<FpsResultModuleOption[]>(
  (options, group) => {
    options.push(...group.modules);
    return options;
  },
  [],
);
const FPS_RESULT_DEFAULT_MODULES: string[] = FPS_RESULT_MODULE_OPTIONS.map(([id]) => id);
function ResultMetric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-white/[0.07] bg-black/20 p-3.5"><div className="text-[10px] text-white/40">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums text-white">{value}</div></div>;
}

type ResultMetricItem = { id: string; label: string; min: number; average: number; max: number; unit: string };
function ResultMetricStats({ items }: { items: ResultMetricItem[] }) {
  if (!items.length) return null;
  const format = (value: number, unit: string) => `${value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}${unit}`;
  return <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
    {items.map((item) => <div key={item.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
      <div className="mb-2 truncate text-[10px] font-semibold text-white/65" title={item.label}>{item.label}</div>
      <div className="grid grid-cols-3 gap-2">
        <div><div className="text-[9px] text-white/35">Minimum</div><div className="mt-0.5 text-xs font-semibold tabular-nums text-white">{format(item.min, item.unit)}</div></div>
        <div><div className="text-[9px] text-white/35">Moyenne</div><div className="mt-0.5 text-xs font-semibold tabular-nums text-sky-100">{format(item.average, item.unit)}</div></div>
        <div><div className="text-[9px] text-white/35">Maximum</div><div className="mt-0.5 text-xs font-semibold tabular-nums text-white">{format(item.max, item.unit)}</div></div>
      </div>
    </div>)}
  </div>;
}

function TelemetryTimelineCharts({ items }: { items: { id: string; label: string; unit: string; points: { elapsed_ms: number; value: number }[] }[] }) {
  const usable = items.filter((item) => item.points.length >= 2);
  if (!usable.length) return null;
  return <div className="grid gap-3 lg:grid-cols-2">
    {usable.map((item, index) => {
      const points = item.points.filter((point) => Number.isFinite(point.elapsed_ms) && Number.isFinite(point.value));
      if (points.length < 2) return null;
      const minTime = Math.min(...points.map((point) => point.elapsed_ms));
      const maxTime = Math.max(...points.map((point) => point.elapsed_ms));
      const minValue = Math.min(...points.map((point) => point.value));
      const maxValue = Math.max(...points.map((point) => point.value));
      const range = Math.max(0.001, maxValue - minValue);
      const polyline = points.map((point) => { const x = 8 + ((point.elapsed_ms - minTime) / Math.max(1, maxTime - minTime)) * 684; const y = 104 - ((point.value - minValue) / range) * 88; return x.toFixed(1) + "," + y.toFixed(1); }).join(" ");
      const color = FPS_CHART_COLORS[index % FPS_CHART_COLORS.length];
      return <div key={item.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
        <div className="mb-1 flex items-center justify-between gap-2 text-[10px]"><span className="font-semibold text-white/75">{item.label}</span><span className="text-white/35">{points.length} points · {item.unit}</span></div>
        <svg viewBox="0 0 700 132" className="h-32 w-full" role="img" aria-label={item.label + " au fil du temps"}>
          {[0, 1, 2].map((tick) => <line key={tick} x1="8" x2="692" y1={16 + tick * 44} y2={16 + tick * 44} stroke="rgba(255,255,255,0.10)" strokeDasharray="3 5" />)}
          <polyline points={polyline} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <text x="8" y="126" fill="rgba(255,255,255,0.35)" fontSize="9">0:00</text><text x="692" y="126" textAnchor="end" fill="rgba(255,255,255,0.35)" fontSize="9">{formatChartTime(maxTime / 1000)}</text>
          <text x="8" y="11" fill="rgba(255,255,255,0.35)" fontSize="9">{maxValue.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}{item.unit}</text><text x="692" y="11" textAnchor="end" fill="rgba(255,255,255,0.35)" fontSize="9">{minValue.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}{item.unit}</text>
        </svg>
      </div>;
    })}
  </div>;
}
function FpsTimelineChart({
  series,
  metric,
}: {
  series: FpsChartSeries[];
  metric: "fps" | "frametime";
}) {
  const usable = series
    .map((item) => {
      const frameTimesMs = item.frameTimesMs.filter((value) => Number.isFinite(value) && value > 0);
      const elapsedPerPointMs = item.elapsedPerPointMs.length === frameTimesMs.length
        && item.elapsedPerPointMs.every((value) => Number.isFinite(value) && value > 0)
        ? item.elapsedPerPointMs
        : frameTimesMs.map(() => (item.durationSecs * 1000) / Math.max(1, frameTimesMs.length));
      return {
        ...item,
        frameTimesMs,
        elapsedPerPointMs,
        values: frameTimesMs.map((value) => metric === "fps" ? 1000 / value : value),
        durationMs: elapsedPerPointMs.reduce((sum, value) => sum + value, 0),
      };
    })
    .filter((item) => item.values.length >= 2 && item.durationMs > 0);

  if (usable.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-white/35">
        Sélectionne une session enregistrée pour afficher son graphique.
      </div>
    );
  }

  const maxObserved = Math.max(...usable.flatMap((item) => item.values));
  const axisMax = metric === "fps"
    ? Math.max(60, Math.ceil(maxObserved / 30) * 30)
    : Math.max(10, Math.ceil(maxObserved / 5) * 5);
  const left = 44;
  const right = 748;
  const top = 12;
  const bottom = 126;
  const width = right - left;
  const height = bottom - top;
  const durationMs = Math.max(1, ...usable.map((item) => item.durationMs));
  const timeTicks = [0, 1, 2, 3].map((tick) => ({
    x: left + (tick / 3) * width,
    label: formatChartTime(durationMs * tick / 3 / 1000),
  }));

  return (
    <div className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <span className="font-semibold text-white/75">
          {metric === "fps" ? "FPS au fil du temps" : "Frametime au fil du temps"}
        </span>
        <span className="text-white/40">
          {usable.length} preset{usable.length > 1 ? "s" : ""} · {usable.reduce((sum, item) => sum + item.values.length, 0).toLocaleString()} points
        </span>
      </div>
      <svg
        viewBox="0 0 760 166"
        className="h-44 w-full"
        role="img"
        aria-label={metric === "fps" ? "Comparaison des FPS au fil du temps" : "Comparaison des frametimes au fil du temps"}
      >
        {[0, 1, 2, 3].map((tick) => {
          const y = top + (tick / 3) * height;
          const value = axisMax * (1 - tick / 3);
          return (
            <g key={tick}>
              <line x1={left} x2={right} y1={y} y2={y} stroke="rgba(255,255,255,0.10)" strokeDasharray="3 5" />
              <text x="36" y={y + 3.5} textAnchor="end" fill="rgba(255,255,255,0.38)" fontSize="9">
                {Math.round(value)}
              </text>
            </g>
          );
        })}
        {usable.map((item, index) => {
          const color = FPS_CHART_COLORS[index % FPS_CHART_COLORS.length];
          let elapsedMs = 0;
          const points = item.values.map((value, pointIndex) => {
            elapsedMs += item.elapsedPerPointMs[pointIndex];
            const x = left + (Math.min(elapsedMs, durationMs) / durationMs) * width;
            const y = bottom - (Math.min(axisMax, Math.max(0, value)) / axisMax) * height;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          }).join(" ");
          return (
            <polyline
              key={item.id}
              points={points}
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
        {timeTicks.map((tick, index) => (
          <text
            key={index}
            x={tick.x}
            y="151"
            textAnchor={index === 0 ? "start" : index === 3 ? "end" : "middle"}
            fill="rgba(255,255,255,0.38)"
            fontSize="9"
          >
            {tick.label}
          </text>
        ))}
        <text x="395" y="164" textAnchor="middle" fill="rgba(255,255,255,0.28)" fontSize="8">Temps écoulé</text>
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {usable.map((item, index) => (
          <div key={item.id} className="flex items-center gap-1.5 text-[9px] text-white/55">
            <span className="h-1.5 w-3 rounded-full" style={{ backgroundColor: FPS_CHART_COLORS[index % FPS_CHART_COLORS.length] }} />
            {item.label}
          </div>
        ))}
      </div>
    </div>
  );
}

export function FpsBenchmarkPanel({ games, overlaySettings, showOverlayControls = true, scope = "defaults", onOpenPerformanceSettings }: { games: Game[]; overlaySettings?: ReactNode; showOverlayControls?: boolean; scope?: "defaults" | "game"; onOpenPerformanceSettings?: () => void }) {
  const { pick } = useI18n();
  const [gameId, setGameId] = useState(games[0]?.id ?? "");
  const [mode, setMode] = useState<FpsRecordingConfig["mode"]>("full_session");
  const [startHotkey, setStartHotkey] = useState("CTRL+SHIFT+F9");
  const [stopHotkey, setStopHotkey] = useState("CTRL+SHIFT+F10");
  const [presetName, setPresetName] = useState("");
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [fpsOverlayVisible, setFpsOverlayVisible] = useState(false);
  const [fpsOverlayBusy, setFpsOverlayBusy] = useState(false);
  const [chartMetric, setChartMetric] = useState<"fps" | "frametime">("fps");
  const [armed, setArmed] = useState(false);
  const [waitForExit, setWaitForExit] = useState(false);
  const [environment, setEnvironment] = useState<FpsBenchmarkEnvironment | null>(null);
  const [active, setActive] = useState<FpsBenchmarkActive | null>(null);
  const [records, setRecords] = useState<FpsBenchmarkRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [selectingPath, setSelectingPath] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [notice, setNotice] = useState<{ kind: "success" | "error" | "info"; message: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [gameOverrides, setGameOverrides] = useLocalPref<Record<string, Partial<FpsRecordingConfig>>>("fps-benchmark-game-overrides", {});
  const [benchmarkDefaults, setBenchmarkDefaults] = useLocalPref<Partial<FpsRecordingConfig> | null>("fps-benchmark-defaults", null);
  const [resultModules, setResultModules] = useLocalPref<string[]>("fps-benchmark-results-modules", [...FPS_RESULT_DEFAULT_MODULES]);
  const toggleResultModule = (moduleId: string) => setResultModules(resultModules.includes(moduleId) ? resultModules.filter((id) => id !== moduleId) : [...resultModules, moduleId]);

  const isGameOverride = scope === "game" && games.length === 1;
  const overrideGameId = isGameOverride ? games[0].id : "";
  const hasGameOverride = Boolean(overrideGameId && gameOverrides[overrideGameId]);

  const firstGameId = games[0]?.id ?? "";
  const selectedGame = games.find((game) => game.id === gameId) ?? null;
  const history = useMemo(
    () => records.filter((record) => record.phase === "session").sort((a, b) => b.created_at_ms - a.created_at_ms),
    [records],
  );
  const latest = history[0] ?? null;
  const selectedRecord = history.find((record) => record.id === selectedRecordId) ?? null;
  const displayedRecord = selectedRecord ?? latest;
  const compareRecords = useMemo(
    () => selectedCompareIds
      .map((id) => history.find((record) => record.id === id))
      .filter((record): record is FpsBenchmarkRecord => !!record),
    [history, selectedCompareIds],
  );
  const baselineRecord = compareRecords[0] ?? null;
  const chartSeries: FpsChartSeries[] = active
    ? [{
        id: active.id,
        label: active.preset_name || presetName || "Session en cours",
        frameTimesMs: active.live_frame_times_ms,
        elapsedPerPointMs: active.live_frame_time_bucket_durations_ms,
        durationSecs: Math.max(1, Math.floor((now - active.started_at_ms) / 1000)),
      }]
    : (compareRecords.length > 0 ? compareRecords : displayedRecord ? [displayedRecord] : []).map((record) => ({
        id: record.id,
        label: record.preset_name || "Preset non renseigné",
        frameTimesMs: record.frame_times_ms,
        elapsedPerPointMs: record.frame_time_bucket_durations_ms,
        durationSecs: record.duration_secs,
      }));
  const liveHardwareTelemetry = active?.live_hardware_telemetry ?? displayedRecord?.hardware_telemetry ?? null;
  const resultMetricItems: ResultMetricItem[] = displayedRecord ? FPS_RESULT_MODULE_OPTIONS
    .filter(([id]) => resultModules.includes(id))
    .flatMap(([id, label]) => {
      if (id.startsWith("hw_")) {
        const hw = displayedRecord.hardware_telemetry;
        const gpu = hw?.gpus[0];
        const metric = id === "hw_cpu_usage" ? hw?.cpu_usage_percent
          : id === "hw_cpu_frequency" ? hw?.cpu_frequency_mhz
          : id === "hw_cpu_temperature" ? hw?.cpu_temperature_celsius
          : id === "hw_ram_used" ? hw?.ram_used_bytes
          : id === "hw_gpu_usage" ? gpu?.usage_percent
          : id === "hw_gpu_temperature" ? gpu?.temperature_celsius
          : id === "hw_gpu_power" ? gpu?.power_watts
          : id === "hw_gpu_core_clock" ? gpu?.core_clock_mhz
          : id === "hw_gpu_memory_clock" ? gpu?.memory_clock_mhz
          : id === "hw_gpu_vram" ? gpu?.memory_used_bytes
          : gpu?.fan_percent;
        if (!metric) return [];
        const unit = id === "hw_ram_used" || id === "hw_gpu_vram" ? "GB"
          : id.includes("temperature") ? "°C"
          : id.includes("frequency") || id.includes("clock") ? "MHz"
          : id.includes("usage") || id.includes("fan") ? "%"
          : id.includes("power") ? "W" : "%";
        const factor = unit === "GB" ? 1024 ** 3 : 1;
        return [{ id, label, min: metric.min / factor, average: metric.average / factor, max: metric.max / factor, unit }];
      }
      const metric = displayedRecord.presentmon_metrics?.find((item) => item.name.toLowerCase() === id.toLowerCase());
      return metric ? [{ id, label, min: metric.min, average: metric.mean, max: metric.max, unit: "ms" }] : [];
    }) : [];

  const telemetryChartItems = displayedRecord ? resultModules.flatMap((id) => {
    const mapping: Record<string, { source: string; unit: string }> = {
      hw_cpu_usage: { source: "cpu_usage_percent", unit: "%" }, hw_cpu_frequency: { source: "cpu_frequency_mhz", unit: "MHz" },
      hw_cpu_temperature: { source: "cpu_temperature_celsius", unit: "°C" }, hw_ram_used: { source: "ram_used_bytes", unit: "GB" },
      hw_gpu_usage: { source: "gpu_usage_percent", unit: "%" }, hw_gpu_temperature: { source: "gpu_temperature_celsius", unit: "°C" },
      hw_gpu_power: { source: "gpu_power_watts", unit: "W" }, hw_gpu_core_clock: { source: "gpu_core_clock_mhz", unit: "MHz" },
      hw_gpu_memory_clock: { source: "gpu_memory_clock_mhz", unit: "MHz" }, hw_gpu_vram: { source: "gpu_memory_used_bytes", unit: "GB" }, hw_gpu_fan: { source: "gpu_fan_percent", unit: "%" },
    };
    const hardware = mapping[id];
    const series = hardware ? displayedRecord.telemetry_series?.find((item) => item.name === hardware.source) : displayedRecord.telemetry_series?.find((item) => item.name.toLowerCase() === id.toLowerCase());
    if (!series) return [];
    const divisor = id === "hw_ram_used" || id === "hw_gpu_vram" ? 1024 ** 3 : 1;
    const label = FPS_RESULT_MODULE_OPTIONS.find(([moduleId]) => moduleId === id)?.[1] ?? id;
    return [{ id, label, unit: hardware?.unit ?? "ms", points: series.points.map((point) => ({ elapsed_ms: point.elapsed_ms, value: point.value / divisor })) }];
  }) : [];
  const isSessionActive = active?.phase === "session";
  const isTemporaryOverlayActive = active?.phase === "overlay";
  const elapsedSecs = isSessionActive ? Math.max(0, Math.floor((now - active.started_at_ms) / 1000)) : 0;

  const refreshHistory = async (id = gameId) => {
    if (!id) {
      setRecords([]);
      return;
    }
    const result = await api.getFpsBenchmarkHistory(id);
    setRecords(result);
  };

  useEffect(() => {
    let alive = true;
    void api.isFpsStatsOverlayVisible()
      .then((visible) => { if (alive) setFpsOverlayVisible(visible); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.getFpsBenchmarkEnvironment(),
      api.getFpsRecordingConfig(),
      api.getFpsBenchmarkStatus(),
    ])
      .then(async ([env, config, status]) => {
        if (!alive) return;
        setEnvironment(env);
        const defaults = benchmarkDefaults ?? config;
        if (!benchmarkDefaults) setBenchmarkDefaults({ mode: config.mode, start_hotkey: config.start_hotkey, stop_hotkey: config.stop_hotkey, preset_name: config.preset_name ?? "" });
        const override = isGameOverride ? gameOverrides[games[0].id] : undefined;
        setGameId(isGameOverride ? games[0].id : (config.game_id || games[0]?.id || ""));
        setMode(override?.mode ?? defaults.mode ?? config.mode ?? "full_session");
        setStartHotkey(override?.start_hotkey ?? defaults.start_hotkey ?? config.start_hotkey ?? "CTRL+SHIFT+F9");
        setStopHotkey(override?.stop_hotkey ?? defaults.stop_hotkey ?? config.stop_hotkey ?? "CTRL+SHIFT+F10");
        setPresetName(override?.preset_name ?? defaults.preset_name ?? "");
        setArmed(config.armed);
        setWaitForExit(config.wait_for_exit);
        setActive(status ?? null);
        const history = await api.getFpsBenchmarkHistory(config.game_id || games[0]?.id || "");
        if (alive) setRecords(history);
      })
      .catch((error) => {
        if (alive) setNotice({ kind: "error", message: String(error) });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [firstGameId, isGameOverride, gameOverrides, benchmarkDefaults]);

  useEffect(() => {
    setSelectedRecordId(null);
    if (!gameId) return;
    let alive = true;
    void refreshHistory(gameId).catch((error) => {
      if (alive) setNotice({ kind: "error", message: String(error) });
    });
    return () => { alive = false; };
  }, [gameId]);

  useEffect(() => {
    let alive = true;
    let unlistenError: (() => void) | undefined;
    void listen<string>("fps-recording-error", (event) => {
      if (alive) setNotice({ kind: "error", message: event.payload });
    }).then((unlisten) => {
      if (alive) unlistenError = unlisten;
      else unlisten();
    });
    return () => {
      alive = false;
      unlistenError?.();
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const poll = window.setInterval(() => {
      void Promise.all([
        api.getFpsBenchmarkStatus(),
        api.getFpsRecordingConfig(),
        api.isFpsStatsOverlayVisible(),
      ])
        .then(([status, config, overlayVisible]) => {
          setActive(status ?? null);
          setFpsOverlayVisible(overlayVisible);
          setArmed(config.armed);
          setWaitForExit(config.wait_for_exit);
          if (!status) void refreshHistory().catch(() => {});
        })
        .catch((error) => setNotice({ kind: "error", message: String(error) }));
    }, 2500);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(poll);
    };
  }, [gameId]);

  const persistConfig = async (nextArmed: boolean) => {
    if (!gameId) {
      setNotice({ kind: "error", message: "Sélectionne un jeu dans ta bibliothèque." });
      return;
    }
    setSaving(true);
    setNotice(null);
    const preferenceValues = { mode, start_hotkey: startHotkey, stop_hotkey: stopHotkey, preset_name: presetName.trim() };
    if (isGameOverride) {
      setGameOverrides({
        ...gameOverrides,
        [gameId]: { mode, start_hotkey: startHotkey, stop_hotkey: stopHotkey, preset_name: presetName.trim() },
      });
    }
    if (!isGameOverride) setBenchmarkDefaults(preferenceValues);
    const config: FpsRecordingConfig = {
      game_id: gameId,
      mode,
      start_hotkey: startHotkey,
      stop_hotkey: stopHotkey,
      preset_name: presetName.trim(),
      armed: nextArmed,
      wait_for_exit: false,
    };
    try {
      const saved = await api.saveFpsRecordingConfig(config);
      setArmed(saved.armed);
      setWaitForExit(saved.wait_for_exit);
      setPresetName(saved.preset_name ?? "");
      setNotice({
        kind: "success",
        message: nextArmed
          ? mode === "full_session"
            ? `Kami enregistrera automatiquement la prochaine session de ${selectedGame?.name ?? "ce jeu"} avec le preset « ${saved.preset_name || "non renseigné"} » dès son lancement.`
            : `Raccourcis armés pour ${selectedGame?.name ?? "ce jeu"} avec le preset « ${saved.preset_name || "non renseigné"} ».`
          : "L'enregistrement de la prochaine session a été désarmé.",
      });
    } catch (error) {
      setNotice({ kind: "error", message: String(error) });
    } finally {
      setSaving(false);
    }
  };

  const toggleFpsOverlay = async () => {
    setFpsOverlayBusy(true);
    try {
      const visible = await api.toggleFpsStatsOverlay();
      setFpsOverlayVisible(visible);
      setNotice({
        kind: "success",
        message: visible
          ? "Overlay FPS affiché au-dessus du jeu. Raccourcis la fenêtre Kami sans le fermer."
          : "Overlay FPS masqué.",
      });
    } catch (error) {
      setNotice({ kind: "error", message: String(error) });
    } finally {
      setFpsOverlayBusy(false);
    }
  };

  const install = async () => {
    setInstalling(true);
    setNotice(null);
    try {
      const result = await api.installFpsBenchmarkTool();
      setEnvironment(await api.getFpsBenchmarkEnvironment());
      setNotice({ kind: "success", message: result });
    } catch (error) {
      setNotice({ kind: "error", message: String(error) });
    } finally {
      setInstalling(false);
    }
  };

  const chooseExecutable = async () => {
    const selectedPath = await open({
      multiple: false,
      title: pick("Sélectionner l'exécutable PresentMon", "Select the PresentMon executable"),
      filters: [{ name: "PresentMon", extensions: ["exe"] }],
    });
    if (typeof selectedPath !== "string" || !selectedPath) return;
    setSelectingPath(true);
    setNotice(null);
    try {
      const next = await api.setFpsBenchmarkToolPath(selectedPath);
      setEnvironment(next);
      setNotice({ kind: "success", message: `PresentMon configuré : ${next.presentmon_path ?? selectedPath}` });
    } catch (error) {
      setNotice({ kind: "error", message: String(error) });
    } finally {
      setSelectingPath(false);
    }
  };

  const stopRecording = async () => {
    setStopping(true);
    setNotice(null);
    try {
      const record = await api.stopFpsSessionRecording();
      setActive(null);
      await refreshHistory();
      setNotice(record
        ? { kind: "success", message: `Session enregistrée · ${formatDuration(record.duration_secs)} · ${record.sample_count.toLocaleString()} frames.` }
        : { kind: "info", message: "Aucune session FPS active." });
    } catch (error) {
      setNotice({ kind: "error", message: String(error) });
      setActive(await api.getFpsBenchmarkStatus().catch(() => null));
      await refreshHistory().catch(() => {});
    } finally {
      setStopping(false);
    }
  };

  const toggleCompareRecord = (recordId: string) => {
    if (selectedCompareIds.includes(recordId)) {
      setSelectedCompareIds((current) => current.filter((id) => id !== recordId));
      return;
    }
    if (selectedCompareIds.length >= 5) {
      setNotice({ kind: "info", message: "Tu peux comparer jusqu'à cinq presets à la fois." });
      return;
    }
    setSelectedCompareIds((current) => [...current, recordId]);
  };

  const deleteRecord = async (record: FpsBenchmarkRecord) => {
    if (!window.confirm("Supprimer définitivement cet enregistrement FPS ?")) return;
    try {
      await api.deleteFpsBenchmarkRecord(record.id);
      if (selectedRecordId === record.id) setSelectedRecordId(null);
      await refreshHistory();
    } catch (error) {
      setNotice({ kind: "error", message: String(error) });
    }
  };

  const exportRecord = async (record: FpsBenchmarkRecord) => {
    const safeGameName = (record.game_name || "FPS").replace(/[<>:"\/\\|?*]/g, "_").trim();
    const timestamp = new Date(record.created_at_ms).toISOString().replace(/[:.]/g, "-");
    const outputPath = await save({
      defaultPath: `${safeGameName}_${timestamp}.csv`,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!outputPath) return;
    setExportingId(record.id);
    setNotice(null);
    try {
      const result = await api.exportFpsBenchmarkCsv(record.id, outputPath);
      setNotice({ kind: "success", message: result });
    } catch (error) {
      setNotice({ kind: "error", message: String(error) });
    } finally {
      setExportingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-40 items-center justify-center text-sm text-white/45">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />Chargement de l'enregistrement FPS…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Gauge className="h-4 w-4 text-sky-200" />
            FPS Benchmark
            <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-white/45">Sessions</span>
          </div>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-white/50">
            Compare tes presets avec les FPS moyens, minimums et maximums, les 1% et 0,1% lows, le frametime moyen et P99, ainsi que les courbes FPS et frametime. Les résultats restent stockés localement, par jeu.
          </p>
          <p className="mt-1 text-[10px] text-white/30">PresentMon · © Intel Corporation 2017–2024 · Licence MIT</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold " + (environment?.presentmon_installed ? "border-emerald-300/15 bg-emerald-300/[0.05] text-emerald-200" : "border-amber-300/15 bg-amber-300/[0.05] text-amber-200")}>
            <span className={"h-1.5 w-1.5 rounded-full " + (environment?.presentmon_installed ? "bg-emerald-300" : "bg-amber-300")} />
            {environment?.presentmon_version ?? "PresentMon non configuré"}
          </span>
        </div>
      </div>
        {!environment?.supported ? (
          <div className="rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-4 text-xs leading-relaxed text-white/60">
          <div className="mb-1 flex items-center gap-2 font-semibold text-white"><Monitor className="h-4 w-4" />Windows uniquement</div>
          {environment?.message ?? "La capture native des frametimes est actuellement disponible uniquement sur Windows."}
        </div>
        ) : isGameOverride && !environment?.presentmon_installed ? (
          <div className="rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-3.5">
            <div className="text-xs font-semibold text-white">PresentMon n’est pas installé</div>
            <p className="mt-1 text-[11px] leading-relaxed text-white/50">Pour enregistrer les performances de ce jeu, installe PresentMon depuis Paramètres → Performance.</p>
            <button type="button" onClick={onOpenPerformanceSettings} className="mt-3 text-[11px] font-semibold text-sky-200 underline underline-offset-4 hover:text-sky-100">Ouvrir Paramètres → Performance → Installer PresentMon</button>
          </div>
        ) : !isGameOverride ? (
          <div id="fps-presentmon-installation-target" className="rounded-xl border border-white/[0.08] bg-black/20 p-3.5 transition-all duration-500">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-white"><Download className="h-3.5 w-3.5 text-white/60" />Installation de PresentMon</div>
              <span className="text-[10px] text-white/35">{environment?.presentmon_installed ? "Exécutable vérifié" : "Installation requise"}</span>
            </div>
            <div className="break-all rounded-lg border border-white/[0.06] bg-white/[0.035] px-3 py-2 text-[10px] text-white/50">{environment?.presentmon_path ?? "Aucun chemin sélectionné"}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void install()} disabled={installing || selectingPath} className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3.5 text-[10px] font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50">
                {installing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {installing ? "Installation…" : environment?.presentmon_installed ? "Réinstaller / réparer" : "Installer automatiquement"}
              </button>
              <button type="button" onClick={() => void chooseExecutable()} disabled={selectingPath || installing} className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.045] px-3.5 text-[10px] font-semibold text-white/75 transition hover:bg-white/[0.09] disabled:opacity-50">
                {selectingPath ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
                Choisir le chemin manuellement
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {showOverlayControls && (
      <section className="flex flex-col gap-4 rounded-2xl border border-sky-200/15 bg-sky-200/[0.025] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Monitor className="h-4 w-4 text-sky-200" />
              Overlay FPS
            </div>
            <p className="mt-1 text-xs leading-relaxed text-white/45">
              Contrôle son affichage et personnalise les statistiques visibles en jeu.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void toggleFpsOverlay()}
            disabled={fpsOverlayBusy}
            aria-pressed={fpsOverlayVisible}
            className={"inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-[10px] font-semibold transition disabled:opacity-50 " + (fpsOverlayVisible ? "border-sky-200/25 bg-sky-200/10 text-sky-100" : "border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/[0.08] hover:text-white")}
            title="Afficher les statistiques FPS par-dessus le jeu"
          >
            {fpsOverlayBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Monitor className="h-3 w-3" />}
            {fpsOverlayVisible ? "Masquer l’overlay" : "Afficher l’overlay"}
          </button>
        </div>
        {overlaySettings}
      </section>
      )}

      {environment?.supported && environment?.presentmon_installed && (
        <>
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 sm:p-5">
            <details open={!isGameOverride} className="group">
              {isGameOverride && (
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                <div className="min-w-0">
                  <div className="text-xs font-semibold uppercase tracking-[0.12em] text-white/65">{isGameOverride ? "Enregistrement benchmark — réglages du jeu" : "Enregistrement benchmark — valeurs par défaut"}</div>
                  <p className="mt-1 text-[11px] text-white/40">Configuration, raccourcis et contrôle des sessions FPS.</p>
                  <p className="mt-1 text-[10px] font-medium text-white/45">
                    {isSessionActive ? "Enregistrement en cours" : isTemporaryOverlayActive ? "Overlay temporaire en cours" : armed ? "Prêt pour la prochaine session" : "Aucun enregistrement actif"}
                  </p>
                </div>
                <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/55 transition group-open:rotate-180">
                  <ChevronDown className="h-4 w-4" />
                </span>
              </summary>
              )}
              {!isGameOverride && (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-[10px] text-white/40">Ces réglages servent de base aux jeux sans personnalisation.</span>
                  <button type="button" onClick={() => setBenchmarkDefaults({
                    mode, start_hotkey: startHotkey, stop_hotkey: stopHotkey, preset_name: presetName.trim(),
                  })} className="rounded-lg border border-sky-200/20 bg-sky-200/[0.06] px-2.5 py-1.5 text-[10px] font-semibold text-sky-100 transition hover:bg-sky-200/[0.12]">Enregistrer les valeurs par défaut</button>
                </div>
              )}
              {isGameOverride && (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-[10px] text-white/40">{hasGameOverride ? "Personnalisation enregistrée pour ce jeu" : "Hérite des valeurs par défaut"}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setGameOverrides({
                      ...gameOverrides,
                      [overrideGameId]: { mode, start_hotkey: startHotkey, stop_hotkey: stopHotkey, preset_name: presetName.trim() },
                    })} className="rounded-lg border border-sky-200/20 bg-sky-200/[0.06] px-2.5 py-1.5 text-[10px] font-semibold text-sky-100 transition hover:bg-sky-200/[0.12]">Enregistrer les réglages du jeu</button>
                    {hasGameOverride && (
                      <button type="button" onClick={() => {
                        const next = { ...gameOverrides };
                        delete next[overrideGameId];
                        setGameOverrides(next);
                        void api.getFpsRecordingConfig().then((config) => {
                          const defaults = benchmarkDefaults ?? config;
                          setMode(defaults.mode ?? config.mode);
                          setStartHotkey(defaults.start_hotkey ?? config.start_hotkey);
                          setStopHotkey(defaults.stop_hotkey ?? config.stop_hotkey);
                          setPresetName(defaults.preset_name ?? config.preset_name ?? "");
                        }).catch((error) => setNotice({ kind: "error", message: String(error) }));
                      }} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] font-semibold text-white/60 transition hover:bg-white/[0.06]">Réinitialiser sur les valeurs par défaut</button>
                    )}
                  </div>
                </div>
              )}
              <div className="mt-4 flex flex-col gap-4">

            <div className="grid gap-3 md:grid-cols-2">
                <label className="min-w-0 text-[11px] font-medium text-white/50">
                  Jeu à enregistrer
                  <select value={gameId} onChange={(event) => setGameId(event.target.value)} disabled={armed || (!!active && !isTemporaryOverlayActive)} className="mt-2 h-10 w-full rounded-xl border border-white/10 bg-zinc-950/80 px-3 text-xs text-white outline-none disabled:opacity-60">
                    {games.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}
                  </select>
                </label>
                <div className="min-w-0">
                  <div className="mb-2 text-[11px] font-medium text-white/50">Mode d'enregistrement</div>
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.07] bg-black/20 p-1">
                    <button type="button" onClick={() => setMode("full_session")} disabled={armed || (!!active && !isTemporaryOverlayActive)} aria-pressed={mode === "full_session"} className={"rounded-lg px-2 py-2.5 text-[10px] font-semibold transition disabled:opacity-50 " + (mode === "full_session" ? "bg-white text-zinc-950" : "text-white/55 hover:text-white")}>Session complète</button>
                    <button type="button" onClick={() => setMode("hotkeys")} disabled={armed || (!!active && !isTemporaryOverlayActive)} aria-pressed={mode === "hotkeys"} className={"rounded-lg px-2 py-2.5 text-[10px] font-semibold transition disabled:opacity-50 " + (mode === "hotkeys" ? "bg-white text-zinc-950" : "text-white/55 hover:text-white")}>Début / fin</button>
                  </div>
                </div>
              </div>

              <label className="block text-[11px] font-medium text-white/50">
                Preset graphique utilisé
                <input
                  value={presetName}
                  onChange={(event) => setPresetName(event.target.value)}
                  disabled={armed || (!!active && !isTemporaryOverlayActive)}
                  maxLength={48}
                  placeholder="Low, Medium, High, Ultra, Ray Tracing…"
                  className="mt-2 h-10 w-full rounded-xl border border-white/10 bg-zinc-950/80 px-3 text-xs text-white outline-none placeholder:text-white/25 disabled:opacity-60"
                />
                <span className="mt-1 block text-[10px] font-normal text-white/30">
                  Nomme le réglage avant d'armer la capture. Tu pourras ensuite comparer les sessions de ce jeu.
                </span>
              </label>
            <div className="pt-1 text-[11px] font-semibold text-white/50">Mode et démarrage</div>
            {mode === "full_session" ? (
                <div className="rounded-xl border border-white/[0.07] bg-black/20 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <Activity className="mt-0.5 h-4 w-4 flex-none text-sky-200" />
                    <div className="text-xs leading-relaxed text-white/60">
                      <div className="font-semibold text-white">Du lancement à la fermeture du jeu</div>
                      Kami démarre la capture automatiquement lorsque le jeu sélectionné démarre et enregistre la session à sa fermeture.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  <HotkeyField label="Début de l'enregistrement" value={startHotkey} onChange={setStartHotkey} />
                  <HotkeyField label="Fin et sauvegarde" value={stopHotkey} onChange={setStopHotkey} />
                  <p className="sm:col-span-2 text-[10px] leading-relaxed text-white/35">
                    Lance le jeu, appuie sur le raccourci de début au moment voulu, puis sur celui de fin. La session sera sauvegardée automatiquement.
                  </p>
                </div>
              )}
            <div className="pt-1 text-[11px] font-semibold text-white/50">État de l’enregistrement</div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.035] p-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {armed ? <span className="h-2 w-2 flex-none animate-pulse rounded-full bg-sky-300" /> : <span className="h-2 w-2 flex-none rounded-full bg-white/25" />}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">
                      {isSessionActive ? "Enregistrement en cours" : isTemporaryOverlayActive ? "Overlay temporaire en cours" : armed ? "Prêt pour la prochaine session" : "Enregistrement désactivé"}
                    </div>
                    <div className="mt-0.5 text-[10px] text-white/40">
                      {isSessionActive
                        ? `${active?.game_name} · ${active?.preset_name || "Preset non renseigné"} · ${active?.process_name} · ${formatDuration(elapsedSecs)}`
                        : isTemporaryOverlayActive
                          ? `${active?.game_name} · Mesure en direct non enregistrée · suppression à la fermeture du jeu`
                          : armed
                            ? waitForExit
                              ? "En attente de la fermeture du jeu déjà ouvert"
                              : selectedGame?.name ?? "Jeu sélectionné"
                            : "Aucune session n'est actuellement enregistrée"}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isTemporaryOverlayActive ? (
                    <>
                      <span className="text-[10px] text-white/40">Aucun CSV ne sera conservé</span>
                      <button
                        type="button"
                        onClick={() => void persistConfig(true)}
                        disabled={saving || !gameId || armed}
                        className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-4 text-[10px] font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
                      >
                        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
                        {saving ? "Enregistrement…" : "Enregistrer la prochaine session"}
                      </button>
                    </>
                  ) : isSessionActive ? (
                    <button type="button" onClick={() => void stopRecording()} disabled={stopping} className="inline-flex h-9 items-center gap-2 rounded-lg bg-rose-300 px-3.5 text-[10px] font-semibold text-zinc-950 transition hover:bg-rose-200 disabled:opacity-50">
                      {stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" />}
                      Arrêter et enregistrer
                    </button>
                  ) : (
                    <button type="button" onClick={() => void persistConfig(!armed)} disabled={saving || !gameId || !!active} className={"inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[10px] font-semibold transition disabled:opacity-50 " + (armed ? "border border-white/10 bg-white/[0.06] text-white hover:bg-white/[0.11]" : "bg-white text-zinc-950 hover:bg-zinc-200")}>
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : armed ? <X className="h-3.5 w-3.5" /> : <Activity className="h-3.5 w-3.5" />}
                      {saving ? "Enregistrement…" : armed ? "Annuler" : "Enregistrer la prochaine session"}
                    </button>
                  )}
                </div>
              </div>

              </div>

      <section className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 sm:p-5">
        <div className="text-xs font-semibold uppercase tracking-[0.12em] text-white/45">Résultats et historique</div>
      {notice && (
        <div className={"flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[11px] leading-relaxed " + (notice.kind === "error" ? "border-rose-300/15 bg-rose-300/[0.05] text-rose-200" : notice.kind === "success" ? "border-emerald-300/15 bg-emerald-300/[0.05] text-emerald-200" : "border-white/10 bg-white/[0.04] text-white/65")}>
          {notice.kind === "success" ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-none" /> : <Activity className="mt-0.5 h-3.5 w-3.5 flex-none" />}
          <span className="min-w-0 break-words">{notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} className="ml-auto flex-none"><X className="h-3 w-3" /></button>
        </div>
      )}
        <details className="group rounded-xl border border-white/[0.07] bg-black/15 p-3">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <div><div className="text-[11px] font-semibold text-white">Modules disponibles</div><p className="mt-0.5 text-[10px] text-white/40">{resultModules.length} donnée(s) affichée(s) sur {FPS_RESULT_DEFAULT_MODULES.length}. Déplie pour choisir les statistiques visibles.</p></div>
            <ChevronDown className="h-4 w-4 text-white/45 transition group-open:rotate-180" />
          </summary>
          <div className="mt-3 flex flex-col gap-3">
            {FPS_RESULT_MODULE_GROUPS.map((group) => <div key={group.label}>
              <div className="mb-2 text-[9px] font-semibold uppercase tracking-wider text-white/35">{group.label}</div>
              <div className="flex flex-wrap gap-2">{group.modules.map(([id, label]) => {
                const enabled = resultModules.includes(id);
                return <button key={id} type="button" aria-pressed={enabled} onClick={() => toggleResultModule(id)} className={"rounded-lg border px-2.5 py-1.5 text-[10px] font-medium transition " + (enabled ? "border-sky-200/25 bg-sky-200/10 text-sky-100" : "border-white/10 bg-white/[0.025] text-white/45 hover:text-white")}>{enabled ? "✓ " : "+ "}{label}</button>;
              })}</div>
            </div>)}
          </div>
        </details>
        <div className="pt-1 text-[11px] font-semibold text-white/50">Mesures en direct et télémétrie</div>
        {active && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded-xl border border-sky-200/10 bg-sky-200/[0.035] p-3.5">
                    <div className="text-[10px] text-white/45">FPS moyen récent</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums text-white">{formatFps(active.live_average_fps)}</div>
                  </div>
                  <div className="rounded-xl border border-sky-200/10 bg-sky-200/[0.035] p-3.5">
                    <div className="text-[10px] text-white/45">FPS minimum récent</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums text-white">{formatFps(active.live_min_fps)}</div>
                  </div>
                  <div className="rounded-xl border border-sky-200/10 bg-sky-200/[0.035] p-3.5">
                    <div className="text-[10px] text-white/45">FPS maximum récent</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums text-white">{formatFps(active.live_max_fps)}</div>
                  </div>
                  <div className="rounded-xl border border-sky-200/10 bg-sky-200/[0.035] p-3.5">
                    <div className="text-[10px] text-white/45">1% low récent</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums text-white">{formatFps(active.live_one_percent_low_fps)}</div>
                  </div>
                  <div className="rounded-xl border border-sky-200/10 bg-sky-200/[0.035] p-3.5">
                    <div className="text-[10px] text-white/45">0,1% low récent</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums text-white">{formatFps(active.live_one_tenth_percent_low_fps)}</div>
                  </div>
                  <div className="rounded-xl border border-sky-200/10 bg-sky-200/[0.035] p-3.5">
                    <div className="text-[10px] text-white/45">Frames analysées · fenêtre récente</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums text-white">{active.live_sample_count.toLocaleString()}</div>
                  </div>
                </div>
              )}

              {liveHardwareTelemetry && (
                <div className="rounded-xl border border-white/[0.07] bg-black/20 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold text-white">Télémétrie matérielle</div>
                    <div className="text-[9px] text-white/35">
                      {liveHardwareTelemetry.sample_count} échantillon(s) · 1 s
                      {liveHardwareTelemetry.providers.length > 0
                        ? ` · ${liveHardwareTelemetry.providers.join(", ")}`
                        : " · CPU / mémoire système"}
                    </div>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-lg border border-white/[0.06] bg-white/[0.025] p-3">
                      <div className="text-[9px] text-white/40">Utilisation CPU moyenne</div>
                      <div className="mt-1 text-lg font-semibold tabular-nums text-white">
                        {formatHardwareMetric(liveHardwareTelemetry.cpu_usage_percent?.average, 1, "%")}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.06] bg-white/[0.025] p-3">
                      <div className="text-[9px] text-white/40">Fréquence CPU moyenne</div>
                      <div className="mt-1 text-lg font-semibold tabular-nums text-white">
                        {formatHardwareMetric(liveHardwareTelemetry.cpu_frequency_mhz?.average, 0, " MHz")}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.06] bg-white/[0.025] p-3">
                      <div className="text-[9px] text-white/40">RAM utilisée / totale</div>
                      <div className="mt-1 text-lg font-semibold tabular-nums text-white">
                        {formatHardwareGb(liveHardwareTelemetry.ram_used_bytes?.average)}
                        <span className="text-xs font-normal text-white/35"> / {formatHardwareGb(liveHardwareTelemetry.ram_total_bytes)}</span>
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.06] bg-white/[0.025] p-3">
                      <div className="text-[9px] text-white/40">Température CPU moyenne</div>
                      <div className="mt-1 text-lg font-semibold tabular-nums text-white">
                        {formatHardwareMetric(liveHardwareTelemetry.cpu_temperature_celsius?.average, 1, " °C")}
                      </div>
                    </div>
                  </div>
                  {liveHardwareTelemetry.gpus.length > 0 ? (
                    <div className="mt-3 grid gap-2 lg:grid-cols-2">
                      {liveHardwareTelemetry.gpus.map((gpu) => (
                        <div key={gpu.index} className="rounded-lg border border-sky-200/10 bg-sky-200/[0.025] p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-[10px] font-semibold text-white/85">
                              GPU {gpu.index} · {gpu.name || "Carte graphique"}
                            </div>
                            <div className="text-[9px] text-white/35">{gpu.provider || "Capteur GPU"}</div>
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-3">
                            <div>
                              <div className="text-[9px] text-white/35">Charge</div>
                              <div className="text-xs font-semibold tabular-nums text-white">{formatHardwareMetric(gpu.usage_percent?.average, 1, "%")}</div>
                            </div>
                            <div>
                              <div className="text-[9px] text-white/35">Température</div>
                              <div className="text-xs font-semibold tabular-nums text-white">{formatHardwareMetric(gpu.temperature_celsius?.average, 1, " °C")}</div>
                            </div>
                            <div>
                              <div className="text-[9px] text-white/35">Puissance</div>
                              <div className="text-xs font-semibold tabular-nums text-white">{formatHardwareMetric(gpu.power_watts?.average, 1, " W")}</div>
                            </div>
                            <div>
                              <div className="text-[9px] text-white/35">Fréquence GPU</div>
                              <div className="text-xs font-semibold tabular-nums text-white">{formatHardwareMetric(gpu.core_clock_mhz?.average, 0, " MHz")}</div>
                            </div>
                            <div>
                              <div className="text-[9px] text-white/35">Fréquence mémoire</div>
                              <div className="text-xs font-semibold tabular-nums text-white">{formatHardwareMetric(gpu.memory_clock_mhz?.average, 0, " MHz")}</div>
                            </div>
                            <div>
                              <div className="text-[9px] text-white/35">VRAM utilisée / totale</div>
                              <div className="text-xs font-semibold tabular-nums text-white">
                                {formatHardwareGb(gpu.memory_used_bytes?.average)}
                                <span className="font-normal text-white/35"> / {formatHardwareGb(gpu.memory_total_bytes)}</span>
                              </div>
                            </div>
                            <div>
                              <div className="text-[9px] text-white/35">Ventilateur</div>
                              <div className="text-xs font-semibold tabular-nums text-white">{formatHardwareMetric(gpu.fan_percent?.average, 0, "%")}</div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-3 rounded-lg border border-dashed border-white/[0.08] px-3 py-2 text-[9px] leading-relaxed text-white/40">
                      Aucun capteur GPU compatible n'a renvoyé de données. Les capteurs NVIDIA NVML et AMD ADLX sont pris en charge. Les autres fabricants ne sont pas encore pris en charge.
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-start gap-2 rounded-xl border border-sky-200/10 bg-sky-200/[0.035] p-3 text-[10px] leading-relaxed text-white/50">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-none text-sky-200/70" />
                <span>PresentMon utilise ETW. Kami demande son lancement avec les droits administrateur pour éviter les erreurs d'accès refusé. Si Windows bloque encore la capture, ton compte doit appartenir au groupe « Performance Log Users » ou disposer des droits administrateur.</span>
              </div>
        <div className="h-px bg-white/[0.07]" />
        {displayedRecord && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {resultModules.includes("average_fps") && <ResultMetric label="FPS moyen" value={formatFps(displayedRecord.average_fps)} />}
          {resultModules.includes("min_fps") && <ResultMetric label="FPS minimum" value={formatFps(displayedRecord.min_fps)} />}
          {resultModules.includes("max_fps") && <ResultMetric label="FPS maximum" value={formatFps(displayedRecord.max_fps)} />}
          {resultModules.includes("one_percent_low") && <ResultMetric label="1% low" value={formatFps(displayedRecord.one_percent_low_fps)} />}
          {resultModules.includes("one_tenth_percent_low") && <ResultMetric label="0,1% low" value={formatFps(displayedRecord.one_tenth_percent_low_fps)} />}
          {resultModules.includes("average_frame_time") && <ResultMetric label="Frametime moyen" value={`${displayedRecord.average_frame_time_ms.toFixed(2)} ms`} />}
          {resultModules.includes("p99_frame_time") && <ResultMetric label="99e percentile frametime" value={`${displayedRecord.p99_frame_time_ms.toFixed(2)} ms`} />}
          {resultModules.includes("duration") && <ResultMetric label="Durée de la session" value={formatDuration(displayedRecord.duration_secs)} />}
          
        </div>
      )}

      {resultMetricItems.length > 0 && <ResultMetricStats items={resultMetricItems} />}
      {telemetryChartItems.length > 0 && <TelemetryTimelineCharts items={telemetryChartItems} />}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-white">Historique des presets · {selectedGame?.name ?? "Jeu"}</div>
          <button type="button" onClick={() => void refreshHistory().catch((error) => setNotice({ kind: "error", message: String(error) }))} className="inline-flex items-center gap-1.5 text-[10px] text-white/40 transition hover:text-white">
            <RefreshCw className="h-3 w-3" />Actualiser
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[10px] text-white/40">
            {compareRecords.length > 0
              ? `${compareRecords.length} preset(s) sélectionné(s) pour comparaison`
              : selectedRecord
                ? `Session sélectionnée · ${dateLabel(selectedRecord.created_at_ms)}`
                : "Courbe de la dernière session"}
          </div>
          <div className="flex gap-1 rounded-lg border border-white/[0.07] bg-black/20 p-1">
            <button type="button" onClick={() => setChartMetric("fps")} aria-pressed={chartMetric === "fps"} className={"rounded-md px-2.5 py-1.5 text-[9px] font-semibold " + (chartMetric === "fps" ? "bg-white text-zinc-950" : "text-white/45 hover:text-white")}>FPS</button>
            <button type="button" onClick={() => setChartMetric("frametime")} aria-pressed={chartMetric === "frametime"} className={"rounded-md px-2.5 py-1.5 text-[9px] font-semibold " + (chartMetric === "frametime" ? "bg-white text-zinc-950" : "text-white/45 hover:text-white")}>Frametime</button>
          </div>
        </div>
        <div className="text-[10px] font-semibold text-white/50">Évolution pendant la session</div>
        <FpsTimelineChart series={chartSeries} metric={chartMetric} />
        {compareRecords.length >= 2 && baselineRecord && (
          <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-black/20">
            <div className="border-b border-white/[0.07] px-3.5 py-3">
              <div className="text-xs font-semibold text-white">Comparaison des presets</div>
              <div className="mt-1 text-[10px] text-white/40">
                Référence : {baselineRecord.preset_name || dateLabel(baselineRecord.created_at_ms)}. Les gains sont calculés par rapport à cette session.
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[10px] tabular-nums">
                <thead className="bg-white/[0.025] text-white/40">
                  <tr>
                    <th className="px-3 py-2 font-medium">Preset</th>
                    <th className="px-3 py-2 text-right font-medium">Moyenne</th>
                    <th className="px-3 py-2 text-right font-medium">Gain</th>
                    <th className="px-3 py-2 text-right font-medium">1% low</th>
                    <th className="px-3 py-2 text-right font-medium">0,1% low</th>
                    <th className="px-3 py-2 text-right font-medium">Frametime moyen</th>
                    <th className="px-3 py-2 text-right font-medium">P99</th>
                    <th className="px-3 py-2 text-right font-medium">Stabilité</th>
                  </tr>
                </thead>
                <tbody>
                  {compareRecords.map((record, index) => {
                    const gain = baselineRecord.average_fps > 0
                      ? ((record.average_fps - baselineRecord.average_fps) / baselineRecord.average_fps) * 100
                      : 0;
                    const stability = record.average_fps > 0
                      ? (record.one_percent_low_fps / record.average_fps) * 100
                      : 0;
                    return (
                      <tr key={record.id} className="border-t border-white/[0.05] text-white/70">
                        <td className="px-3 py-2.5 font-semibold text-white">{record.preset_name || "Preset non renseigné"}</td>
                        <td className="px-3 py-2.5 text-right">{formatFps(record.average_fps)}</td>
                        <td className={"px-3 py-2.5 text-right font-semibold " + (index === 0 ? "text-white/35" : gain >= 0 ? "text-emerald-200" : "text-rose-200")}>
                          {index === 0 ? "Référence" : `${gain > 0 ? "+" : ""}${gain.toFixed(1)}%`}
                        </td>
                        <td className="px-3 py-2.5 text-right">{formatFps(record.one_percent_low_fps)}</td>
                        <td className="px-3 py-2.5 text-right">{formatFps(record.one_tenth_percent_low_fps)}</td>
                        <td className="px-3 py-2.5 text-right">{record.average_frame_time_ms.toFixed(2)} ms</td>
                        <td className="px-3 py-2.5 text-right">{record.p99_frame_time_ms.toFixed(2)} ms</td>
                        <td className="px-3 py-2.5 text-right">{stability.toFixed(1)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-white/[0.05] px-3.5 py-2 text-[9px] text-white/35">
              Stabilité = 1% low / FPS moyen. Gain = (FPS moyen du preset − FPS moyen de référence) / FPS moyen de référence.
            </div>
          </div>
        )}
        {history.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-xs text-white/35">
            Aucune session FPS enregistrée pour ce jeu.
          </div>
        ) : (
          <div className="flex max-h-[40rem] flex-col gap-2 overflow-y-auto overscroll-contain pr-1">
            {history.map((record) => (
              <div key={record.id} role="button" tabIndex={0} onClick={() => setSelectedRecordId(record.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedRecordId(record.id); } }} aria-pressed={selectedRecordId === record.id} className={"flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition " + (selectedRecordId === record.id ? "border-sky-200/30 bg-sky-200/[0.07] ring-1 ring-sky-200/15" : "border-white/[0.07] bg-black/15 hover:border-white/15 hover:bg-white/[0.035]")}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-[11px] font-medium text-white/80">{dateLabel(record.created_at_ms)}</div>
                    <span className="rounded-full border border-sky-200/10 bg-sky-200/[0.04] px-2 py-0.5 text-[9px] text-sky-100/70">
                      {record.preset_name || "Preset non renseigné"}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] tabular-nums text-white/40">
                    <span>{formatDuration(record.duration_secs)}</span>
                    <span>{record.sample_count.toLocaleString()} frames</span>
                    <span>{record.process_name}</span>
                    <span>Min {formatFps(record.min_fps)}</span>
                    <span>Max {formatFps(record.max_fps)}</span>
                    <span>1% {formatFps(record.one_percent_low_fps)}</span>
                    <span>0,1% {formatFps(record.one_tenth_percent_low_fps)}</span>
                    <span>FT moy. {record.average_frame_time_ms.toFixed(2)} ms</span>
                    <span>P99 {record.p99_frame_time_ms.toFixed(2)} ms</span>
                  </div>
                  <div className="mt-2 rounded-lg border border-sky-200/[0.10] bg-sky-200/[0.035] px-3 py-2">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[9px] font-semibold uppercase tracking-wide text-sky-100/65">
                      <span>Télémétrie matérielle</span>
                      {record.hardware_telemetry && (
                        <span>{record.hardware_telemetry.sample_count} échantillons</span>
                      )}
                    </div>
                    {record.hardware_telemetry ? (
                      <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[10px] tabular-nums text-sky-100/75">
                        <span>CPU {formatHardwareMetric(record.hardware_telemetry.cpu_usage_percent?.average, 1, "%")}</span>
                        <span>Temp. CPU {formatHardwareMetric(record.hardware_telemetry.cpu_temperature_celsius?.average, 1, " °C")}</span>
                        <span>Fréq. CPU {formatHardwareMetric(record.hardware_telemetry.cpu_frequency_mhz?.average, 0, " MHz")}</span>
                        <span>RAM {formatHardwareGb(record.hardware_telemetry.ram_used_bytes?.average)} / {formatHardwareGb(record.hardware_telemetry.ram_total_bytes)}</span>
                        {record.hardware_telemetry.gpus.map((gpu) => (
                          <span key={gpu.index}>
                            {gpu.name || `GPU ${gpu.index}`}
                            { ` · ${formatHardwareMetric(gpu.usage_percent?.average, 1, "%")}` }
                            { ` · ${formatHardwareMetric(gpu.temperature_celsius?.average, 1, " °C")}` }
                            { ` · ${formatHardwareMetric(gpu.power_watts?.average, 1, " W")}` }
                            { ` · VRAM ${formatHardwareGb(gpu.memory_used_bytes?.average)} / ${formatHardwareGb(gpu.memory_total_bytes)}` }
                            { ` · Vent. ${formatHardwareMetric(gpu.fan_percent?.average, 0, "%")}` }
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-white/35">
                        Données matérielles indisponibles pour cette session.
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(event) => { event.stopPropagation(); toggleCompareRecord(record.id); }}
                    aria-pressed={selectedCompareIds.includes(record.id)}
                    disabled={!!active}
                    className={"rounded-lg border px-2.5 py-2 text-[9px] font-semibold transition disabled:opacity-40 " + (selectedCompareIds.includes(record.id) ? "border-sky-200/25 bg-sky-200/10 text-sky-100" : "border-white/10 bg-white/[0.03] text-white/45 hover:text-white")}
                  >
                    {selectedCompareIds.includes(record.id) ? "Sélectionné" : "Comparer"}
                  </button>
                  <div className="flex items-center gap-2">
                    <div className="text-right text-[10px] tabular-nums">
                      <div className="font-semibold text-white/80">{formatFps(record.average_fps)} FPS</div>
                    </div>
                    <button
                      type="button"
                      onClick={(event) => { event.stopPropagation(); void exportRecord(record); }}
                      disabled={exportingId !== null}
                      title="Exporter le rapport, les données frame par frame et la télémétrie matérielle"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-[9px] font-semibold text-white/65 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                    >
                      {exportingId === record.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
                      CSV
                    </button>
                    <button type="button" onClick={(event) => { event.stopPropagation(); void deleteRecord(record); }} disabled={!!active} title="Supprimer l'enregistrement" className="rounded-lg p-2 text-white/30 transition hover:bg-rose-400/10 hover:text-rose-200 disabled:opacity-30">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="text-[10px] leading-relaxed text-white/30">
        Les mesures sont locales. Pour comparer plusieurs sessions, conserve les mêmes réglages graphiques et des conditions similaires (résolution, V-Sync, limite FPS et température).
      </p>
      </section>
            </details>
          </section>
        </>
      )}
    </div>
  );
}
