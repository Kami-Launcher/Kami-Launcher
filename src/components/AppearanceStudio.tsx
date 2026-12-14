import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowLeft, Copy, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import type { Game, PlaytimeAnalytics } from "../types";
import { ActivityKpiGrid } from "./StatsCharts";

type Profile = {
  id: string; name: string; font: string; accent: string; surface: string;
  surfaceOpacity: number; text: string; muted: string; border: string;
  borderOpacity: number; glass: string; glassOpacity: number;
  charts: [string, string, string, string, string];
};
const KEY = "game-launcher.appearance-profiles.v1";
const ACTIVE = "game-launcher.appearance-active.v1";

// Profils prêts à l'emploi : ils restent disponibles même si les profils personnels changent.
const PRESETS: Profile[] = [
  { id: "midnight-glass", name: "Midnight Glass", font: "Inter", accent: "#a5b4fc", surface: "#ffffff", surfaceOpacity: .055, text: "#f5f6fb", muted: "rgba(226,230,242,.58)", border: "#c3cdff", borderOpacity: .16, glass: "#5569a5", glassOpacity: .18, charts: ["#a5b4fc", "#67e8f9", "#c4b5fd", "#f0abfc", "#86efac"] },
  { id: "aurora", name: "Aurora", font: "Inter", accent: "#5eead4", surface: "#7ef9e2", surfaceOpacity: .07, text: "#effffb", muted: "rgba(190,245,232,.62)", border: "#5eead4", borderOpacity: .2, glass: "#087e78", glassOpacity: .2, charts: ["#5eead4", "#a7f3d0", "#67e8f9", "#86efac", "#c4b5fd"] },
  { id: "cyberpunk", name: "Cyberpunk", font: "Segoe UI", accent: "#f0abfc", surface: "#f0abfc", surfaceOpacity: .065, text: "#fff5ff", muted: "rgba(245,210,250,.62)", border: "#e879f9", borderOpacity: .22, glass: "#86198f", glassOpacity: .2, charts: ["#f0abfc", "#22d3ee", "#fb7185", "#c084fc", "#facc15"] },
  { id: "ocean", name: "Deep Ocean", font: "Inter", accent: "#60a5fa", surface: "#60a5fa", surfaceOpacity: .06, text: "#eff6ff", muted: "rgba(191,219,254,.62)", border: "#60a5fa", borderOpacity: .2, glass: "#1d4ed8", glassOpacity: .2, charts: ["#60a5fa", "#38bdf8", "#2dd4bf", "#818cf8", "#a5f3fc"] },
  { id: "ember", name: "Ember", font: "Roboto", accent: "#fb923c", surface: "#fb923c", surfaceOpacity: .06, text: "#fff7ed", muted: "rgba(254,215,170,.62)", border: "#fb923c", borderOpacity: .2, glass: "#9a3412", glassOpacity: .2, charts: ["#fb923c", "#f87171", "#fbbf24", "#fdba74", "#f0abfc"] },
];
const base = PRESETS[0];
const read = (): Profile[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    const custom = Array.isArray(saved) ? saved as Profile[] : [];
    // Migration douce : les profils intégrés sont ajoutés sans écraser les profils personnels.
    return [...PRESETS, ...custom.filter(p => !PRESETS.some(preset => preset.id === p.id))];
  } catch { return [...PRESETS]; }
};
function tint(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
}
function apply(p: Profile) {
  const root = document.documentElement;
  root.classList.add("gl-custom-appearance");
  for (const [key, value] of Object.entries({
    "font-family": p.font, accent: p.accent, surface: tint(p.surface, p.surfaceOpacity),
    "text-primary": p.text, "text-secondary": p.muted,
    border: tint(p.border, p.borderOpacity), "glass-tint": tint(p.glass, p.glassOpacity),
  })) root.style.setProperty("--gl-" + key, value);
  p.charts.forEach((color, i) => {
    root.style.setProperty("--gl-chart-" + (i + 1), color);
    root.style.setProperty("--gl-heat-" + (i + 1), color);
  });
}
export function restoreAppearanceProfile() {
  try {
    const profiles = read();
    const activeId = localStorage.getItem(ACTIVE);
    apply(profiles.find(p => p.id === activeId) || base);
  } catch { /* localStorage may be unavailable */ }
}

export function AppearanceStudio({ games, analytics }: { games: Game[]; analytics: PlaytimeAnalytics }) {
  const [profiles, setProfiles] = useState<Profile[]>(read);
  const [active, setActive] = useState(() => localStorage.getItem(ACTIVE) || base.id);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Profile>(() => read().find(p => p.id === active) || base);
  useEffect(() => {
    const custom = profiles.filter(p => !PRESETS.some(preset => preset.id === p.id));
    localStorage.setItem(KEY, JSON.stringify(custom));
  }, [profiles]);
  useEffect(() => {
    const profile = profiles.find(p => p.id === active);
    if (profile) { apply(profile); localStorage.setItem(ACTIVE, active); }
  }, [profiles, active]);
  const gamesPreview = useMemo(() => games.slice(0, 4), [games]);
  const patch = (key: keyof Profile, value: any) => setDraft(p => ({ ...p, [key]: value }));
  const begin = (profile: Profile) => {
    setDraft({ ...profile, charts: [...profile.charts] as Profile["charts"] });
    setEdit(true);
  };
  const save = () => {
    setProfiles(current => current.some(p => p.id === draft.id)
      ? current.map(p => p.id === draft.id ? draft : p) : [...current, draft]);
    setActive(draft.id);
    setEdit(false);
  };
  const applyPreset = (profile: Profile) => {
    setProfiles(current => current.some(p => p.id === profile.id)
      ? current.map(p => p.id === profile.id ? profile : p) : [...current, profile]);
    setActive(profile.id);
  };
  const field = (label: string, key: "accent" | "surface" | "text" | "muted" | "border" | "glass") => (
    <label key={key} className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-white/75">
      {label}<input type="color" value={draft[key].startsWith("#") ? draft[key] : "#64748b"}
        onChange={e => patch(key, e.target.value)} className="h-7 w-10 bg-transparent" />
    </label>
  );
  const isPreset = (id: string) => PRESETS.some(p => p.id === id);

  return (
    <section className="rounded-2xl border border-white/[0.09] bg-white/[0.045] p-5 backdrop-blur-xl">
      {!edit ? <>
        <div className="flex items-center justify-between gap-3">
          <div><div className="text-sm font-semibold text-white">Profils d’apparence</div>
            <p className="mt-1 text-xs text-white/45">Retrouve les ambiances d’origine et applique un style en un clic.</p></div>
          <button onClick={() => begin({ ...base, id: crypto.randomUUID(), name: "Nouveau profil" })}
            className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-zinc-950"><Plus size={14} />Créer un profil</button>
        </div>
        <p className="mt-5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/45">Profils par défaut · application en un clic</p>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {PRESETS.map(p => <div key={p.id} className={`rounded-xl border p-3 ${active === p.id ? "border-white/35 bg-white/[0.07]" : "border-white/10 bg-white/[0.025]"}`}>
            <div className="flex gap-1">{p.charts.map((c, i) => <i key={i} className="h-2 flex-1 rounded-full" style={{ background: c }} />)}</div>
            <div className="mt-2 flex items-center justify-between gap-2"><b className="truncate text-sm text-white">{p.name}</b>
              <button onClick={() => applyPreset(p)} className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-[10px] font-semibold text-white hover:bg-white/20">{active === p.id ? "Actif" : "Appliquer"}</button></div>
            <button onClick={() => begin(p)} className="mt-2 text-[10px] text-white/45 hover:text-white/80">Personnaliser ce profil</button>
          </div>)}
        </div>
        {profiles.some(p => !isPreset(p.id)) && <>
          <p className="mt-5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/45">Mes profils</p>
          <div className="grid gap-2 sm:grid-cols-2">{profiles.filter(p => !isPreset(p.id)).map(p =>
            <div key={p.id} className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
              <div className="flex gap-1">{p.charts.map((c, i) => <i key={i} className="h-2 flex-1 rounded-full" style={{ background: c }} />)}</div>
              <div className="mt-2 flex items-center justify-between gap-2"><b className="truncate text-sm text-white">{p.name}</b>
                <div className="flex gap-1">
                  <button onClick={() => setActive(p.id)} className="rounded-full bg-white/10 px-2 py-1 text-[10px] text-white">Appliquer</button>
                  <button onClick={() => begin(p)} className="rounded-full bg-white/10 px-2 py-1 text-[10px] text-white">Modifier</button>
                  <button aria-label="Dupliquer" onClick={() => begin({ ...p, id: crypto.randomUUID(), name: p.name + " (copie)" })} className="p-1 text-white/60"><Copy size={13} /></button>
                  <button aria-label="Supprimer" onClick={() => { const rest = profiles.filter(x => x.id !== p.id); setProfiles(rest); if (active === p.id) setActive(base.id); }} className="p-1 text-white/60"><Trash2 size={13} /></button>
                </div>
              </div>
            </div>)}</div>
        </>}
      </> : <>
        <div className="flex justify-between"><button onClick={() => setEdit(false)} className="flex items-center gap-2 text-xs text-white/65"><ArrowLeft size={14} />Retour aux profils</button>
          <button onClick={() => setDraft({ ...base, id: draft.id, name: draft.name })} className="flex items-center gap-1 text-xs text-white/50"><RotateCcw size={13} />Réinitialiser</button></div>
        <div className="mt-4 flex flex-col gap-5">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <label className="text-xs text-white/55">Nom<input value={draft.name} onChange={e => patch("name", e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-black/20 px-3 text-white" /></label>
            <label className="text-xs text-white/55">Police<select value={draft.font} onChange={e => patch("font", e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-black/20 px-3 text-white"><option>Inter</option><option>Segoe UI</option><option>Arial</option><option>Roboto</option><option>system-ui</option><option>Georgia</option><option>Trebuchet MS</option></select></label>
            {field("Accent et actions", "accent")}{field("Surfaces", "surface")}{field("Texte principal", "text")}{field("Texte secondaire", "muted")}{field("Contours", "border")}{field("Teinte du verre", "glass")}
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <label className="block text-xs text-white/55">Opacité des surfaces · {Math.round(draft.surfaceOpacity * 100)}%<input type="range" min="0.02" max="0.24" step="0.01" value={draft.surfaceOpacity} onChange={e => patch("surfaceOpacity", Number(e.target.value))} className="mt-2 w-full accent-white" /></label>
            <label className="block text-xs text-white/55">Opacité des contours · {Math.round(draft.borderOpacity * 100)}%<input type="range" min="0.04" max="0.5" step="0.01" value={draft.borderOpacity} onChange={e => patch("borderOpacity", Number(e.target.value))} className="mt-2 w-full accent-white" /></label>
            <label className="block text-xs text-white/55">Transparence du verre · {Math.round(draft.glassOpacity * 100)}%<input type="range" min="0.04" max="0.42" step="0.01" value={draft.glassOpacity} onChange={e => patch("glassOpacity", Number(e.target.value))} className="mt-2 w-full accent-white" /></label>
          </div>
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/45">Palette des graphiques</p>
            <div className="grid grid-cols-5 gap-2">{draft.charts.map((c, i) => <label key={i} className="rounded-lg bg-white/[0.04] p-2 text-center text-[10px] text-white/50"><input type="color" value={c} onChange={e => setDraft(p => ({ ...p, charts: p.charts.map((v, j) => i === j ? e.target.value : v) as Profile["charts"] }))} className="h-8 w-full bg-transparent" />{i + 1}</label>)}</div>
          </div>
          <div className="flex justify-end gap-2"><button onClick={() => setEdit(false)} className="rounded-full bg-white/10 px-4 py-2 text-xs text-white">Annuler</button>
            <button onClick={save} className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-zinc-950"><Save size={13} />Enregistrer et appliquer</button></div>
          <div className="border-t border-white/10 pt-5">
            <div className="mb-3"><p className="text-xs font-semibold uppercase tracking-wider text-white/55">Aperçu réel · taille naturelle</p>
              <p className="mt-1 text-[11px] text-white/40">Composant de statistiques de l’application, affiché à sa largeur normale sans réduction ni mise à l’échelle.</p></div>
            <div className="w-full min-w-0 rounded-2xl border p-5" style={{ background: tint(draft.glass, draft.glassOpacity), borderColor: tint(draft.border, draft.borderOpacity), fontFamily: draft.font, color: draft.text }}>
              <div className="mb-4 flex items-center justify-between gap-3"><div><b className="text-sm">Activité récente</b><p className="text-xs" style={{ color: draft.muted }}>Aperçu des composants réels du launcher</p></div>
                <span className="rounded-full px-3 py-1 text-[10px]" style={{ background: tint(draft.surface, draft.surfaceOpacity), color: draft.accent }}>Aperçu</span></div>
              <div className="w-full min-w-0" style={{ "--gl-chart-1": draft.charts[0], "--gl-chart-2": draft.charts[1], "--gl-chart-3": draft.charts[2], "--gl-chart-4": draft.charts[3], "--gl-chart-5": draft.charts[4] } as unknown as CSSProperties}>
                <ActivityKpiGrid games={gamesPreview} localGames={gamesPreview} dailyTotals={analytics.daily_totals} gameDailyMinutes={analytics.game_daily_minutes} gameLifetimeMinutes={analytics.game_lifetime_minutes ?? {}} dailySessionCounts={analytics.daily_session_counts ?? {}} palette="mono" />
              </div>
            </div>
          </div>
        </div>
      </>}
    </section>
  );
}
