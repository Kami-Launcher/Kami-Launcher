import { useMemo, useState } from "react";
import { Check, ChevronLeft, Copy, Plus, RotateCcw, Trash2 } from "lucide-react";
import type {
  AppearanceElementColors,
  AppearanceProfile,
  AppSettings,
  Game,
  LauncherPreferences,
  PlaytimeAnalytics,
} from "../types";
import { useI18n } from "../lib/i18n";
import {
  appearanceProfileToCssVariables,
  createDefaultAppearanceProfile,
  getActiveAppearanceProfile,
  getAppearanceProfiles,
  toActivityChartPalette,
} from "../lib/appearanceProfiles";
import { ActivityHeatmap } from "./ActivityHeatmap";
import {
  ActivityKpiGrid,
  PerGameInteractiveChart,
} from "./StatsCharts";

interface AppearanceProfilesViewProps {
  settings: AppSettings;
  games: Game[];
  analytics: PlaytimeAnalytics;
  onUpdatePreferences: (patch: Partial<LauncherPreferences>) => Promise<void>;
  onBack: () => void;
}

const COLOR_GROUPS: {
  title: string;
  fields: { key: keyof AppearanceElementColors; label: string }[];
}[] = [
  {
    title: "Surfaces",
    fields: [
      { key: "background", label: "Fond principal" },
      { key: "surface", label: "Panneaux et cartes" },
      { key: "surface_elevated", label: "Surfaces surélevées" },
      { key: "border", label: "Contours et séparateurs" },
    ],
  },
  {
    title: "Texte",
    fields: [
      { key: "text", label: "Texte principal" },
      { key: "text_muted", label: "Texte secondaire" },
    ],
  },
  {
    title: "Accent et actions",
    fields: [
      { key: "accent", label: "Couleur d'accent" },
      { key: "accent_foreground", label: "Texte sur accent" },
      { key: "button", label: "Boutons principaux" },
      { key: "button_text", label: "Texte des boutons" },
    ],
  },
  {
    title: "Contrôles et navigation",
    fields: [
      { key: "input", label: "Fond des champs" },
      { key: "input_text", label: "Texte des champs" },
      { key: "nav_active", label: "Navigation active" },
      { key: "nav_inactive", label: "Navigation inactive" },
    ],
  },
  {
    title: "États",
    fields: [
      { key: "success", label: "Succès" },
      { key: "warning", label: "Avertissement" },
      { key: "danger", label: "Erreur" },
    ],
  },
];

const FONT_OPTIONS = [
  { value: "Inter", label: "Inter" },
  { value: "Segoe UI", label: "Segoe UI" },
  { value: "system-ui", label: "System UI" },
  { value: "Arial", label: "Arial" },
  { value: "Trebuchet MS", label: "Trebuchet MS" },
  { value: "Georgia", label: "Georgia" },
  { value: "Courier New", label: "Courier New" },
];

function cloneProfile(profile: AppearanceProfile, id: string, name: string): AppearanceProfile {
  return {
    ...profile,
    id,
    name,
    colors: { ...profile.colors },
    chart_colors: [...profile.chart_colors] as AppearanceProfile["chart_colors"],
    heatmap_colors: [...profile.heatmap_colors] as AppearanceProfile["heatmap_colors"],
  };
}

export function AppearanceProfilesView({
  settings,
  games,
  analytics,
  onUpdatePreferences,
  onBack,
}: AppearanceProfilesViewProps) {
  const { pick } = useI18n();
  const savedProfiles = useMemo(() => getAppearanceProfiles(settings), [settings.appearance_profiles, settings.accent_palette]);
  const savedActive = getActiveAppearanceProfile(settings);
  const [profiles, setProfiles] = useState<AppearanceProfile[]>(() =>
    savedProfiles.map((profile) => cloneProfile(profile, profile.id, profile.name))
  );
  const [selectedId, setSelectedId] = useState(savedActive.id);
  const [activeId, setActiveId] = useState(savedActive.id);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedProfile = profiles.find((profile) => profile.id === selectedId) ?? profiles[0];
  const activityPalette = selectedProfile ? toActivityChartPalette(selectedProfile) : toActivityChartPalette(createDefaultAppearanceProfile());
  const previewGames = useMemo(
    () => games.filter((game) => !(settings.stats_excluded_game_ids ?? []).includes(game.id)).slice(0, 8),
    [games, settings.stats_excluded_game_ids]
  );

  const updateSelected = (update: (profile: AppearanceProfile) => AppearanceProfile) => {
    setProfiles((current) =>
      current.map((profile) => profile.id === selectedId ? update(profile) : profile)
    );
    setNotice(null);
  };

  const updateColor = (key: keyof AppearanceElementColors, value: string) => {
    updateSelected((profile) => ({
      ...profile,
      colors: { ...profile.colors, [key]: value },
    }));
  };

  const addProfile = () => {
    const source = selectedProfile ?? createDefaultAppearanceProfile(settings.accent_palette ?? "mono");
    const id = `appearance-${Date.now().toString(36)}`;
    const profile = cloneProfile(
      source,
      id,
      pick(`Mon profil ${profiles.length + 1}`, `My profile ${profiles.length + 1}`)
    );
    setProfiles((current) => [...current, profile]);
    setSelectedId(id);
    setNotice(null);
  };

  const duplicateProfile = () => {
    if (!selectedProfile) return;
    const id = `appearance-${Date.now().toString(36)}`;
    const profile = cloneProfile(
      selectedProfile,
      id,
      pick(`${selectedProfile.name} — copie`, `${selectedProfile.name} — copy`)
    );
    setProfiles((current) => [...current, profile]);
    setSelectedId(id);
    setNotice(null);
  };

  const deleteProfile = () => {
    if (!selectedProfile || profiles.length <= 1) return;
    const remaining = profiles.filter((profile) => profile.id !== selectedId);
    const next = remaining[0];
    setProfiles(remaining);
    setSelectedId(next.id);
    if (activeId === selectedId) setActiveId(next.id);
    setNotice(null);
  };

  const resetSelectedColors = () => {
    if (!selectedProfile) return;
    const defaults = createDefaultAppearanceProfile();
    updateSelected((profile) => ({
      ...profile,
      font_family: defaults.font_family,
      colors: { ...defaults.colors },
      chart_colors: [...defaults.chart_colors] as AppearanceProfile["chart_colors"],
      heatmap_colors: [...defaults.heatmap_colors] as AppearanceProfile["heatmap_colors"],
      glass_tint: defaults.glass_tint,
      glass_tint_strength: defaults.glass_tint_strength,
    }));
  };

  const saveAndApply = async () => {
    if (!selectedProfile) return;
    setSaving(true);
    setNotice(null);
    const normalizedProfiles = profiles.map((profile, index) => ({
      ...profile,
      name: profile.name.trim() || `${pick("Profil", "Profile")} ${index + 1}`,
    }));
    try {
      await onUpdatePreferences({
        appearance_profiles: normalizedProfiles,
        active_appearance_profile_id: selectedId,
      });
      setProfiles(normalizedProfiles);
      setActiveId(selectedId);
      setNotice(pick("Profil enregistré et appliqué.", "Profile saved and applied."));
    } catch (error) {
      setNotice(`${pick("Échec de l'enregistrement", "Could not save profile")}: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };

  if (!selectedProfile) return null;

  const label = (fr: string, en: string) => pick(fr, en);
  const renderColorField = (field: { key: keyof AppearanceElementColors; label: string }) => (
    <label key={field.key} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-black/10 px-3 py-2.5">
      <span className="min-w-0 text-xs text-white/75">{field.label}</span>
      <span className="flex shrink-0 items-center gap-2">
        <code className="text-[10px] text-white/40">{selectedProfile.colors[field.key].toUpperCase()}</code>
        <input
          type="color"
          value={selectedProfile.colors[field.key]}
          aria-label={field.label}
          onChange={(event) => updateColor(field.key, event.target.value)}
          className="h-8 w-10 cursor-pointer rounded-md border border-white/15 bg-transparent p-0.5"
        />
      </span>
    </label>
  );

  return (
    <div className="flex flex-col gap-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.05] text-white/70 transition hover:bg-white/10 hover:text-white"
            aria-label={label("Retour à Apparence", "Back to Appearance")}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-white">{label("Profils d'apparence", "Appearance profiles")}</h3>
            <p className="mt-0.5 text-xs text-white/45">
              {label("Créez plusieurs identités visuelles et appliquez-les à toute l'interface.", "Create visual themes and apply them across the entire interface.")}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void saveAndApply()}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-xs font-bold text-zinc-950 transition hover:bg-white/90 disabled:opacity-50"
        >
          <Check className="h-3.5 w-3.5" />
          {saving ? label("Enregistrement…", "Saving…") : label("Enregistrer et appliquer", "Save and apply")}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] p-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
              {label("Mes profils", "My profiles")}
            </div>
            <button
              type="button"
              onClick={addProfile}
              disabled={profiles.length >= 32}
              title={profiles.length >= 32 ? label("Limite de 32 profils", "32 profile limit") : label("Créer un profil", "Create profile")}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-white/75 transition hover:bg-white/[0.15] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {profiles.map((profile) => {
              const selected = profile.id === selectedId;
              const active = profile.id === activeId;
              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => { setSelectedId(profile.id); setNotice(null); }}
                  aria-pressed={selected}
                  className={`flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition ${selected ? "border-white/25 bg-white/[0.10]" : "border-transparent bg-black/10 hover:bg-white/[0.05]"}`}
                >
                  <span className="grid h-7 w-7 shrink-0 grid-cols-2 overflow-hidden rounded-lg border border-white/10">
                    <i style={{ background: profile.colors.background }} />
                    <i style={{ background: profile.colors.accent }} />
                    <i style={{ background: profile.glass_tint }} />
                    <i style={{ background: profile.colors.text }} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-white">{profile.name}</span>
                    <span className="mt-0.5 block text-[9px] text-white/40">
                      {active ? label("Profil actif", "Active profile") : label("Personnalisable", "Customizable")}
                    </span>
                  </span>
                  {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-300" />}
                </button>
              );
            })}
          </div>
          <div className="mt-auto grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3">
            <button
              type="button"
              onClick={duplicateProfile}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-white/[0.06] text-[10px] font-semibold text-white/65 transition hover:bg-white/10 hover:text-white"
            >
              <Copy className="h-3 w-3" />
              {label("Dupliquer", "Duplicate")}
            </button>
            <button
              type="button"
              onClick={deleteProfile}
              disabled={profiles.length <= 1}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-rose-400/[0.06] text-[10px] font-semibold text-rose-200/75 transition hover:bg-rose-400/10 disabled:cursor-not-allowed disabled:opacity-25"
            >
              <Trash2 className="h-3 w-3" />
              {label("Supprimer", "Delete")}
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col gap-4">
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className="min-w-[220px] flex-1 space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-white/40">
                  {label("Nom du profil", "Profile name")}
                </span>
                <input
                  value={selectedProfile.name}
                  maxLength={40}
                  onChange={(event) => updateSelected((profile) => ({ ...profile, name: event.target.value }))}
                  className="h-10 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none transition focus:border-white/25"
                  placeholder={label("Ex. : OLED violet", "e.g. OLED violet")}
                />
              </label>
              <label className="min-w-[180px] space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-white/40">
                  {label("Police de caractères", "Font family")}
                </span>
                <select
                  value={selectedProfile.font_family}
                  onChange={(event) => updateSelected((profile) => ({ ...profile, font_family: event.target.value }))}
                  className="h-10 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-xs text-white outline-none focus:border-white/25"
                >
                  {FONT_OPTIONS.map((font) => <option key={font.value} value={font.value} className="bg-zinc-900">{font.label}</option>)}
                </select>
              </label>
              <button
                type="button"
                onClick={resetSelectedColors}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/10 px-3 text-[10px] font-semibold text-white/55 transition hover:bg-white/[0.06] hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                {label("Réinitialiser", "Reset")}
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 sm:p-5">
            <div className="mb-4">
              <h4 className="text-sm font-semibold text-white">{label("Couleurs des éléments", "Interface element colors")}</h4>
              <p className="mt-1 text-[10px] text-white/40">
                {label("Chaque famille contrôle une catégorie visuelle de l'application.", "Each group controls a visual category throughout the app.")}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {COLOR_GROUPS.map((group) => (
                <div key={group.title} className="min-w-0">
                  <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/40">{group.title}</div>
                  <div className="flex flex-col gap-1.5">{group.fields.map(renderColorField)}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 sm:p-5">
            <h4 className="text-sm font-semibold text-white">{label("Graphiques d'activité", "Activity charts")}</h4>
            <p className="mb-4 mt-1 text-[10px] text-white/40">
              {label("Définissez indépendamment les séries de graphiques et les niveaux des calendriers.", "Set chart series and activity heatmap levels independently.")}
            </p>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div>
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/45">{label("Couleurs des séries", "Chart series colors")}</div>
                <div className="grid grid-cols-5 gap-2">
                  {selectedProfile.chart_colors.map((color, index) => (
                    <label key={index} className="flex min-w-0 flex-col items-center gap-1.5 rounded-lg bg-black/10 p-2">
                      <input
                        type="color"
                        value={color}
                        onChange={(event) => updateSelected((profile) => {
                          const next = [...profile.chart_colors] as AppearanceProfile["chart_colors"];
                          next[index] = event.target.value;
                          return { ...profile, chart_colors: next };
                        })}
                        className="h-8 w-full cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5"
                        aria-label={`${label("Série", "Series")} ${index + 1}`}
                      />
                      <span className="text-[9px] text-white/40">{index + 1}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/45">{label("Niveaux du calendrier", "Heatmap levels")}</div>
                <div className="grid grid-cols-5 gap-2">
                  {selectedProfile.heatmap_colors.map((color, index) => (
                    <label key={index} className="flex min-w-0 flex-col items-center gap-1.5 rounded-lg bg-black/10 p-2">
                      <input
                        type="color"
                        value={color}
                        onChange={(event) => updateSelected((profile) => {
                          const next = [...profile.heatmap_colors] as AppearanceProfile["heatmap_colors"];
                          next[index] = event.target.value;
                          return { ...profile, heatmap_colors: next };
                        })}
                        className="h-8 w-full cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5"
                        aria-label={`${label("Niveau", "Level")} ${index + 1}`}
                      />
                      <span className="text-[9px] text-white/40">{index === 0 ? label("Vide", "Empty") : index}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-white">{label("Verre de l'interface", "Interface glass")}</h4>
                <p className="mt-1 text-[10px] text-white/40">{label("Teinte les panneaux translucides sans modifier les visuels des jeux.", "Tint translucent panels without changing game artwork.")}</p>
              </div>
              <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/10 px-3 py-2">
                <span className="text-[10px] text-white/55">{label("Teinte", "Tint")}</span>
                <input
                  type="color"
                  value={selectedProfile.glass_tint}
                  onChange={(event) => updateSelected((profile) => ({ ...profile, glass_tint: event.target.value }))}
                  className="h-8 w-10 cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5"
                  aria-label={label("Couleur de teinte du verre", "Glass tint color")}
                />
              </label>
            </div>
            <div className="mt-4 flex items-center gap-4">
              <label htmlFor="glass-tint-strength" className="w-28 shrink-0 text-xs text-white/65">{label("Intensité", "Strength")}</label>
              <input
                id="glass-tint-strength"
                type="range"
                min={0}
                max={40}
                step={1}
                value={selectedProfile.glass_tint_strength}
                onChange={(event) => updateSelected((profile) => ({ ...profile, glass_tint_strength: Number(event.target.value) }))}
                className="min-w-0 flex-1 accent-white"
              />
              <span className="w-10 text-right text-xs tabular-nums text-white/55">{selectedProfile.glass_tint_strength}%</span>
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-white">{label("Aperçu réel", "Live component preview")}</h4>
                <p className="mt-1 text-[10px] text-white/40">
                  {label("Les composants ci-dessous sont ceux de l'écran Activité, alimentés par vos données locales.", "These are the actual Activity screen components, using your local data.")}
                </p>
              </div>
              <span className="rounded-full border border-white/10 px-2.5 py-1 text-[9px] font-semibold text-white/45">
                {selectedProfile.name}
              </span>
            </div>
            <div
              data-appearance-preview="true"
              style={appearanceProfileToCssVariables(selectedProfile)}
              className="overflow-hidden rounded-2xl border border-white/10 p-3 sm:p-4"
            >
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                <div className="min-w-0 overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.035] p-2">
                  <ActivityKpiGrid
                    games={previewGames}
                    localGames={games}
                    gameDailyMinutes={analytics.game_daily_minutes ?? {}}
                    dailyTotals={analytics.daily_totals ?? {}}
                    gameLifetimeMinutes={analytics.game_lifetime_minutes ?? {}}
                    dailySessionCounts={analytics.daily_session_counts ?? {}}
                    palette={activityPalette}
                  />
                </div>
                <div className="min-w-0 overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.035] p-2">
                  <PerGameInteractiveChart
                    games={previewGames}
                    gameDailyMinutes={analytics.game_daily_minutes ?? {}}
                    gameLifetimeMinutes={analytics.game_lifetime_minutes ?? {}}
                    palette={activityPalette}
                  />
                </div>
              </div>
              <div className="mt-3 overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.035] p-3">
                <ActivityHeatmap
                  dailyMinutes={analytics.daily_totals ?? {}}
                  palette={activityPalette}
                />
              </div>
              {games.length === 0 && (
                <p className="mt-3 text-center text-[10px] text-white/40">
                  {label("Ajoutez des jeux pour voir un aperçu alimenté par vos données.", "Add games to see a data-backed preview.")}
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
      {notice && (
        <p role="status" className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs text-white/70">
          {notice}
        </p>
      )}
    </div>
  );
}
