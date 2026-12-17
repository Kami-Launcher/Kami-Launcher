import { useEffect, useMemo, useState } from "react";
import { Check, Image as ImageIcon } from "lucide-react";
import type { AppSettings } from "../types";
import { useI18n } from "../lib/i18n";
import { useLocalPref } from "../lib/localPref";
import { DEFAULT_SHORTCUT_STYLE, SHORTCUT_STYLE_KEY, normalizeShortcutStyle, shortcutPngBytes, shortcutPreviewUrl, type ShortcutStyle } from "../lib/shortcutIcon";

export function DiscordRpcAppearanceCard({
  settings,
  onSave,
}: {
  settings: AppSettings;
  onSave: (launcherImageUrl: string, shortcutImageUrl: string, useGameCover: boolean) => Promise<void>;
}) {
  const { pick } = useI18n();
  const [launcherImageUrl, setLauncherImageUrl] = useState(settings.discord_rpc_launcher_image_url ?? "");
  const [shortcutImageUrl, setShortcutImageUrl] = useState(settings.discord_rpc_shortcut_image_url ?? "");
  const [useGameCover, setUseGameCover] = useState(settings.discord_rpc_use_game_cover ?? true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [desktopShortcutStyle] = useLocalPref<ShortcutStyle>(SHORTCUT_STYLE_KEY, DEFAULT_SHORTCUT_STYLE);
  const transparentShortcutPreview = useMemo(
    () => shortcutPreviewUrl({ ...normalizeShortcutStyle(desktopShortcutStyle), shape: "transparent" }, 112),
    [desktopShortcutStyle.shape, desktopShortcutStyle.cat]
  );

  const exportTransparentShortcutLogo = async () => {
    const png = await shortcutPngBytes({ ...normalizeShortcutStyle(desktopShortcutStyle), shape: "transparent" });
    const objectUrl = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: "image/png" }));
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = "kami-launcher-shortcut-transparent.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  };

  useEffect(() => {
    setLauncherImageUrl(settings.discord_rpc_launcher_image_url ?? "");
    setShortcutImageUrl(settings.discord_rpc_shortcut_image_url ?? "");
    setUseGameCover(settings.discord_rpc_use_game_cover ?? true);
  }, [settings.discord_rpc_launcher_image_url, settings.discord_rpc_shortcut_image_url, settings.discord_rpc_use_game_cover]);

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await onSave(launcherImageUrl, shortcutImageUrl, useGameCover);
      setNotice(pick("Images RPC enregistrées.", "RPC artwork saved."));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setSaving(false);
    }
  };
  const validImage = (url: string) => /^https:\/\//i.test(url.trim());

  return (
    <section className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium text-white/55 uppercase tracking-wider">
          <ImageIcon className="h-3.5 w-3.5" />
          {pick("Images Discord RPC", "Discord RPC artwork")}
        </div>
        <p className="mt-1 text-xs text-white/45">
          {pick(
            "Choisis les images utilisées par la présence Discord. Discord doit pouvoir accéder aux images via une URL HTTPS publique.",
            "Choose the images shown by Discord Rich Presence. Discord must be able to access them through public HTTPS URLs."
          )}
        </p>
      </div>

      <label className="flex items-start gap-3 rounded-xl bg-black/15 p-3">
        <input type="checkbox" checked={useGameCover} onChange={(event) => setUseGameCover(event.target.checked)} className="mt-0.5 accent-white" />
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-white/85">{pick("Afficher automatiquement la jaquette du jeu en RPC Kami", "Automatically show the game cover in Kami RPC")}</span>
          <span className="mt-1 block text-[10px] text-white/45">{pick("La jaquette devient la grande image pendant le jeu. Le logo du launcher reste utilisé au repos.", "The game cover becomes the large image while playing. The launcher image remains in use while idle.")}</span>
        </span>
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block min-w-0 space-y-2 text-[11px] text-white/65">
          {pick("Image principale du launcher (URL HTTPS)", "Launcher main image (HTTPS URL)")}
          <input type="url" value={launcherImageUrl} onChange={(event) => setLauncherImageUrl(event.target.value)} placeholder="https://example.com/kami.png" maxLength={2048}
            className="w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-xs text-white outline-none focus:border-white/30" />
          <span className="block text-[10px] text-white/35">{pick("Utilisée au repos et lorsque la jaquette automatique est désactivée.", "Used while idle and when automatic game covers are disabled.")}</span>
          {validImage(launcherImageUrl) && <img src={launcherImageUrl} alt="" className="h-16 w-16 rounded-xl border border-white/10 bg-black/30 object-contain p-1" />}
        </label>

        <label className="block min-w-0 space-y-2 text-[11px] text-white/65">
          {pick("Petite image : logo du raccourci sur fond transparent (URL HTTPS)", "Small image: transparent desktop-shortcut logo (HTTPS URL)")}
          <input type="url" value={shortcutImageUrl} onChange={(event) => setShortcutImageUrl(event.target.value)} placeholder="https://example.com/kami-transparent.png" maxLength={2048}
            className="w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-xs text-white outline-none focus:border-white/30" />
          <span className="block text-[10px] text-white/35">{pick("L’aperçu reprend la couleur du raccourci, mais avec un fond transparent. Exporte ce PNG, héberge-le publiquement, puis colle son URL ici.", "The preview uses your shortcut colour with a transparent background. Export this PNG, host it publicly, then paste its URL here.")}</span>
          <div className="flex items-center gap-3">
            <img src={transparentShortcutPreview} alt={pick("Aperçu du logo transparent", "Transparent logo preview")} className="h-16 w-16 rounded-xl border border-white/10 bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:12px_12px] object-contain p-1" />
            <button type="button" onClick={() => void exportTransparentShortcutLogo()} className="rounded-full border border-white/15 bg-white/[0.07] px-3 py-2 text-[10px] font-semibold text-white/80 hover:bg-white/10">{pick("Exporter le PNG transparent", "Export transparent PNG")}</button>
          </div>
          {validImage(shortcutImageUrl) && <img src={shortcutImageUrl} alt="" className="h-16 w-16 rounded-xl border border-white/10 bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:12px_12px] object-contain p-1" />}
        </label>
      </div>

      {notice && <p className="text-xs text-white/70">{notice}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={() => void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-50">
          <Check className="h-3.5 w-3.5" />
          {saving ? pick("Enregistrement…", "Saving…") : pick("Enregistrer les images RPC", "Save RPC artwork")}
        </button>
      </div>
    </section>
  );
}
