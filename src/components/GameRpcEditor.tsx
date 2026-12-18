import { useState } from "react";
import { Check, Sparkles, X } from "lucide-react";
import type { Game, GameDiscordRpcProfile } from "../types";
import { useI18n } from "../lib/i18n";
import { DiscordRpcPreview } from "./DiscordRpcPreview";

const EMPTY_PROFILE: GameDiscordRpcProfile = {
  enabled: false,
  application_id: "",
  details: "",
  state: "",
  large_image_url: "",
  large_text: "",
  small_image_url: "",
  small_text: "",
  show_elapsed_time: true,
};

export function GameRpcEditor({
  game,
  profile,
  onClose,
  onSave,
  launcherTheme,
  smallImageTheme,
}: {
  game: Game;
  profile?: GameDiscordRpcProfile;
  onClose: () => void;
  onSave: (profile: GameDiscordRpcProfile) => Promise<void>;
  launcherTheme: "dark" | "light";
  smallImageTheme: "dark" | "light";
}) {
  const { pick } = useI18n();
  const [draft, setDraft] = useState<GameDiscordRpcProfile>(() => ({
    ...EMPTY_PROFILE,
    ...(profile ?? {}),
    application_id: profile?.application_id ?? "",
  }));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const update = <K extends keyof GameDiscordRpcProfile>(key: K, value: GameDiscordRpcProfile[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await onSave(draft);
      setNotice(pick("Profil RPC enregistré.", "RPC profile saved."));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label={pick("Personnaliser Discord RPC", "Customize Discord RPC")} className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-white/10 bg-[#171717] p-5 shadow-2xl sm:p-6">
        <header className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-white"><Sparkles className="h-4 w-4 text-indigo-200" />{pick("Personnaliser Discord RPC", "Customize Discord RPC")}</div>
            <p className="mt-1 truncate text-xs text-white/45">{game.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={pick("Fermer", "Close")} className="rounded-full p-2 text-white/55 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
        </header>
        <div className="space-y-4">
          <label className="flex items-center gap-2 text-xs text-white/80"><input type="checkbox" checked={draft.enabled} onChange={(e) => update("enabled", e.target.checked)} />{pick("Activer ce profil lorsque le jeu est lancé", "Use this profile while the game is running")}</label>
          <label className="block space-y-1.5 text-[11px] text-white/55">{pick("Application ID Discord (laisser vide pour utiliser celle de Kami Launcher)", "Discord Application ID (leave blank to use Kami Launcher)")}
            <input value={draft.application_id} onChange={(e) => update("application_id", e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" maxLength={24} placeholder={pick("Application ID personnelle", "Your Discord Application ID")} className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-xs text-white outline-none focus:border-indigo-300/40" />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {([
              ["details", pick("Détails de l'activité", "Activity details")],
              ["state", pick("État", "State")],
              ["large_image_url", pick("URL HTTPS de la grande image", "Large image HTTPS URL")],
              ["large_text", pick("Texte au survol de la grande image", "Large image hover text")],
              ["small_image_url", pick("URL HTTPS de la petite image", "Small image HTTPS URL")],
              ["small_text", pick("Texte au survol de la petite image", "Small image hover text")],
            ] as const).map(([field, label]) => <label key={field} className="block min-w-0 space-y-1.5 text-[11px] text-white/55">{label}<input value={draft[field]} maxLength={field.endsWith("_url") ? 2048 : 128} onChange={(e) => update(field, e.target.value)} placeholder={field.endsWith("_url") ? "https://example.com/image.png" : ""} className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-xs text-white outline-none focus:border-indigo-300/40" /></label>)}
          </div>
          <label className="flex items-center gap-2 text-xs text-white/65"><input type="checkbox" checked={draft.show_elapsed_time} onChange={(e) => update("show_elapsed_time", e.target.checked)} />{pick("Afficher le temps écoulé", "Show elapsed time")}</label>
          <p className="text-[10px] leading-relaxed text-white/35">{pick("Utilisez des URL HTTPS publiques. Les images doivent être accessibles par Discord.", "Use public HTTPS image URLs. Images must be accessible to Discord.")}</p>
          <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-3">
            <DiscordRpcPreview
              game={game}
              profile={draft}
              mode="custom"
              useGameCover={false}
              launcherTheme={launcherTheme}
              smallImageTheme={smallImageTheme}
              previewDraft
            />
          </div>
          {notice && <p className="break-all text-xs text-emerald-200/80">{notice}</p>}
        </div>
        <footer className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-full px-4 py-2 text-xs font-medium text-white/60 hover:bg-white/10">{pick("Fermer", "Close")}</button>
          <button type="button" disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-50">{saving ? pick("Enregistrement…", "Saving…") : <><Check className="h-3.5 w-3.5" />{pick("Enregistrer", "Save")}</>}</button>
        </footer>
      </section>
    </div>
  );
}
