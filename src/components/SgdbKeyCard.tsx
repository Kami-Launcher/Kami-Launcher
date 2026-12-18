import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { CheckCircle2, ExternalLink, Image as ImageIcon, Loader2, ShieldCheck } from "lucide-react";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

export const SGDB_KEY_PAGE = "https://www.steamgriddb.com/profile/preferences/api";

/** Settings card where the SteamGridDB API key is entered (kept in the system keychain, like the IGDB credentials). */
export function SgdbKeyCard({ showApiKey = false, onToggleShow }: { showApiKey?: boolean; onToggleShow?: () => void }) {
  const { pick } = useI18n();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [revealedKey, setRevealedKey] = useState("");

  useEffect(() => {
    let active = true;
    if (!showApiKey || !configured || editing) {
      setRevealedKey("");
      return;
    }
    void api.getSgdbKey().then((value) => {
      if (active) setRevealedKey(value ?? "");
    }).catch((error) => {
      if (active) setNotice({ text: String(error), error: true });
    });
    return () => { active = false; };
  }, [showApiKey, configured, editing]);

  useEffect(() => {
    let active = true;
    void api.getSgdbStatus().then((status) => { if (active) setConfigured(status.configured); }).catch(() => { if (active) setConfigured(false); });
    return () => { active = false; };
  }, []);

  const save = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await api.setSgdbKey(key);
      setConfigured(true);
      setEditing(false);
      setKey("");
      setNotice({ text: pick("Clé SteamGridDB vérifiée et enregistrée dans le coffre sécurisé de votre système.", "SteamGridDB key verified and stored in your system keychain."), error: false });
    } catch (error) {
      setNotice({ text: String(error), error: true });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await api.clearSgdbKey();
      setConfigured(false);
      setEditing(true);
      setNotice({ text: pick("Clé SteamGridDB supprimée.", "SteamGridDB key removed."), error: false });
    } catch (error) {
      setNotice({ text: String(error), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-white/[0.05] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-white/[0.06]">
            <ImageIcon className="h-4 w-4 text-white/65" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">SteamGridDB</div>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-white/45">
              {pick(
                "Galerie d'images faites par la communauté (jaquettes, fonds, logos, icônes) à choisir depuis la page d'un jeu. Demande une clé d'API gratuite sur ton profil SteamGridDB.",
                "Community-made pictures (covers, wallpapers, logos, icons) to pick from a game's page. It needs a free API key from your SteamGridDB profile."
              )}
            </p>
          </div>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${configured ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300" : "border-white/10 bg-white/[0.04] text-white/50"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${configured ? "bg-emerald-300" : "bg-white/35"}`} />
          {configured === null ? pick("Vérification…", "Checking…") : configured ? pick("Configuré", "Configured") : pick("Non configuré", "Not configured")}
        </span>
      </div>

      {configured && !editing ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.045] p-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-emerald-300" />
            <div className="text-xs font-semibold text-white">{pick("Clé enregistrée de manière sécurisée", "Key securely stored")}</div>
          </div>
          {showApiKey && <div className="w-full rounded-xl border border-white/10 bg-black/20 p-3">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/40">Clé enregistrée</div>
            <code className="block break-all text-xs text-white/85">{revealedKey || "Aucune clé enregistrée"}</code>
          </div>}
          <div className="flex flex-wrap gap-2">
            {onToggleShow && <button type="button" onClick={onToggleShow} className="rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-2 text-[11px] font-semibold text-white/75 hover:bg-white/10">{showApiKey ? "Masquer" : "Afficher"}</button>}
            <button type="button" onClick={() => setEditing(true)} className="rounded-full bg-white/[0.08] px-3.5 py-2 text-[11px] font-semibold text-white/80 transition hover:bg-white/[0.14]">
              {pick("Modifier", "Edit key")}
            </button>
            <button type="button" disabled={busy} onClick={() => void clear()} className="rounded-full border border-rose-400/20 bg-rose-400/[0.07] px-3.5 py-2 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-400/[0.13] disabled:opacity-50">
              {pick("Déconnecter", "Disconnect")}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <input
              type={showApiKey ? "text" : "password"}
              autoComplete="new-password"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder={pick("Clé d'API SteamGridDB", "SteamGridDB API key")}
              className="rounded-xl border border-white/[0.08] bg-black/20 px-3.5 py-3 text-xs text-white placeholder:text-white/25 outline-none transition focus:border-white/25"
            />
            {onToggleShow && <button type="button" onClick={onToggleShow} className="rounded-xl border border-white/10 bg-white/[0.06] px-3 text-xs text-white/75 hover:bg-white/10">{showApiKey ? "Masquer" : "Afficher"}</button>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => void openUrl(SGDB_KEY_PAGE)} className="inline-flex items-center gap-1.5 text-[11px] text-white/55 underline decoration-white/20 underline-offset-4 transition hover:text-white">
              {pick("Obtenir ma clé d'API", "Get my API key")}
              <ExternalLink className="h-3 w-3" />
            </button>
            <div className="flex flex-wrap gap-2">
              {configured && (
                <button type="button" onClick={() => { setEditing(false); setKey(""); }} className="rounded-full bg-white/[0.06] px-3.5 py-2 text-[11px] font-semibold text-white/65 hover:bg-white/[0.1]">
                  {pick("Annuler", "Cancel")}
                </button>
              )}
              <button
                type="button"
                disabled={busy || !key.trim()}
                onClick={() => void save()}
                className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[11px] font-bold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-40"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {busy ? pick("Vérification…", "Verifying…") : pick("Enregistrer et tester", "Save and test")}
              </button>
            </div>
          </div>
        </div>
      )}
      {notice && <p className={`break-words text-[11px] ${notice.error ? "text-amber-300" : "text-emerald-300/85"}`}>{notice.text}</p>}
    </section>
  );
}
