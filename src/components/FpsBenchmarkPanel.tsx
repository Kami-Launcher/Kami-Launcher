import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowDown, ArrowUp, CheckCircle2, Clock3, Download, Gauge, Loader2, Monitor, Play, RefreshCw, Trash2, TrendingUp, X } from "lucide-react";
import type { Game } from "../types";
import { useI18n } from "../lib/i18n";
import { api, type FpsBenchmarkActive, type FpsBenchmarkEnvironment, type FpsBenchmarkProcess, type FpsBenchmarkRecord } from "../lib/tauri";

function makeComparisonId() {
  return "comparison-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
}
function fps(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : Math.round(value).toLocaleString();
}
function dateLabel(value: number) {
  return new Date(value).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function Delta({ before, after }: { before: number | null; after: number | null }) {
  if (before == null || after == null || before <= 0) return <span className="text-[10px] text-white/30">En attente du comparatif</span>;
  const delta = ((after - before) / before) * 100;
  const good = delta >= 0;
  return <span className={"inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold tabular-nums " + (good ? "bg-emerald-400/10 text-emerald-300" : "bg-rose-400/10 text-rose-300")}>{good ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}{Math.abs(delta).toFixed(1)} %</span>;
}
function MetricCard({ label, before, after }: { label: string; before: number | null; after: number | null }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.045] p-4">
      <div className="flex items-center justify-between gap-2"><span className="text-[11px] font-medium text-white/55">{label}</span><Delta before={before} after={after} /></div>
      <div className="mt-3 flex items-baseline gap-1.5"><span className="text-3xl font-semibold tracking-tight text-white tabular-nums">{fps(after ?? before)}</span><span className="text-xs text-white/40">FPS</span></div>
      <div className="mt-3 flex items-center justify-between text-[10px] text-white/40 tabular-nums"><span>Avant : {fps(before)}</span><span>Après : {fps(after)}</span></div>
    </div>
  );
}
function points(values: number[], max: number, width: number, height: number) {
  return values.map((value, index) => {
    const x = values.length < 2 ? width / 2 : (index / (values.length - 1)) * width;
    const y = height - (Math.min(max, Math.max(0, value)) / max) * height;
    return x.toFixed(1) + "," + y.toFixed(1);
  }).join(" ");
}
function FrameTimeChart({ before, after }: { before: FpsBenchmarkRecord | null; after: FpsBenchmarkRecord | null }) {
  const values = (before?.frame_times_ms ?? []).concat(after?.frame_times_ms ?? []);
  const max = Math.min(100, Math.max(40, ...values));
  const width = 760;
  const height = 160;
  if (!before && !after) return <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-white/35">Les courbes apparaîtront après les mesures.</div>;
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div><div className="text-xs font-semibold text-white">Temps de frame</div><div className="mt-0.5 text-[10px] text-white/40">Plus bas = plus fluide · ms par image</div></div>
        <div className="flex items-center gap-3 text-[10px] text-white/60">{before && <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-sky-300" />Avant</span>}{after && <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-300" />Après</span>}</div>
      </div>
      <svg viewBox={"0 0 " + width + " " + (height + 12)} role="img" aria-label="Courbe des temps de frame avant et après" className="h-44 w-full">
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const y = 6 + height * fraction;
          return <g key={fraction}><line x1="0" x2={width} y1={y} y2={y} stroke="rgba(255,255,255,0.10)" strokeDasharray="3 5" /><text x="0" y={y - 2} fill="rgba(255,255,255,0.35)" fontSize="9">{Math.round(max * (1 - fraction))} ms</text></g>;
        })}
        {before && <polyline points={points(before.frame_times_ms, max, width, height).split(" ").map((p) => { const pair = p.split(","); return pair[0] + "," + (Number(pair[1]) + 6); }).join(" ")} fill="none" stroke="#7dd3fc" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
        {after && <polyline points={points(after.frame_times_ms, max, width, height).split(" ").map((p) => { const pair = p.split(","); return pair[0] + "," + (Number(pair[1]) + 6); }).join(" ")} fill="none" stroke="#6ee7b7" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

export function FpsBenchmarkPanel({ games }: { games: Game[] }) {
  const { pick } = useI18n();
  const [gameId, setGameId] = useState(games[0]?.id ?? "");
  const [environment, setEnvironment] = useState<FpsBenchmarkEnvironment | null>(null);
  const [processes, setProcesses] = useState<FpsBenchmarkProcess[]>([]);
  const [selectedPid, setSelectedPid] = useState("");
  const [records, setRecords] = useState<FpsBenchmarkRecord[]>([]);
  const [historyGameId, setHistoryGameId] = useState("");
  const [comparisonId, setComparisonId] = useState("");
  const [phase, setPhase] = useState<"before" | "after">("before");
  const [durationSecs, setDurationSecs] = useState(60);
  const [warmupSecs, setWarmupSecs] = useState(10);
  const [active, setActive] = useState<FpsBenchmarkActive | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [notice, setNotice] = useState<{ kind: "success" | "error" | "info"; message: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const selectedGame = games.find((game) => game.id === gameId) ?? null;

  const loadHistory = async (id: string) => {
    const result = id ? await api.getFpsBenchmarkHistory(id) : [];
    setRecords(result);
    setHistoryGameId(id);
  };
  const refreshProcesses = async (id = gameId) => {
    if (!id || !environment?.supported) return;
    setRefreshing(true);
    try {
      const result = await api.getFpsBenchmarkProcesses(id);
      setProcesses(result);
      setSelectedPid((current) => result.some((item) => String(item.pid) === current) ? current : (result[0] ? String(result[0].pid) : ""));
    } catch (error) {
      setProcesses([]);
      setSelectedPid("");
      setNotice({ kind: "error", message: String(error) });
    } finally { setRefreshing(false); }
  };

  useEffect(() => {
    let alive = true;
    Promise.all([api.getFpsBenchmarkEnvironment(), api.getFpsBenchmarkStatus()]).then(([env, status]) => {
      if (!alive) return;
      setEnvironment(env);
      setActive(status ?? null);
    }).catch((error) => { if (alive) setNotice({ kind: "error", message: String(error) }); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!games.length) { setGameId(""); return; }
    if (active && games.some((game) => game.id === active.game_id)) {
      if (gameId !== active.game_id) setGameId(active.game_id);
      return;
    }
    if (!games.some((game) => game.id === gameId)) setGameId(games[0].id);
  }, [games, gameId, active?.game_id]);

  useEffect(() => {
    if (!gameId || !environment?.supported) return;
    let alive = true;
    setProcesses([]);
    setSelectedPid("");
    void api.getFpsBenchmarkProcesses(gameId).then((result) => {
      if (!alive) return;
      setProcesses(result);
      setSelectedPid(result[0] ? String(result[0].pid) : "");
    }).catch((error) => { if (alive) setNotice({ kind: "error", message: String(error) }); });
    void loadHistory(gameId).catch((error) => { if (alive) setNotice({ kind: "error", message: String(error) }); });
    return () => { alive = false; };
  }, [gameId, environment?.supported]);

  useEffect(() => {
    if (!gameId || historyGameId !== gameId) return;
    const latest = records[0];
    if (!latest) { setComparisonId(makeComparisonId()); setPhase("before"); return; }
    const pair = records.filter((record) => record.comparison_id === latest.comparison_id);
    const hasBefore = pair.some((record) => record.phase === "before");
    const hasAfter = pair.some((record) => record.phase === "after");
    if (hasBefore && !hasAfter) { setComparisonId(latest.comparison_id); setPhase("after"); }
    else if (hasAfter && !hasBefore) { setComparisonId(latest.comparison_id); setPhase("before"); }
    else { setComparisonId(latest.comparison_id); setPhase("before"); }
  }, [gameId, historyGameId, records]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const poll = async () => {
      try {
        const status = await api.getFpsBenchmarkStatus();
        if (!alive) return;
        if (!status) {
          setActive(null);
          await loadHistory(gameId);
          setNotice({ kind: "success", message: pick("Mesure terminée et enregistrée dans l'historique.", "Measurement completed and saved to history.") });
        } else setActive(status);
      } catch (error) {
        if (alive) {
          setActive(null);
          setNotice({ kind: "error", message: String(error) });
          void loadHistory(gameId).catch(() => undefined);
        }
      }
    };
    const timer = window.setInterval(() => { void poll(); }, 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [active?.id, gameId]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active?.id]);

  const pair = useMemo(() => {
    const current = records.filter((record) => record.comparison_id === comparisonId);
    return {
      before: current.find((record) => record.phase === "before") ?? null,
      after: current.find((record) => record.phase === "after") ?? null,
    };
  }, [records, comparisonId]);

  const historyPairs = useMemo(() => {
    const grouped = new Map<string, FpsBenchmarkRecord[]>();
    records.forEach((record) => {
      const list = grouped.get(record.comparison_id) ?? [];
      list.push(record);
      grouped.set(record.comparison_id, list);
    });
    return [...grouped.entries()].map(([id, list]) => ({
      id,
      before: list.find((record) => record.phase === "before") ?? null,
      after: list.find((record) => record.phase === "after") ?? null,
      created: Math.min(...list.map((record) => record.created_at_ms)),
    })).sort((a, b) => b.created - a.created);
  }, [records]);

  const elapsed = active ? now - active.started_at_ms : 0;
  const total = active ? (active.warmup_secs + active.duration_secs) * 1000 : 1;
  const progress = active ? Math.max(0, Math.min(100, ((elapsed - active.warmup_secs * 1000) / (active.duration_secs * 1000)) * 100)) : 0;
  const remaining = active ? Math.max(0, Math.ceil((total - elapsed) / 1000)) : 0;
  const canRunAfter = phase !== "after" || records.some((record) => record.comparison_id === comparisonId && record.phase === "before");
  const phaseAlreadyMeasured = records.some((record) => record.comparison_id === comparisonId && record.phase === phase);

  const start = async () => {
    if (!selectedGame || !selectedPid || !comparisonId) return;
    setNotice(null);
    try {
      const result = await api.startFpsBenchmark({
        gameId: selectedGame.id,
        processId: Number(selectedPid),
        phase,
        comparisonId,
        durationSecs,
        warmupSecs,
      });
      setActive(result);
      setNotice({ kind: "info", message: pick("Capture démarrée. Garde le jeu sur une scène représentative.", "Capture started. Keep the game in a representative scene.") });
    } catch (error) { setNotice({ kind: "error", message: String(error) }); }
  };
  const cancel = async () => {
    try {
      await api.cancelFpsBenchmark();
      setActive(null);
      setNotice({ kind: "info", message: pick("Mesure annulée, aucun résultat n'a été conservé.", "Measurement cancelled; no result was saved.") });
    } catch (error) { setNotice({ kind: "error", message: String(error) }); }
  };
  const install = async () => {
    setInstalling(true);
    try {
      const result = await api.installFpsBenchmarkTool();
      setEnvironment(await api.getFpsBenchmarkEnvironment());
      setNotice({ kind: "success", message: result });
      await refreshProcesses(gameId);
    } catch (error) { setNotice({ kind: "error", message: String(error) }); }
    finally { setInstalling(false); }
  };
  const deleteRecord = async (record: FpsBenchmarkRecord) => {
    if (!window.confirm(pick("Supprimer définitivement cette mesure ?", "Delete this measurement permanently?"))) return;
    try {
      await api.deleteFpsBenchmarkRecord(record.id);
      await loadHistory(gameId);
    } catch (error) { setNotice({ kind: "error", message: String(error) }); }
  };

  if (loading) return <div className="flex min-h-48 items-center justify-center text-sm text-white/45"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Chargement du benchmark…</div>;

  return (
    <div className="flex flex-col gap-5 pb-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><Gauge className="h-4 w-4 text-white/75" />FPS Benchmark</div>
          <p className="mt-1.5 text-xs leading-relaxed text-white/50">{pick("Mesure les temps de présentation réels du jeu puis compare les performances avant et après un réglage. Les résultats restent sur cet appareil.", "Measure the game's real presentation times, then compare performance before and after a tweak. Results stay on this device.")}</p>
          <p className="mt-1 text-[10px] text-white/30">Collecteur PresentMon · © Intel Corporation 2017–2024 · Licence MIT</p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.045] px-3 py-1.5 text-[10px] font-semibold text-white/50">{environment?.presentmon_version ?? "PresentMon"}</span>
      </div>

      {!environment?.supported ? (
        <div className="rounded-2xl border border-amber-300/15 bg-amber-300/[0.045] p-5"><div className="flex items-center gap-2 text-sm font-semibold text-white"><Monitor className="h-4 w-4" />{pick("Plateforme non prise en charge", "Platform not supported")}</div><p className="mt-2 text-xs leading-relaxed text-white/55">{environment?.message ?? "Le collecteur natif est actuellement disponible sur Windows."}</p></div>
      ) : !environment.presentmon_installed ? (
        <div className="rounded-2xl border border-white/[0.09] bg-white/[0.04] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><Download className="h-4 w-4" />{pick("Installer le collecteur de mesure", "Install the measurement collector")}</div>
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-white/50">{pick("Kami télécharge la version portable officielle de PresentMon et vérifie son empreinte SHA-256 avant de l'installer localement. Aucun pilote tiers n'est ajouté.", "Kami downloads the official portable PresentMon build and verifies its SHA-256 digest before installing it locally. No third-party driver is added.")}</p>
          <button type="button" disabled={installing} onClick={() => void install()} className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50">{installing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{installing ? "Installation…" : "Installer PresentMon"}</button>
        </div>
      ) : (
        <>
          <div className="grid gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4 md:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-2 block text-[11px] font-medium text-white/50">{pick("Jeu à mesurer", "Game to measure")}</label>
              <select value={gameId} onChange={(event) => setGameId(event.target.value)} disabled={!!active} className="h-10 w-full rounded-xl border border-white/10 bg-zinc-950/70 px-3 text-xs text-white outline-none disabled:opacity-60">
                {games.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}
              </select>
            </div>
            <div className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2"><label className="text-[11px] font-medium text-white/50">{pick("Processus détecté", "Detected process")}</label><button type="button" onClick={() => void refreshProcesses()} disabled={refreshing || !!active} className="inline-flex items-center gap-1 text-[10px] text-white/45 transition hover:text-white disabled:opacity-40"><RefreshCw className={"h-3 w-3 " + (refreshing ? "animate-spin" : "")} />{pick("Actualiser", "Refresh")}</button></div>
              <select value={selectedPid} onChange={(event) => setSelectedPid(event.target.value)} disabled={!!active || processes.length === 0} className="h-10 w-full rounded-xl border border-white/10 bg-zinc-950/70 px-3 text-xs text-white outline-none disabled:opacity-60">
                {processes.length === 0 && <option value="">Aucun processus de jeu détecté</option>}
                {processes.map((process) => <option key={process.pid} value={String(process.pid)}>{process.name} · PID {process.pid}</option>)}
              </select>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4">
              <div className="mb-3 text-[11px] font-medium text-white/50">{pick("Campagne de comparaison", "Comparison run")}</div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setPhase("before")} disabled={!!active} aria-pressed={phase === "before"} className={"h-9 rounded-xl px-4 text-xs font-semibold transition disabled:opacity-50 " + (phase === "before" ? "bg-sky-300 text-zinc-950" : "bg-white/[0.06] text-white/60 hover:text-white")}>1 · Avant</button>
                <button type="button" onClick={() => setPhase("after")} disabled={!!active || !canRunAfter} aria-pressed={phase === "after"} className={"h-9 rounded-xl px-4 text-xs font-semibold transition disabled:opacity-40 " + (phase === "after" ? "bg-emerald-300 text-zinc-950" : "bg-white/[0.06] text-white/60 hover:text-white")}>2 · Après</button>
                <button type="button" onClick={() => { setComparisonId(makeComparisonId()); setPhase("before"); }} disabled={!!active} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-[11px] text-white/50 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"><RefreshCw className="h-3 w-3" />{pick("Nouvelle comparaison", "New comparison")}</button>
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-white/35">{phaseAlreadyMeasured ? "Cette phase est déjà enregistrée. Démarre une nouvelle comparaison pour refaire une campagne." : phase === "before" ? "Lance cette mesure avant de modifier tes réglages graphiques." : "Lance la même scène après tes changements. La phase Avant est requise."}</p>
            </div>
            <div className="grid min-w-48 grid-cols-2 gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3">
              <label className="text-[10px] text-white/45">Durée<select value={durationSecs} onChange={(event) => setDurationSecs(Number(event.target.value))} disabled={!!active} className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-zinc-950 px-2 text-xs text-white"><option value={30}>30 s</option><option value={60}>60 s</option><option value={120}>2 min</option><option value={300}>5 min</option><option value={600}>10 min</option></select></label>
              <label className="text-[10px] text-white/45">Préparation<select value={warmupSecs} onChange={(event) => setWarmupSecs(Number(event.target.value))} disabled={!!active} className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-zinc-950 px-2 text-xs text-white"><option value={0}>0 s</option><option value={5}>5 s</option><option value={10}>10 s</option><option value={15}>15 s</option><option value={30}>30 s</option></select></label>
            </div>
          </div>

          {active ? (
            <div className="rounded-2xl border border-sky-200/15 bg-sky-200/[0.045] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-semibold text-white"><Activity className="h-4 w-4 animate-pulse text-sky-200" />{pick("Mesure en cours", "Measurement in progress")}</div><div className="mt-1 text-[11px] text-white/45">{active.game_name} · {active.process_name} · {active.phase === "before" ? "Avant" : "Après"}</div></div><div className="text-right"><div className="text-xl font-semibold tabular-nums text-white">{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</div><div className="text-[10px] text-white/40">restantes</div></div></div>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-sky-200 transition-[width] duration-300" style={{ width: progress + "%" }} /></div>
              <div className="mt-3 flex items-center justify-between"><span className="text-[10px] text-white/40">{active.warmup_secs > 0 && elapsed < active.warmup_secs * 1000 ? "Préparation de la scène…" : "Capture des frames affichées…"}</span><button type="button" onClick={() => void cancel()} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-[10px] text-white/60 transition hover:bg-white/10 hover:text-white"><X className="h-3 w-3" />Annuler</button></div>
            </div>
          ) : (
            <button type="button" onClick={() => void start()} disabled={!selectedGame || !selectedPid || !comparisonId || !canRunAfter || phaseAlreadyMeasured} className={"inline-flex h-11 items-center justify-center gap-2 self-start rounded-xl px-5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 " + (phase === "before" ? "bg-sky-300 text-zinc-950 hover:bg-sky-200" : "bg-emerald-300 text-zinc-950 hover:bg-emerald-200")}><Play className="h-4 w-4" />{phase === "before" ? "Démarrer la mesure avant" : "Démarrer la mesure après"}</button>
          )}

          {notice && <div className={"flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[11px] leading-relaxed " + (notice.kind === "error" ? "border-rose-300/15 bg-rose-300/[0.05] text-rose-200" : notice.kind === "success" ? "border-emerald-300/15 bg-emerald-300/[0.05] text-emerald-200" : "border-white/10 bg-white/[0.04] text-white/65")}><span>{notice.kind === "success" ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5" /> : <Activity className="mt-0.5 h-3.5 w-3.5" />}</span><span>{notice.message}</span><button type="button" onClick={() => setNotice(null)} className="ml-auto"><X className="h-3 w-3" /></button></div>}

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 text-xs font-semibold text-white"><TrendingUp className="h-4 w-4 text-white/65" />{pick("Résultats de la comparaison", "Comparison results")}</div><span className="text-[10px] text-white/35">{pair.before || pair.after ? selectedGame?.name : "Aucune mesure dans cette campagne"}</span></div>
            <div className="grid gap-3 sm:grid-cols-2"><MetricCard label="FPS moyen" before={pair.before?.average_fps ?? null} after={pair.after?.average_fps ?? null} /><MetricCard label="1% lows" before={pair.before?.one_percent_low_fps ?? null} after={pair.after?.one_percent_low_fps ?? null} /></div>
            <div className="mt-3"><FrameTimeChart before={pair.before} after={pair.after} /></div>
            {(pair.before || pair.after) && <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-white/40"><span>Échantillons : {(pair.before?.sample_count ?? 0).toLocaleString()} / {(pair.after?.sample_count ?? 0).toLocaleString()}</span><span>Source : {pair.after?.frame_time_source ?? pair.before?.frame_time_source}</span><span>Frametime moyen : {((pair.after ?? pair.before)?.average_frame_time_ms ?? 0).toFixed(2)} ms</span></div>}
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4">
            <div className="mb-3 flex items-center justify-between gap-3"><div className="flex items-center gap-2 text-xs font-semibold text-white"><Clock3 className="h-4 w-4 text-white/60" />{pick("Historique du jeu", "Game history")}</div><span className="text-[10px] text-white/35">{historyPairs.length} comparaison(s)</span></div>
            {historyPairs.length === 0 ? <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-xs text-white/35">Aucune mesure enregistrée pour ce jeu.</div> : <div className="flex flex-col gap-2">{historyPairs.map((item) => <div key={item.id} className={"rounded-xl border px-3 py-3 " + (item.id === comparisonId ? "border-white/20 bg-white/[0.055]" : "border-white/[0.06] bg-black/10")}><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><div className="text-[11px] font-medium text-white/75">{dateLabel(item.created)}</div><div className="mt-1 flex flex-wrap gap-3 text-[10px] text-white/40 tabular-nums"><span>Avant : {fps(item.before?.average_fps)} FPS · 1% {fps(item.before?.one_percent_low_fps)}</span><span>Après : {fps(item.after?.average_fps)} FPS · 1% {fps(item.after?.one_percent_low_fps)}</span></div></div><div className="flex items-center gap-1.5"><button type="button" onClick={() => { setComparisonId(item.id); setPhase(item.before && !item.after ? "after" : "before"); }} disabled={!!active} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] text-white/55 transition hover:bg-white/10 hover:text-white disabled:opacity-40">Comparer</button>{item.before && <button type="button" onClick={() => void deleteRecord(item.before!)} disabled={!!active} title="Supprimer Avant" className="rounded-lg p-1.5 text-white/35 transition hover:bg-rose-400/10 hover:text-rose-200 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>}{item.after && <button type="button" onClick={() => void deleteRecord(item.after!)} disabled={!!active} title="Supprimer Après" className="rounded-lg p-1.5 text-white/35 transition hover:bg-rose-400/10 hover:text-rose-200 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>}</div></div></div>)}</div>}
          </div>

          <p className="px-1 text-[10px] leading-relaxed text-white/30">Pour comparer correctement, garde la même résolution, le même preset, la même scène et des conditions similaires (V-Sync, limite FPS, température). Les 1% lows correspondent à la moyenne des 1% de frametimes les plus lents. Le graphique utilise un échantillonnage régulier des frames capturées.</p>
        </>
      )}
    </div>
  );
}
