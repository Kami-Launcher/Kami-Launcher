import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Grid3x3 } from "lucide-react";
import { useI18n } from "../lib/i18n";

export type SteamGridTab = "grids" | "heroes" | "logos" | "icons";

/** "SteamGridDB" button: opens the site in a small window of the launcher, already on the right tab for this game. */
export function SteamGridButton({ gameId, gameName, tab }: { gameId: string; gameName: string; tab: SteamGridTab }) {
  const { pick } = useI18n();
  const url = `https://www.steamgriddb.com/search/${tab}?term=${encodeURIComponent(gameName)}`;

  const open = async () => {
    const label = `sgdb-${tab}-${gameId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
    try {
      const existing = await WebviewWindow.getByLabel(label);
      if (existing) {
        await existing.setFocus();
        return;
      }
      new WebviewWindow(label, { url, title: `${gameName} — SteamGridDB`, width: 1180, height: 760, minWidth: 800, minHeight: 450, center: true, resizable: true, focus: true });
    } catch (error) {
      console.warn("Unable to open the SteamGridDB window, using the browser instead:", error);
      void openUrl(url);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void open()}
      title={pick("Ouvre SteamGridDB. Clic droit sur une image > Copier l'adresse de l'image, puis bouton « Lien ».", "Opens SteamGridDB. Right-click an image > Copy image address, then use the “Link” button.")}
      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
    >
      <Grid3x3 className="h-3.5 w-3.5" />
      <span>SteamGridDB</span>
    </button>
  );
}
