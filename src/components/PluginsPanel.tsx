import { useCallback, useEffect, useState } from "react";
import { Blocks, FolderOpen, RefreshCw } from "lucide-react";
import type { PluginInfo } from "../types";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { CorbelSwitch } from "./SettingsView";

const OS_LABELS: Record<string, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
};

const CATEGORY_IDS = ["minecraft", "modding", "emulators"] as const;

type PluginCategory = (typeof CATEGORY_IDS)[number];

/** Settings → Plugins: a category-based catalogue for all optional integrations. */
export function PluginsPanel({ onPluginsChanged }: { onPluginsChanged: () => void }) {
  const { pick } = useI18n();
  const [plugins, setPlugins] = useState<PluginInfo[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setPlugins(await api.getPlugins());
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggle = async (plugin: PluginInfo, enabled: boolean) => {
    setBusyId(plugin.id);
    setError(null);
    try {
      setPlugins(await api.setPluginEnabled(plugin.id, enabled));
      onPluginsChanged();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusyId(null);
    }
  };

  const categoryLabel = (category: PluginCategory): string => {
    switch (category) {
      case "minecraft":
        return pick("Minecraft", "Minecraft", "Minecraft", "Minecraft", "Minecraft");
      case "modding":
        return pick("Modding et profils de mods", "Modding and mod profiles", "Modding y perfiles de mods", "Modding und Mod-Profile", "Modowanie i profile modów");
      case "emulators":
        return pick("Émulateurs", "Emulators", "Emuladores", "Emulatoren", "Emulatory");
    }
  };

  const statusLine = (p: PluginInfo): string => {
    if (!p.supported) {
      const oses = p.platforms.map((os) => OS_LABELS[os] ?? os).join(", ");
      return pick(
        `Indisponible sur ce système (${oses} uniquement)`,
        `Not available on this system (${oses} only)`,
        `No disponible en este sistema (solo ${oses})`,
        `Auf diesem System nicht verfügbar (nur ${oses})`,
        `Niedostępne w tym systemie (tylko ${oses})`
      );
    }
    if (!p.detected) {
      return pick(
        p.enabled ? "Non détecté sur ce PC · activé" : "Intégration non détectée sur ce PC",
        p.enabled ? "Not detected on this PC · enabled" : "Integration not detected on this PC",
        p.enabled ? "No detectado en este PC · activado" : "Integración no detectada en este PC",
        p.enabled ? "Auf diesem PC nicht erkannt · aktiviert" : "Integration auf diesem PC nicht gefunden",
        p.enabled ? "Nie wykryto na tym komputerze · włączone" : "Nie wykryto integracji na tym komputerze"
      );
    }
    if (!p.enabled) {
      return pick(
        "Détecté · désactivé",
        "Detected · disabled",
        "Detectado · desactivado",
        "Erkannt · deaktiviert",
        "Wykryto · wyłączony"
      );
    }
    const n = p.instance_count;
    if (n === 0) {
      return pick(
        "Détecté · activé · aucun jeu ou profil trouvé",
        "Detected · enabled · no games or profiles found",
        "Detectado · activado · no se encontraron juegos ni perfiles",
        "Erkannt · aktiviert · keine Spiele oder Profile gefunden",
        "Wykryto · włączone · nie znaleziono gier ani profili"
      );
    }
    return pick(
      `${n} jeu(x) ou profil(s) ajouté(s) à la bibliothèque`,
      `${n} game(s) or profile(s) added to the library`,
      `${n} juego(s) o perfil(es) añadido(s) a la biblioteca`,
      `${n} Spiel(e) oder Profil(e) zur Bibliothek hinzugefügt`,
      `Dodane do biblioteki gry lub profile: ${n}`
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl bg-white/[0.05] p-5 flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
          <Blocks className="w-5 h-5 text-white/80" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">
            {pick("Gestionnaire d'intégrations", "Integration manager", "Gestor de integraciones", "Integrationsverwaltung", "Menedżer integracji")}
          </div>
          <div className="text-xs text-white/50 mt-0.5 max-w-2xl">
            {pick(
              "Kami détecte les launchers et outils installés. Activez uniquement les intégrations que vous souhaitez voir dans votre bibliothèque. Prism Launcher reste activé par défaut.",
              "Kami detects installed launchers and tools. Enable only the integrations you want in your library. Prism Launcher stays enabled by default.",
              "Kami detecta los launchers y herramientas instalados. Activa solo las integraciones que quieras en tu biblioteca. Prism Launcher permanece activado por defecto.",
              "Kami erkennt installierte Launcher und Tools. Aktiviere nur die Integrationen, die du in deiner Bibliothek sehen möchtest. Prism Launcher bleibt standardmäßig aktiviert.",
              "Kami wykrywa zainstalowane launchery i narzędzia. Włącz tylko integracje, które chcesz widzieć w bibliotece. Prism Launcher pozostaje domyślnie włączony."
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="shrink-0 rounded-xl bg-white/[0.08] hover:bg-white/[0.13] disabled:opacity-50 p-2 text-white/75 transition-colors"
          title={pick("Actualiser la détection", "Refresh detection", "Actualizar detección", "Erkennung aktualisieren", "Odśwież wykrywanie")}
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {loading && plugins === null && (
        <div className="text-xs text-white/45">
          {pick("Détection des intégrations...", "Detecting integrations...", "Detectando integraciones...", "Integrationen werden erkannt...", "Wykrywanie integracji...")}
        </div>
      )}

      {CATEGORY_IDS.map((category) => {
        const entries = (plugins ?? []).filter((plugin) => plugin.category === category);
        return (
          <section key={category} className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                {categoryLabel(category)}
              </div>
              <span className="text-[10px] text-white/35 tabular-nums">{entries.length}</span>
            </div>

            {entries.length === 0 && !loading && (
              <p className="text-xs text-white/40">
                {pick("Aucune intégration dans cette catégorie.", "No integrations in this category.", "No hay integraciones en esta categoría.", "Keine Integrationen in dieser Kategorie.", "Brak integracji w tej kategorii.")}
              </p>
            )}

            {entries.map((plugin, idx) => (
              <div
                key={plugin.id}
                className={`flex items-start justify-between gap-4 ${idx > 0 ? "border-t border-white/10 pt-5" : ""} ${plugin.supported ? "" : "opacity-55"}`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">{plugin.name}</span>
                    {plugin.platforms.map((os) => (
                      <span
                        key={os}
                        className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[10px] font-medium text-white/60"
                      >
                        {OS_LABELS[os] ?? os}
                      </span>
                    ))}
                  </div>
                  <div className="text-xs text-white/50 mt-1">{statusLine(plugin)}</div>
                  {plugin.supported && plugin.detected && plugin.data_path && (
                    <div className="flex items-center gap-1.5 text-[11px] text-white/35 mt-1 truncate">
                      <FolderOpen className="w-3 h-3 shrink-0" />
                      <span className="truncate">{plugin.data_path}</span>
                    </div>
                  )}
                  {plugin.supported && (
                    <div className="text-[11px] text-white/40 mt-1.5 max-w-xl">
                      {plugin.direct_launch
                        ? pick(
                            "JOUER lance directement le jeu ou le profil. Le temps de jeu est suivi automatiquement.",
                            "PLAY starts the game or profile directly. Playtime is tracked automatically.",
                            "JUGAR inicia directamente el juego o perfil. El tiempo de juego se registra automáticamente.",
                            "SPIELEN startet das Spiel oder Profil direkt. Die Spielzeit wird automatisch erfasst.",
                            "GRAJ uruchamia grę lub profil bezpośrednio. Czas gry jest liczony automatycznie."
                          )
                        : pick(
                            "JOUER ouvre le launcher parent : démarrez le jeu depuis celui-ci. Le temps de jeu est suivi lorsque le processus peut être identifié.",
                            "PLAY opens the parent launcher: start the game there. Playtime is tracked when its process can be identified.",
                            "JUGAR abre el launcher principal: inicia el juego allí. El tiempo se registra cuando se puede identificar el proceso.",
                            "SPIELEN öffnet den übergeordneten Launcher. Die Spielzeit wird erfasst, wenn der Prozess erkannt werden kann.",
                            "GRAJ otwiera nadrzędny launcher. Czas gry jest śledzony, gdy można rozpoznać proces."
                          )}
                    </div>
                  )}
                </div>

                {plugin.supported && (
                  <div className={busyId === plugin.id ? "pointer-events-none opacity-60" : ""}>
                    <CorbelSwitch
                      on={plugin.enabled}
                      label={plugin.name}
                      onChange={(next) => void toggle(plugin, next)}
                    />
                  </div>
                )}
              </div>
            ))}
          </section>
        );
      })}

      {error && <p className="text-xs text-amber-300">{error}</p>}
    </div>
  );
}
