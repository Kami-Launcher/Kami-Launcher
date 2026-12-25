import { tr } from "../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Copy, Download, Eye, Pencil, Plus, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { motion } from "framer-motion";
import type { Game, PlaytimeAnalytics } from "../types";
import { ColorDot } from "./ColorDot";
import { notifyThemeChanged } from "../lib/themeScope";
import { fontStack, fontTracking } from "../lib/fonts";
import { ActivityKpiGrid, PerGameInteractiveChart, PlaytimeByHourHeatmap, RecentSessionsList } from "./StatsCharts";

/** General colour palette of a theme (accent, surfaces, dock, text…), independent from the chart/heatmap colours. */
function ThemePalette({ p, className = "", onPick }: { p: Profile; className?: string; onPick?: (key: "accent" | "surface" | "glass" | "dock" | "text" | "selectionBg" | "dots", color: string) => void }) {
  const chips: [string, string, "accent" | "surface" | "glass" | "dock" | "text" | "selectionBg" | "dots"][] = [
    [tr("Accent"), p.accent, "accent"], [tr("Surface"), p.surface, "surface"], [tr("Verre"), p.glass, "glass"], ["Dock", p.dock || "#08090d", "dock"],
    [tr("Texte"), p.text, "text"], [tr("Sélection"), p.selectionBg || p.accent, "selectionBg"], [tr("Pastilles"), p.dots || p.muted, "dots"],
  ];
  if (onPick) {
    // Editor: each round chip is a colour picker for its colour.
    return (
      <div className={`flex flex-wrap items-center gap-3 ${className}`}>
        {chips.map(([name, color, key]) => (
          <label key={key} title={`${name} : cliquer pour changer`} className="flex cursor-pointer items-center gap-2 text-xs text-white/70">
            <ColorDot value={color} onChange={(c) => onPick(key, c)} label={`${name} : choisir la couleur`} />
            {name}
          </label>
        ))}
      </div>
    );
  }
  // Display mode: four different colours at most, so the dots show the variety of the theme rather than repeats.
  const seen = new Set<string>();
  const shown: [string, string][] = [];
  for (const [name, color] of [...chips.map(([n, c]) => [n, c] as [string, string]), ...p.charts.map((c, i) => [`Graphique ${i + 1}`, c] as [string, string])]) {
    const key = color.toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(key) || seen.has(key)) continue;
    seen.add(key);
    shown.push([name, color]);
    if (shown.length === 4) break;
  }
  return (
    <div className={`flex items-center gap-1.5 ${className}`} role="img" aria-label={`Palette : ${shown.map(([n, c]) => `${n} ${c}`).join(", ")}`}>
      {shown.map(([name, color]) => (
        <i key={name} title={`${name} ${color}`} className="h-4 w-4 rounded-full border border-white/25" style={{ background: color }} />
      ))}
    </div>
  );
}

/** Square showing the colours that dominate a profile (accent, dock, glass or selection, text). */
function ProfileSwatch({ p, withSelection = false }: { p: Profile; withSelection?: boolean }) {
  return (
    <span className="grid h-12 w-12 flex-none grid-cols-2 overflow-hidden rounded-xl border border-white/15" aria-hidden="true">
      {[p.accent, p.dock || "#08090d", withSelection ? (p.selectionBg || p.accent) : p.glass, p.text].map((color, i) => <i key={i} style={{ background: color }} />)}
    </span>
  );
}

/** Fonts offered in the editor. All are width-matched to the default font, so changing the font never moves the layout. */
const FONT_LIST: [string, string][] = [["Inter", "Par défaut"], ["Nunito", "Nunito"], ["Lora", "Lora"], ["Fredoka", "Fredoka"], ["Comfortaa", "Comfortaa"], ["Quicksand", "Quicksand"], ["DotGothic16", "DotGothic16"], ["Special Elite", "Special Elite"], ["Courier New", "Courier New"], ["Grenze Gotisch", "Grenze Gotisch"]];
const FONT_NAMES = FONT_LIST.map(([name]) => name);

type Profile = {
  id: string; name: string; font: string; accent: string; surface: string;
  surfaceOpacity: number; text: string; muted: string; border: string;
  borderOpacity: number; glass: string; glassOpacity: number;
  charts: [string, string, string, string, string];
  selectionBg: string; selectionText: string; dock: string;
  selectorA: string; selectorB: string; selectorC: string;
  statusOnline: string; statusInGame: string; statusOffline: string; statusDevice: string; dots?: string; trackBg?: string; panelColor?: string; loadingBg?: string;
};
const KEY = "game-launcher.appearance-profiles.v1";
const ACTIVE = "game-launcher.appearance-active.v1";

// Les palettes intégrées sont chargées depuis des fichiers .glprofile.json.
type ProfileFile = { format: string; version: number; profile: Profile };
const presetFiles = import.meta.glob("../appearance-profiles/*.glprofile.json", {
  eager: true,
  import: "default",
}) as Record<string, ProfileFile>;
const PRESETS: Profile[] = Object.entries(presetFiles)
  .filter(([, file]) => file?.format === "game-launcher-appearance-profile" && file.version === 1 && file.profile?.id && file.profile?.name)
  .sort(([a], [b]) => {
    const order = ["mono", "ocean", "sage", "amber", "cncbunni", "lavin"];
    const ai = order.indexOf(a.split("/").pop()?.replace(".glprofile.json", "") || "");
    const bi = order.indexOf(b.split("/").pop()?.replace(".glprofile.json", "") || "");
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b);
  })
  .map(([, file]) => file.profile);
const base = PRESETS.find(p => p.id === "mono") || PRESETS[0];
const read = (): Profile[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    const custom = Array.isArray(saved) ? saved as Profile[] : [];
    // Migration douce : les profils intégrés sont ajoutés sans écraser les profils personnels.
    return [...PRESETS, ...custom.filter(p => !PRESETS.some(preset => preset.id === p.id)).map(p => ({ ...base, ...p, charts: p.charts || base.charts }))];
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
    "font-family": fontStack(p.font), "font-tracking": fontTracking(p.font), accent: p.accent, surface: tint(p.surface, p.surfaceOpacity),
    "text-primary": p.text, "text-secondary": p.muted,
    border: tint(p.border, p.borderOpacity), "glass-tint": tint(p.glass, p.glassOpacity), "glass-solid": p.glass,
    "selection-bg": p.selectionBg || p.accent, "selection-text": p.selectionText || "#101116",
    "dock-bg": p.dock || "#08090d", "selector-a": p.selectorA || p.charts[0],
    "selector-b": p.selectorB || p.charts[1], "selector-c": p.selectorC || p.charts[2],
    "status-online": p.statusOnline || "#38bdf8", "status-ingame": p.statusInGame || "#34d399",
    "status-offline": p.statusOffline || "#71717a", "status-device": p.statusDevice || p.accent, dots: p.dots || p.muted,
  })) root.style.setProperty("--gl-" + key, value);
  if (p.trackBg) root.style.setProperty("--gl-track-bg", p.trackBg);
  else root.style.removeProperty("--gl-track-bg");
  if (p.panelColor) root.style.setProperty("--gl-panel-color", p.panelColor);
  else root.style.removeProperty("--gl-panel-color");
  // Background of the startup screen; without one the launcher picks it by itself (see splashBackground.ts).
  if (p.loadingBg) root.style.setProperty("--gl-loading-bg", p.loadingBg);
  else root.style.removeProperty("--gl-loading-bg");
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

/** Small icon-only action (tooltip on hover). With `confirm`, a check mark pops in for a moment to show it worked. */
function IconAction({ label, onClick, children, confirm = false }: { label: string; onClick: () => void; children: ReactNode; confirm?: boolean }) {
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button type="button" title={done ? tr("Fait !") : label} aria-label={label}
      onClick={() => {
        onClick();
        if (!confirm) return;
        setDone(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setDone(false), 1600);
      }}
      className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.035] transition hover:border-white/20 hover:bg-white/10 ${done ? "text-emerald-300" : "text-white/50 hover:text-white"}`}>
      {done
        ? <motion.span key="done" initial={{ scale: 0.2, opacity: 0, rotate: -40 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 520, damping: 18 }} className="grid place-items-center"><Check size={12} strokeWidth={3} /></motion.span>
        : children}
    </button>
  );
}

/** One profile card: colour square, name, four different colour dots; actions as small icons on the right, in a centred square. */
function ProfileCard({ p, active, custom = false, onSelect, title, actions }: { p: Profile; active: boolean; custom?: boolean; onSelect: () => void; title: string; actions: ReactNode }) {
  return (
    <div className="relative min-w-0">
      <button type="button" title={title} onClick={onSelect} aria-pressed={active}
        className={`flex w-full min-w-0 items-center gap-4 rounded-2xl p-4 pr-[68px] text-left transition ${active ? "bg-white/15 ring-1 ring-white/70 text-white" : "bg-white/[0.05] text-white/70 hover:bg-white/10"}`}>
        <ProfileSwatch p={p} withSelection={custom} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold">{p.name}</span>
            {active && <Check size={14} strokeWidth={2.5} className="shrink-0" aria-label={tr("Actif")} />}
          </span>
          <ThemePalette p={p} className="mt-2" />
        </span>
      </button>
      <div className="absolute right-2 top-2 grid grid-cols-2 place-items-center gap-1">{actions}</div>
    </div>
  );
}

export function AppearanceStudio({ games, analytics }: { games: Game[]; analytics: PlaytimeAnalytics }) {
  const [profiles, setProfiles] = useState<Profile[]>(read);
  const [active, setActive] = useState(() => localStorage.getItem(ACTIVE) || base.id);
  const [edit, setEdit] = useState(false);
  const [importError, setImportError] = useState("");
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem("game-launcher.recent-colors") || "[]");
      return Array.isArray(raw) ? raw.filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 5) : [];
    } catch { return []; }
  });
  const [activeColorKey, setActiveColorKey] = useState<string | null>(null);
  const recentTimer = useRef<number | undefined>(undefined);
  const rememberColor = (color: string) => {
    window.clearTimeout(recentTimer.current);
    recentTimer.current = window.setTimeout(() => {
      setRecent((list) => {
        const next = [color.toLowerCase(), ...list.filter((c) => c.toLowerCase() !== color.toLowerCase())].slice(0, 5);
        try { localStorage.setItem("game-launcher.recent-colors", JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
    }, 700);
  };
  const [draft, setDraft] = useState<Profile>(() => read().find(p => p.id === active) || base);
  useEffect(() => {
    const custom = profiles.filter(p => !PRESETS.some(preset => preset.id === p.id));
    localStorage.setItem(KEY, JSON.stringify(custom));
  }, [profiles]);
  useEffect(() => {
    const profile = profiles.find(p => p.id === active);
    if (profile) { apply(profile); localStorage.setItem(ACTIVE, active); notifyThemeChanged(); }
  }, [profiles, active]);
  // "Voir le rendu": while editing, show the draft on the whole launcher in real time; leaving the editor restores the active profile.
  const [live, setLive] = useState(false);
  useEffect(() => { if (edit && live) apply(draft); }, [draft, edit, live]);
  useEffect(() => {
    if (edit && live) return;
    const profile = profiles.find(p => p.id === active);
    if (profile) apply(profile);
  }, [edit, live]);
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
  // Copies a palette (original or personal) into "Mes profils", numbered so that copies never clash.
  const duplicateProfile = (profile: Profile) => {
    const root = profile.name.replace(/\s+\d+$/, "");
    setProfiles(current => {
      const used = current.filter(x => !isPreset(x.id) && (x.name === root || new RegExp("^" + root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " \\d+$").test(x.name))).length;
      return [...current, { ...profile, id: crypto.randomUUID(), name: `${root} ${used + 1}`, charts: [...profile.charts] as Profile["charts"] }];
    });
  };
  const importProfile = async (file: File) => {
    try {
      const payload: unknown = JSON.parse(await file.text());
      if (!payload || typeof payload !== "object") throw new Error(tr("Fichier JSON invalide."));
      const data = payload as { format?: string; version?: number; profile?: Partial<Profile> };
      if (data.format !== "game-launcher-appearance-profile" || data.version !== 1 || !data.profile || typeof data.profile !== "object") {
        throw new Error(tr("Ce fichier n'est pas un profil Game Launcher compatible (format/version 1)."));
      }
      const incoming = data.profile;
      if (typeof incoming.name !== "string" || !incoming.name.trim() ||
          !Array.isArray(incoming.charts) || incoming.charts.length !== 5 ||
          !incoming.charts.every(color => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color))) {
        throw new Error(tr("Le profil est incomplet ou contient une palette de graphiques invalide."));
      }
      const imported = {
        ...base,
        ...incoming,
        id: crypto.randomUUID(),
        name: incoming.name.trim(),
        charts: [...incoming.charts] as Profile["charts"],
      } as Profile;
      setProfiles(current => [...current, imported]);
      setActive(imported.id);
      setImportError("");
      setEdit(false);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : tr("Impossible d'importer ce fichier."));
    }
  };
  const exportProfile = (profile: Profile) => {
    const payload = {
      format: "game-launcher-appearance-profile",
      version: 1,
      profile,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = profile.name.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "profil";
    link.href = url;
    link.download = `game-launcher-${safeName}.glprofile.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };
  const field = (label: string, key: "accent" | "surface" | "text" | "muted" | "border" | "glass" | "selectionBg" | "selectionText" | "dock" | "selectorA" | "selectorB" | "selectorC" | "statusOnline" | "statusInGame" | "statusOffline" | "statusDevice" | "dots" | "trackBg") => (
    <label key={key} className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-white/75">
      {label}
      <span onClickCapture={() => setActiveColorKey(key)} className="contents">
        <ColorDot value={(draft[key] || "#64748b").startsWith("#") ? draft[key] || "#64748b" : "#64748b"} label={label}
          onChange={c => { patch(key, c); rememberColor(c); }} />
      </span>
    </label>
  );
  const isPreset = (id: string) => PRESETS.some(p => p.id === id);
  const presetDescriptions: Record<string, string> = {
    mono: tr("Un style monochrome sobre, basé sur les nuances de gris et de blanc."),
    ocean: tr("Une ambiance bleue et aquatique, avec des accents cyan."),
    sage: tr("Des tons verts doux et naturels, avec quelques nuances sauge."),
    amber: tr("Une palette chaude dorée et ambrée, plus chaleureuse."),
    cncbunni: tr("Rose pastel : du rose soutenu vers le blanc, sans violet."),
    lavin: tr("Noir et violet profond, textes blancs."),
  };

  return (
    <section className="rounded-2xl border border-white/[0.09] bg-white/[0.045] p-5 backdrop-blur-xl">
      {!edit ? <>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="text-sm font-semibold text-white">{tr("Profils d’apparence")}</div>
            <p className="mt-1 text-xs text-white/45">{tr("Personnalise les couleurs, les surfaces, la typographie et les graphiques du launcher, sans modifier tes données de jeu.")}</p></div>
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex flex-col items-center gap-1">
              <label title={tr("Ajoute un profil d’apparence depuis un fichier .glprofile.json exporté.")} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15">
                <Upload size={14} />Importer un JSON
                <input type="file" accept=".json,.glprofile.json,application/json" className="hidden"
                  onChange={e => { const file = e.currentTarget.files?.[0]; if (file) void importProfile(file); e.currentTarget.value = ""; }} />
              </label>
            </div>
            <div className="flex flex-col items-center gap-1">
              <button title={tr("Ouvre un nouveau profil à personnaliser sans modifier les autres.")} onClick={() => begin({ ...base, id: crypto.randomUUID(), name: tr("Nouveau profil") })}
                className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-zinc-950"><Plus size={14} />{tr("Créer un profil")}</button>
            </div>
          </div>
        </div>
        {importError && <p role="alert" className="mt-3 rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-2 text-xs text-red-200">{importError}</p>}
        <p className="mt-5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/45">{tr("Palettes d’origine · application en un clic")}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PRESETS.map(p => <ProfileCard key={p.id} p={p} active={active === p.id} onSelect={() => applyPreset(p)}
            title={presetDescriptions[p.id] || tr("Applique cette palette au launcher. Cliquer pour l’appliquer.")}
            actions={<>
              <IconAction confirm label={`Exporter ${p.name} en fichier JSON`} onClick={() => exportProfile(p)}><Download size={12} /></IconAction>
              <IconAction confirm label={`Dupliquer ${p.name} dans mes profils`} onClick={() => duplicateProfile(p)}><Copy size={12} /></IconAction>
            </>} />)}
        </div>
        {profiles.some(p => !isPreset(p.id)) && <>
          <p className="mt-5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/45">{tr("Mes profils")}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{profiles.filter(p => !isPreset(p.id)).map(p =>
            <ProfileCard key={p.id} p={p} custom active={active === p.id} onSelect={() => setActive(p.id)} title={tr("Active ce profil dans le launcher.")}
              actions={<>
                <IconAction label={tr("Modifier ce profil")} onClick={() => begin(p)}><Pencil size={14} /></IconAction>
                <IconAction confirm label={`Exporter ${p.name} en fichier JSON`} onClick={() => exportProfile(p)}><Download size={12} /></IconAction>
                <IconAction confirm label={tr("Dupliquer ce profil")} onClick={() => duplicateProfile(p)}><Copy size={12} /></IconAction>
                <IconAction label={tr("Supprimer ce profil")} onClick={() => { const rest = profiles.filter(x => x.id !== p.id); setProfiles(rest); if (active === p.id) setActive(base.id); }}><Trash2 size={12} /></IconAction>
              </>} />)}</div>
        </>}
      </> : <>
        <div className="flex flex-wrap justify-between gap-3">
          <div className="flex flex-col items-start gap-1">
            <button title={tr("Quitte l’éditeur et revient à la liste des profils sans enregistrer les changements.")} onClick={() => setEdit(false)} className="flex items-center gap-2 text-xs text-white/65"><ArrowLeft size={14} />{tr("Retour aux profils")}</button>
          </div>
          <div className="flex flex-col items-end gap-1">
            <button title={tr("Restaure les réglages par défaut de ce profil.")} onClick={() => setDraft({ ...base, id: draft.id, name: draft.name })} className="flex items-center gap-1 text-xs text-white/50"><RotateCcw size={13} />{tr("Réinitialiser")}</button>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-5">
          <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3"><p className="text-xs font-semibold text-white/75">{tr("Ce que modifient les réglages")}</p><p className="mt-1 text-xs leading-relaxed text-white/45">{tr("Accent : boutons et éléments mis en avant. Surfaces : fonds des panneaux. Texte principal et secondaire : hiérarchie et contraste. Contours : séparation des cartes. Teinte et transparence du verre : panneaux translucides. Police : typographie globale. Palette des graphiques : courbes, barres et calendrier d’activité.")}</p></div>
          {recent.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/55">
              <span>Couleurs récentes{activeColorKey ? "" : tr(" (clique d’abord sur une couleur à modifier)")}</span>
              {recent.map(color => (
                <button key={color} type="button" title={color} aria-label={`Couleur récente ${color}`} disabled={!activeColorKey}
                  onClick={() => { if (activeColorKey) patch(activeColorKey as keyof Profile, color); }}
                  className="h-6 w-6 rounded-full border border-white/25 disabled:opacity-40" style={{ background: color }} />
              ))}
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs leading-4 text-white/55"><span className="pl-3">{tr("Nom")}</span><input value={draft.name} onChange={e => patch("name", e.target.value)} className="h-9 w-full rounded-lg border border-white/10 bg-black/20 px-3 text-white" /></label>
            <label className="flex flex-col gap-1 text-xs leading-4 text-white/55"><span className="pl-3">{tr("Police")}</span><span className="relative block"><select value={draft.font} onChange={e => patch("font", e.target.value)} style={{ fontFamily: fontStack(draft.font) }} className="block h-9 w-full appearance-none rounded-lg border border-white/10 bg-black/20 pl-3 pr-10 text-white">
              {!FONT_NAMES.includes(draft.font) && <option value={draft.font}>{draft.font}</option>}
              {FONT_LIST.map(([name, label]) => <option key={name} value={name} style={{ fontFamily: fontStack(name) }}>{tr(label)}</option>)}
            </select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" /></span></label>
            {field(tr("Accent et actions"), "accent")}{field(tr("Surfaces"), "surface")}{field(tr("Texte principal"), "text")}{field(tr("Texte secondaire"), "muted")}{field(tr("Contours"), "border")}{field(tr("Teinte du verre"), "glass")}
            {field(tr("Fond de sélection"), "selectionBg")}{field(tr("Texte de sélection"), "selectionText")}{field(tr("Fond du dock"), "dock")}
            {field(tr("Sélecteur · couleur 1"), "selectorA")}{field(tr("Sélecteur · couleur 2"), "selectorB")}{field(tr("Sélecteur · couleur 3"), "selectorC")}
            {field(tr("Statut · en ligne"), "statusOnline")}{field(tr("Statut · en jeu"), "statusInGame")}{field(tr("Statut · hors ligne"), "statusOffline")}{field(tr("Statut · cet appareil"), "statusDevice")}{field(tr("Pastilles rondes (séparateurs)"), "dots")}{field(tr("Fond des pastilles non sélectionnées (docks, sélecteurs)"), "trackBg")}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-white/75">
              <span>{tr("Fond de l'écran de chargement")}<span className="ml-1.5 text-[10px] text-white/40">{draft.loadingBg ? "" : tr("automatique")}</span></span>
              <span className="flex items-center gap-2">
                {draft.loadingBg && <button type="button" onClick={() => patch("loadingBg", "")} className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] text-white/70 hover:bg-white/15 hover:text-white">{tr("Automatique")}</button>}
                <span onClickCapture={() => setActiveColorKey("loadingBg")} className="contents">
                  <ColorDot value={draft.loadingBg && draft.loadingBg.startsWith("#") ? draft.loadingBg : "#08090d"} label={tr("Fond de l'écran de chargement")}
                    onChange={c => { patch("loadingBg", c); rememberColor(c); }} />
                </span>
              </span>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <label className="block text-xs text-white/55">Opacité des surfaces · {Math.round(draft.surfaceOpacity * 100)}%<input type="range" min="0.02" max="0.24" step="0.01" value={draft.surfaceOpacity} onChange={e => patch("surfaceOpacity", Number(e.target.value))} className="mt-2 w-full accent-white" /></label>
            <label className="block text-xs text-white/55">Opacité des contours · {Math.round(draft.borderOpacity * 100)}%<input type="range" min="0.04" max="0.5" step="0.01" value={draft.borderOpacity} onChange={e => patch("borderOpacity", Number(e.target.value))} className="mt-2 w-full accent-white" /></label>
            <label className="block text-xs text-white/55">Transparence du verre · {Math.round(draft.glassOpacity * 100)}%<input type="range" min="0.04" max="0.42" step="0.01" value={draft.glassOpacity} onChange={e => patch("glassOpacity", Number(e.target.value))} className="mt-2 w-full accent-white" /></label>
          </div>
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/45">{tr("Palette générale du thème")}</p><ThemePalette p={draft} className="mb-4" onPick={(key, color) => patch(key, color)} />
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/45">{tr("Palette des graphiques (activité, cartes de chaleur)")}</p>
            <div className="flex flex-wrap items-center gap-4">{draft.charts.map((c, i) => <label key={i} className="flex cursor-pointer items-center gap-2 text-xs text-white/55"><ColorDot value={c} onChange={val => setDraft(p => ({ ...p, charts: p.charts.map((v, j) => i === j ? val : v) as Profile["charts"] }))} label={`Couleur du graphique ${i + 1}`} />{i + 1}</label>)}</div>
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <div className="flex flex-col items-end gap-1">
              <button title={tr("Ferme l’éditeur sans enregistrer les modifications en cours.")} onClick={() => setEdit(false)} className="rounded-full bg-white/10 px-4 py-2 text-xs text-white">{tr("Annuler")}</button>
            </div>
            <div className="flex flex-col items-end gap-1">
              <button type="button" aria-pressed={live} onClick={() => setLive(v => !v)}
                title={tr("Applique tes réglages en direct sur tout le launcher, sans enregistrer. « Annuler » remet le profil actif.")}
                className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-xs text-white">
                <Eye size={13} />Voir le rendu{live ? tr(" : activé") : ""}
              </button>
            </div>
            <div className="flex flex-col items-end gap-1">
              <button title={tr("Sauvegarde tes réglages et active ce profil dans le launcher.")} onClick={save} className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-zinc-950"><Save size={13} />{tr("Enregistrer et appliquer")}</button>
            </div>
          </div>
          <div className="border-t border-white/10 pt-5">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div><p className="text-xs font-semibold uppercase tracking-wider text-white/55">{tr("Aperçu interactif · mise à jour instantanée")}</p>
                <p className="mt-1 text-[11px] text-white/40">{tr("Les réglages actualisent cette maquette immédiatement. Elle réutilise les cartes et graphiques réels du launcher, avec tes données de jeu quand elles sont disponibles.")}</p></div>
              <span className="rounded-full px-3 py-1 text-[10px] font-semibold" style={{ background: draft.selectionBg || draft.accent, color: draft.selectionText || "#101116" }}>{tr("Style en cours")}</span>
            </div>
            <div className="gl-custom-appearance w-full min-w-0 space-y-4 rounded-2xl border p-4 sm:p-5"
              style={{
                fontFamily: fontStack(draft.font), letterSpacing: fontTracking(draft.font), color: draft.text,
                backgroundColor: tint(draft.glass, draft.glassOpacity),
                borderColor: tint(draft.border, draft.borderOpacity),
                "--gl-font-family": fontStack(draft.font), "--gl-font-tracking": fontTracking(draft.font), "--gl-accent": draft.accent,
                "--gl-surface": tint(draft.surface, draft.surfaceOpacity),
                "--gl-text-primary": draft.text, "--gl-text-secondary": draft.muted,
                "--gl-border": tint(draft.border, draft.borderOpacity),
                "--gl-glass-tint": tint(draft.glass, draft.glassOpacity),
                "--gl-selection-bg": draft.selectionBg || draft.accent, "--gl-selection-text": draft.selectionText || "#101116",
                "--gl-dock-bg": draft.dock || "#08090d", "--gl-selector-a": draft.selectorA || draft.charts[0],
                "--gl-selector-b": draft.selectorB || draft.charts[1], "--gl-selector-c": draft.selectorC || draft.charts[2],
                "--gl-status-online": draft.statusOnline || "#38bdf8", "--gl-status-ingame": draft.statusInGame || "#34d399",
                "--gl-status-offline": draft.statusOffline || "#71717a", "--gl-status-device": draft.statusDevice || draft.accent,
                "--gl-dots": draft.dots || draft.muted,
                ...(draft.trackBg ? { "--gl-track-bg": draft.trackBg } : {}),
                "--gl-chart-1": draft.charts[0], "--gl-chart-2": draft.charts[1],
                "--gl-chart-3": draft.charts[2], "--gl-chart-4": draft.charts[3],
                "--gl-chart-5": draft.charts[4],
                "--gl-heat-1": draft.charts[0], "--gl-heat-2": draft.charts[1],
                "--gl-heat-3": draft.charts[2], "--gl-heat-4": draft.charts[3],
                "--gl-heat-5": draft.charts[4],
              } as unknown as CSSProperties}>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3" style={{ background: tint(draft.surface, draft.surfaceOpacity), borderColor: tint(draft.border, draft.borderOpacity) }}>
                <div><p className="text-sm font-semibold">{tr("Vue d’ensemble")}</p><p className="mt-0.5 flex items-center gap-2 text-xs" style={{ color: draft.muted }}>{tr("Barre d’actions")}<span className="gl-dot h-1 w-1 rounded-full" />{tr("État")}<span className="gl-dot h-1 w-1 rounded-full" />{tr("Pastilles rondes")}</p></div>
                <div className="flex flex-wrap gap-2"><span className="rounded-full px-3 py-1.5 text-xs font-semibold" style={{ background: draft.selectionBg || draft.accent, color: draft.selectionText || "#101116" }}>{tr("Sélectionné")}</span><span className="rounded-full px-3 py-1.5 text-xs font-semibold" style={{ background: draft.accent, color: "#101116" }}>{tr("Action principale")}</span><span className="rounded-full border px-3 py-1.5 text-xs" style={{ borderColor: tint(draft.border, draft.borderOpacity), color: draft.text }}>{tr("Favoris")}</span></div>
              </div>
              <div className="min-w-0 [&>div:last-child]:!grid-cols-2"><p className="mb-2 text-xs font-semibold">{tr("Indicateurs d’activité")}</p>
                <ActivityKpiGrid games={gamesPreview} localGames={gamesPreview} dailyTotals={analytics.daily_totals} gameDailyMinutes={analytics.game_daily_minutes} gameLifetimeMinutes={analytics.game_lifetime_minutes ?? {}} dailySessionCounts={analytics.daily_session_counts ?? {}} palette="mono" /></div>
              <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
                <div className="min-w-0 rounded-xl border p-3" style={{ borderColor: tint(draft.border, draft.borderOpacity), background: tint(draft.surface, draft.surfaceOpacity) }}>
                  <p className="mb-3 text-xs font-semibold">{tr("Temps de jeu par titre")}</p>
                  <PerGameInteractiveChart games={gamesPreview} gameDailyMinutes={analytics.game_daily_minutes} gameLifetimeMinutes={analytics.game_lifetime_minutes ?? {}} palette="mono" />
                </div>
                {/* Right column: everything else stacked under the habits, so the preview stays compact with no empty gap. */}
                <div className="min-w-0">
                  <div className="flex flex-col gap-3">
                    <div className="min-w-0 overflow-hidden rounded-2xl border [&>div]:!rounded-none [&>div]:!bg-transparent [&>div]:!p-3" style={{ borderColor: tint(draft.border, draft.borderOpacity), background: tint(draft.surface, draft.surfaceOpacity) }}>
                      <PlaytimeByHourHeatmap hourlyMatrix={analytics.hourly_matrix} palette="mono" />
                    </div>
                    {analytics.recent_sessions.length > 0 && <div className="min-w-0 overflow-hidden rounded-2xl border [&>div]:!rounded-none [&>div]:!bg-transparent [&>div]:!p-3" style={{ borderColor: tint(draft.border, draft.borderOpacity), background: tint(draft.surface, draft.surfaceOpacity) }}>
                      <RecentSessionsList sessions={analytics.recent_sessions.slice(0, 2)} games={gamesPreview} />
                    </div>}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border p-3" style={{ borderColor: tint(draft.border, draft.borderOpacity), background: tint(draft.surface, draft.surfaceOpacity) }}>
                      <p className="mb-2 text-xs font-semibold">{tr("Dock et navigation")}</p>
                      <div className="inline-flex items-center gap-1 rounded-full p-1.5" style={{ background: draft.dock || "#08090d" }}>
                        <span className="grid h-8 w-8 place-items-center rounded-full text-xs" style={{ background: draft.selectionBg || draft.accent, color: draft.selectionText || "#101116" }}>⌂</span>
                        <span className="grid h-8 w-8 place-items-center rounded-full text-xs" style={{ color: draft.muted }}>▦</span>
                        <span className="grid h-8 w-8 place-items-center rounded-full text-xs" style={{ color: draft.muted }}>⚙</span>
                      </div>
                      <p className="mt-2 text-[10px]" style={{ color: draft.muted }}>{tr("Fond du dock · couleur et texte de l’élément sélectionné")}</p>
                    </div>
                    <div className="rounded-xl border p-3" style={{ borderColor: tint(draft.border, draft.borderOpacity), background: tint(draft.surface, draft.surfaceOpacity) }}>
                      <p className="mb-2 text-xs font-semibold">{tr("Sélecteur à trois états")}</p>
                      <div className="flex overflow-hidden rounded-lg">
                        <span className="flex-1 py-2 text-center text-[10px] font-semibold" style={{ background: draft.selectorA || draft.charts[0], color: "#101116" }}>{tr("Option 1")}</span>
                        <span className="flex-1 py-2 text-center text-[10px] font-semibold" style={{ background: draft.selectorB || draft.charts[1], color: "#101116" }}>{tr("Option 2")}</span>
                        <span className="flex-1 py-2 text-center text-[10px] font-semibold" style={{ background: draft.selectorC || draft.charts[2], color: "#101116" }}>{tr("Option 3")}</span>
                      </div>
                      <p className="mt-2 text-[10px]" style={{ color: draft.muted }}>{tr("Chaque état possède sa propre couleur.")}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3" style={{ borderColor: tint(draft.border, draft.borderOpacity), background: tint(draft.surface, draft.surfaceOpacity) }}>
                    <div><p className="text-xs font-semibold">{tr("État des composants")}</p><p className="mt-0.5 text-[11px]" style={{ color: draft.muted }}>{tr("Texte secondaire, contour, surface et accent")}</p></div>
                    <div className="flex flex-wrap items-center gap-2"><span className="rounded-full px-2.5 py-1 text-[10px]" style={{ background: tint(draft.statusOnline || "#38bdf8", .16), color: draft.statusOnline || "#38bdf8" }}>{tr("En ligne")}</span><span className="rounded-full px-2.5 py-1 text-[10px]" style={{ background: tint(draft.statusInGame || "#34d399", .16), color: draft.statusInGame || "#34d399" }}>{tr("En jeu")}</span><span className="rounded-full px-2.5 py-1 text-[10px]" style={{ background: tint(draft.statusOffline || "#71717a", .16), color: draft.statusOffline || "#71717a" }}>{tr("Hors ligne")}</span><span className="rounded-full px-2.5 py-1 text-[10px]" style={{ background: tint(draft.statusDevice || draft.accent, .16), color: draft.statusDevice || draft.accent }}>{tr("Cet appareil")}</span><span className="gl-track inline-flex rounded-full bg-white/[0.06] p-0.5 text-[10px]"><span className="rounded-full px-2.5 py-1 font-semibold" style={{ background: draft.selectionBg || draft.accent, color: draft.selectionText || "#101116" }}>{tr("Choisi")}</span><span className="rounded-full px-2.5 py-1" style={{ color: draft.muted }}>{tr("Autre")}</span></span></div>
                  </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </>}
    </section>
  );
}
