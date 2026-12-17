import { useEffect, useState } from "react";
import { Check, Image as ImageIcon } from "lucide-react";
import type { AppSettings } from "../types";
import { useI18n } from "../lib/i18n";

type RpcArtworkTheme = "dark" | "light";

const LAUNCHER_FILES: Record<RpcArtworkTheme, string> = {
  dark: "launcher-dark.png",
  light: "launcher-light.png",
};

const SMALL_FILES: Record<RpcArtworkTheme, string> = {
  dark: "small-dark.png",
  light: "small-light.png",
};

export function DiscordRpcAppearanceCard({
  settings,
  onSave,
}: {
  settings: AppSettings;
  onSave: (launcherTheme: RpcArtworkTheme, smallImageTheme: RpcArtworkTheme, useGameCover: boolean) => Promise<void>;
}) {
  const { pick } = useI18n();
  const [launcherTheme, setLauncherTheme] = useState<RpcArtworkTheme>(settings.discord_rpc_launcher_theme ?? "dark");
  const [smallImageTheme, setSmallImageTheme] = useState<RpcArtworkTheme>(settings.discord_rpc_small_image_theme ?? "dark");
  const [useGameCover, setUseGameCover] = useState(settings.discord_rpc_use_game_cover ?? true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setLauncherTheme(settings.discord_rpc_launcher_theme ?? "dark");
    setSmallImageTheme(settings.discord_rpc_small_image_theme ?? "dark");
    setUseGameCover(settings.discord_rpc_use_game_cover ?? true);
  }, [settings.discord_rpc_launcher_theme, settings.discord_rpc_small_image_theme, settings.discord_rpc_use_game_cover]);

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await onSave(launcherTheme, smallImageTheme, useGameCover);
      setNotice(pick("Apparence Discord RPC enregistrée.", "Discord RPC appearance saved."));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setSaving(false);
    }
  };

  const themeButton = (theme: RpcArtworkTheme, selected: boolean, onClick: () => void, lightPreview: boolean, title: string, filename: string) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`min-w-0 rounded-xl border p-3 text-left transition ${selected ? "border-white/45 bg-white/[0.09]" : "border-white/10 bg-black/15 hover:bg-white/[0.05]"}`}
    >
      <div className={`flex h-20 items-center justify-center rounded-lg border border-dashed ${lightPreview ? "border-black/20 bg-white text-black" : "border-white/20 bg-black text-white"}`}>
        <span className="text-center text-[10px] font-semibold leading-relaxed">
          {title}
          <span className="block mt-1 text-[9px] opacity-55">{pick("Aperçu réservé", "Preview placeholder")}</span>
        </span>
      </div>
      <span className="mt-2 block text-[11px] font-semibold text-white/85">{theme === "dark" ? pick("Fond noir", "Black background") : pick("Fond blanc", "White background")}</span>
      <span className="mt-0.5 block truncate text-[9px] text-white/40">{filename}</span>
    </button>
  );

  return (
    <section className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium text-white/55 uppercase tracking-wider">
          <ImageIcon className="h-3.5 w-3.5" />
          {pick("Images Discord RPC", "Discord RPC artwork")}
        </div>
        <p className="mt-1 text-xs text-white/45">
          {pick(
            "Choisis les variantes clair/sombre. Les fichiers PNG sont des emplacements réservés dans le dépôt GitHub et pourront être ajoutés sans modifier le code.",
            "Choose the light/dark variants. PNG files are reserved placeholders in the GitHub repository and can be added later without changing the code."
          )}
        </p>
      </div>

      <label className="flex items-start gap-3 rounded-xl bg-black/15 p-3">
        <input type="checkbox" checked={useGameCover} onChange={(event) => setUseGameCover(event.target.checked)} className="mt-0.5 accent-white" />
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-white/85">{pick("Utiliser la jaquette sélectionnée dans Kami comme grande image", "Use the cover selected in Kami as the large image")}</span>
          <span className="mt-1 block text-[10px] text-white/45">{pick("Activé : jaquette du jeu + petite icône transparente. Désactivé : image du launcher uniquement, sans petite image.", "On: game cover + transparent small icon. Off: launcher artwork only, with no small image.")}</span>
        </span>
      </label>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-white/60">{pick("Grande image du launcher", "Launcher large image")}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          {themeButton("dark", launcherTheme === "dark", () => setLauncherTheme("dark"), false, pick("Chat blanc · yeux noirs", "White cat · black eyes"), LAUNCHER_FILES.dark)}
          {themeButton("light", launcherTheme === "light", () => setLauncherTheme("light"), true, pick("Chat noir · yeux blancs", "Black cat · white eyes"), LAUNCHER_FILES.light)}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-white/60">{pick("Petite image transparente", "Transparent small image")}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => setSmallImageTheme("dark")} aria-pressed={smallImageTheme === "dark"} className={`min-w-0 rounded-xl border p-3 text-left transition ${smallImageTheme === "dark" ? "border-white/45 bg-white/[0.09]" : "border-white/10 bg-black/15 hover:bg-white/[0.05]"}`}>
            <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-white/25 bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:14px_14px]">
              <span className="rounded-md bg-black/55 px-3 py-2 text-[10px] font-semibold text-white">{pick("Chat blanc · yeux noirs", "White cat · black eyes")}</span>
            </div>
            <span className="mt-2 block text-[11px] font-semibold text-white/85">{pick("Chat blanc · fond transparent", "White cat · transparent background")}</span>
            <span className="mt-0.5 block truncate text-[9px] text-white/40">{SMALL_FILES.dark}</span>
          </button>
          <button type="button" onClick={() => setSmallImageTheme("light")} aria-pressed={smallImageTheme === "light"} className={`min-w-0 rounded-xl border p-3 text-left transition ${smallImageTheme === "light" ? "border-white/45 bg-white/[0.09]" : "border-white/10 bg-black/15 hover:bg-white/[0.05]"}`}>
            <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-white/25 bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:14px_14px]">
              <span className="rounded-md bg-white/80 px-3 py-2 text-[10px] font-semibold text-black">{pick("Chat noir · yeux blancs", "Black cat · white eyes")}</span>
            </div>
            <span className="mt-2 block text-[11px] font-semibold text-white/85">{pick("Chat noir · fond transparent", "Black cat · transparent background")}</span>
            <span className="mt-0.5 block truncate text-[9px] text-white/40">{SMALL_FILES.light}</span>
          </button>
        </div>
        <p className="text-[10px] text-white/40">{pick("Cette petite image est affichée uniquement avec une jaquette automatique ou lorsqu’un profil RPC personnalisé fournit sa propre image.", "This small image is only shown with an automatic game cover or when a custom RPC profile supplies its own image.")}</p>
      </div>

      {notice && <p className="text-xs text-white/70">{notice}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={() => void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-50">
          <Check className="h-3.5 w-3.5" />
          {saving ? pick("Enregistrement…", "Saving…") : pick("Enregistrer l'apparence RPC", "Save RPC appearance")}
        </button>
      </div>
    </section>
  );
}
