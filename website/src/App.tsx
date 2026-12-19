import { useMemo, useState } from "react";
import { MotionConfig, motion } from "framer-motion";
import {
  Activity, ArrowDown, AudioLines, Cloud, Download, Gamepad2,
  Github, HardDrive, Heart, Monitor, Palette, ShieldCheck, Sparkles, Video, Zap,
} from "lucide-react";
import { LibraryGrid } from "../../src/components/LibraryGrid";
import { ActivityHeatmap } from "../../src/components/ActivityHeatmap";
import { I18nProvider } from "../../src/lib/i18n";
import type { Game } from "../../src/types";
import { DEMO_GAMES } from "./data/demoGames";

const RELEASES_URL = "https://github.com/LeNomade75/Kami-Launcher/releases/latest";
const REPOSITORY_URL = "https://github.com/LeNomade75/Kami-Launcher";
const DISCORD_URL = "https://discord.gg/tMqwcEmC9W";
const FEATURES = [
  { icon: Gamepad2, title: "Bibliothèque intelligente", copy: "Steam, Epic, GOG, Riot, EA, Ubisoft et vos jeux locaux réunis dans une seule interface. Recherche, favoris, jaquettes et vues grille ou liste." },
  { icon: Activity, title: "Statistiques & historique", copy: "Temps de jeu, sessions, calendriers d’activité, heatmaps et récapitulatifs par jeu. Retrouvez votre rythme de jeu." },
  { icon: Palette, title: "Apparence Studio", copy: "Thèmes, couleurs, transparence, effets de verre, typographies et animations. Composez une interface qui vous ressemble." },
  { icon: Video, title: "Capture Studio", copy: "Replay buffer, clips, captures d’écran, raccourcis et marqueurs. Les possibilités dépendent du système et des outils disponibles." },
  { icon: Zap, title: "Outils de performance", copy: "Profils Balanced, Competitive et Extreme avec des réglages adaptés à la plateforme. Aucun gain de FPS n’est promis." },
  { icon: HardDrive, title: "Save Manager", copy: "Sauvegardez et restaurez les données de vos jeux via Ludusavi, avec les fournisseurs cloud configurés." },
];

function makeDemoActivity(): Record<string, number> {
  const values: Record<string, number> = {};
  const anchor = Date.UTC(2026, 11, 19);
  for (let offset = 0; offset < 365; offset += 1) {
    const date = new Date(anchor - offset * 86400000);
    if ([2, 4, 6].includes(date.getUTCDay()) || offset % 11 === 0) {
      values[date.toISOString().slice(0, 10)] = 24 + ((offset * 37) % 216);
    }
  }
  return values;
}
const DEMO_ACTIVITY = makeDemoActivity();

function LandingPage() {
  const [games, setGames] = useState<Game[]>(() => DEMO_GAMES);
  const [runningGameIds, setRunningGameIds] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState("Données fictives, interactions réelles. Aucun jeu ni fichier de votre ordinateur n’est utilisé.");
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const favoriteCount = useMemo(() => games.filter((game) => game.is_favorite).length, [games]);

  const toggleFavorite = (game: Game) => setGames((items) =>
    items.map((item) => item.id === game.id ? { ...item, is_favorite: !item.is_favorite } : item)
  );
  const playDemo = (game: Game) => {
    setRunningGameIds((items) => new Set(items).add(game.id));
    setNotice("Démo uniquement : " + game.name + " apparaît comme actif, mais aucun processus n’est lancé.");
  };
  const stopDemo = (game: Game) => {
    setRunningGameIds((items) => {
      const next = new Set(items);
      next.delete(game.id);
      return next;
    });
    setNotice("État de démonstration réinitialisé pour " + game.name + ".");
  };
  const resolveDemoImage = (url: string | null | undefined) =>
    url && /^(https?:|data:)/.test(url) ? url : "";

  return (
    <MotionConfig reducedMotion="user">
      <div className="kami-site">
        <header className="site-header">
          <nav className="site-nav site-shell" aria-label="Navigation principale">
            <a className="brand-lockup" href="#top" aria-label="Kami Launcher, accueil">
              <img src={import.meta.env.BASE_URL + "game-launcher-logo.png"} alt="" width="34" height="34" />
              <span>Kami<span className="brand-light"> Launcher</span></span>
            </a>
            <div className="nav-links">
              <a href="#library">Bibliothèque</a>
              <a href="#features">Fonctionnalités</a>
              <a href="#activity">Statistiques</a>
              <a href="#ecosystem">Écosystème</a>
            </div>
            <a className="nav-download" href={RELEASES_URL} target="_blank" rel="noreferrer"><Download size={15} /> Télécharger</a>
          </nav>
        </header>

        <main>
          <section id="top" className="hero-section site-shell">
            <div className="hero-copy">
              <motion.div className="hero-kicker" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
                <span className="status-dot" /> UN SEUL ESPACE POUR VOTRE GAMING
              </motion.div>
              <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .06, duration: .55 }}>
                Tous vos jeux.<br />Toute votre <span>expérience.</span>
              </motion.h1>
              <motion.p className="hero-lead" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .12, duration: .55 }}>
                Une bibliothèque unifiée, vos statistiques, vos captures et une interface entièrement personnalisable. Kami rassemble votre univers gaming dans un launcher natif.
              </motion.p>
              <motion.div className="hero-actions" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .18, duration: .55 }}>
                <a className="button-primary" href={RELEASES_URL} target="_blank" rel="noreferrer"><Download size={17} /> Télécharger Kami</a>
                <a className="button-secondary" href="#library">Découvrir le launcher <ArrowDown size={16} /></a>
              </motion.div>
              <div className="hero-meta">
                <span><ShieldCheck size={14} /> Open source</span>
                <span><Monitor size={14} /> Windows · Linux · macOS</span>
                <span><Sparkles size={14} /> Tauri 2 + Rust</span>
              </div>
            </div>
            <motion.div className="hero-emblem-wrap" initial={{ opacity: 0, scale: .92, y: 18 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ delay: .12, duration: .75 }}>
              <div className="hero-orbit hero-orbit-one" /><div className="hero-orbit hero-orbit-two" />
              <div className="hero-emblem"><img src={import.meta.env.BASE_URL + "game-launcher-logo.png"} alt="Mascotte Kami" /></div>
              <div className="hero-float-card hero-float-top"><span className="float-icon"><Gamepad2 size={16} /></span><span><strong>Bibliothèque unifiée</strong><small>Vos plateformes, au même endroit</small></span></div>
              <div className="hero-float-card hero-float-bottom"><span className="float-icon"><Activity size={16} /></span><span><strong>Votre activité</strong><small>Sessions et statistiques locales</small></span></div>
            </motion.div>
          </section>

          <section className="proof-strip site-shell" aria-label="Points forts">
            <div><strong>Local d’abord</strong><span>Sans compte obligatoire</span></div>
            <div><strong>Multi-launchers</strong><span>Un seul point d’entrée</span></div>
            <div><strong>Personnalisable</strong><span>Thèmes et transparence</span></div>
            <div><strong>Open source</strong><span>Code accessible sur GitHub</span></div>
          </section>

          <section id="library" className="section-block site-shell">
            <div className="section-heading">
              <div><span className="section-eyebrow">LA VRAIE INTERFACE</span><h2>Votre bibliothèque,<br /><span>enfin réunie.</span></h2></div>
              <p>Cette démonstration utilise directement le composant React de la bibliothèque de Kami Launcher. Recherche, filtres, favoris, tri et vues sont interactifs.</p>
            </div>
            <div className="demo-window glass-panel">
              <div className="demo-window-topbar"><div className="window-lights"><i /><i /><i /></div><span>KAMI LAUNCHER <b>/</b> LIBRARY</span><span className="demo-live"><span className="status-dot" /> APERÇU INTERACTIF</span></div>
              <div className="library-stage">
                <LibraryGrid
                  games={games}
                  runningGameIds={runningGameIds}
                  hasFriendsDock={false}
                  embedded
                  showAddGameButton={false}
                  resolveImageSrc={resolveDemoImage}
                  onSelectGame={(game) => { setSelectedGame(game); setNotice(game.name + " sélectionné dans la bibliothèque de démonstration."); }}
                  onPlayGame={playDemo}
                  onStopGame={stopDemo}
                  onToggleFavorite={toggleFavorite}
                  onOpenSettings={() => setNotice("Les réglages du système sont volontairement indisponibles dans cette démonstration web.")}
                  onClose={() => undefined}
                />
              </div>
              <div className="demo-caption"><span><Sparkles size={14} /> Données fictives, interactions réelles</span><span>{favoriteCount} favoris{selectedGame ? " · Sélection : " + selectedGame.name : ""}</span></div>
            </div>
            <p className="demo-notice" aria-live="polite">{notice}</p>
          </section>

          <section id="features" className="section-block feature-section">
            <div className="site-shell">
              <div className="section-heading">
                <div><span className="section-eyebrow">TOUT DANS LE MÊME UNIVERS</span><h2>Plus qu’un launcher.<br /><span>Votre centre de jeu.</span></h2></div>
                <p>Les panneaux interactifs sont progressivement reliés aux composants de l’application. Les démonstrations web restent isolées du système de votre ordinateur.</p>
              </div>
              <div className="feature-grid">
                {FEATURES.map((feature, index) => {
                  const Icon = feature.icon;
                  return <article className="feature-card glass-panel" key={feature.title}>
                    <div className="feature-card-top"><span className="feature-icon"><Icon size={19} /></span><span>0{index + 1}</span></div>
                    <h3>{feature.title}</h3><p>{feature.copy}</p>
                  </article>;
                })}
              </div>
            </div>
          </section>

          <section id="activity" className="section-block site-shell">
            <div className="section-heading">
              <div><span className="section-eyebrow">VOTRE HISTORIQUE</span><h2>Chaque session<br /><span>raconte quelque chose.</span></h2></div>
              <p>Cette heatmap réutilise le véritable composant d’activité du launcher avec un jeu de données de démonstration indépendant des statistiques du visiteur.</p>
            </div>
            <div className="activity-panel glass-panel">
              <div className="activity-panel-head"><div><span className="section-eyebrow">ACTIVITÉ SUR 12 MOIS</span><h3>Un aperçu de votre rythme</h3></div><span className="demo-tag">DONNÉES DE DÉMO</span></div>
              <ActivityHeatmap dailyMinutes={DEMO_ACTIVITY} palette="sage" endDate="2026-12-19" />
              <div className="activity-footnote"><span><Activity size={14} /> Jours actifs et durée de jeu simulés</span><span>Composant source : ActivityHeatmap.tsx</span></div>
            </div>
          </section>

          <section id="ecosystem" className="section-block ecosystem-section">
            <div className="site-shell">
              <div className="section-heading">
                <div><span className="section-eyebrow">VOTRE ENVIRONNEMENT</span><h2>Un écosystème<br /><span>qui vous suit.</span></h2></div>
                <p>Kami privilégie le fonctionnement local. Les services connectés restent optionnels et les capacités varient selon votre système d’exploitation.</p>
              </div>
              <div className="ecosystem-grid">
                <article className="ecosystem-card glass-panel"><Cloud size={21} /><h3>Synchronisation multi-PC</h3><p>Mode local, service Kami ou projet Supabase personnel pour retrouver les sessions et statistiques sur plusieurs appareils.</p></article>
                <article className="ecosystem-card glass-panel"><AudioLines size={21} /><h3>Discord Rich Presence</h3><p>Affichez votre activité et personnalisez les informations et visuels transmis à Discord.</p></article>
                <article className="ecosystem-card glass-panel"><Heart size={21} /><h3>Compagnon mobile</h3><p>Consultez les statistiques synchronisées depuis l’application web mobile compagnon, sans lancer de jeux à distance.</p></article>
              </div>
            </div>
          </section>

          <section id="download" className="download-section site-shell">
            <div className="download-card glass-panel">
              <div className="download-orb"><img src={import.meta.env.BASE_URL + "game-launcher-logo.png"} alt="" /></div>
              <span className="section-eyebrow">PRÊT À RASSEMBLER VOTRE UNIVERS ?</span>
              <h2>Entrez dans<br /><span>l’univers Kami.</span></h2>
              <p>Retrouvez les dernières versions, les notes de publication et les formats disponibles sur GitHub.</p>
              <a className="button-primary" href={RELEASES_URL} target="_blank" rel="noreferrer"><Download size={17} /> Télécharger la dernière version</a>
              <div className="platform-note">Windows · Linux · macOS — disponibilité des fonctions selon la plateforme</div>
            </div>
          </section>
        </main>

        <footer className="site-footer site-shell">
          <a className="brand-lockup" href="#top"><img src={import.meta.env.BASE_URL + "game-launcher-logo.png"} alt="" width="28" height="28" /><span>Kami<span className="brand-light"> Launcher</span></span></a>
          <span>Un launcher PC open source, pensé pour votre bibliothèque.</span>
          <div className="footer-links"><a href={DISCORD_URL} target="_blank" rel="noreferrer">Discord</a><a href={REPOSITORY_URL} target="_blank" rel="noreferrer"><Github size={14} /> GitHub</a></div>
        </footer>
      </div>
    </MotionConfig>
  );
}

export default function App({ initialPath: _initialPath }: { initialPath?: string }) {
  return <I18nProvider language="fr"><LandingPage /></I18nProvider>;
}
