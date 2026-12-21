import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Cloud,
  Download,
  Gamepad2,
  Github,
  HardDrive,
  Heart,
  Monitor,
  Palette,
  Play,
  ShieldCheck,
  Sparkles,
  Terminal,
  Video,
  Zap,
} from "lucide-react";
import { AppleIcon, WindowsIcon } from "./components/BrandIcons";
import { downloadLatestBuild } from "./data/downloads";

const BASE = import.meta.env.BASE_URL || "/";
const DEMO_URL = BASE + "demo/";
const RELEASES_URL = "https://github.com/LeNomade75/Kami-Launcher/releases/latest";
const REPOSITORY_URL = "https://github.com/LeNomade75/Kami-Launcher";
const DISCORD_URL = "https://discord.gg/tMqwcEmC9W";
type SiteLanguage = "fr" | "en";
const SITE_LANGUAGE_KEY = "kami-website-language";

function detectSiteLanguage(): SiteLanguage {
  if (typeof navigator === "undefined") return "en";
  const languages = [
    ...(Array.isArray(navigator.languages) ? navigator.languages : []),
    navigator.language || "",
  ];
  for (const value of languages) {
    const code = value.trim().toLowerCase().split(/[-_]/)[0];
    if (code === "fr") return "fr";
    if (code === "en") return "en";
  }
  return "en";
}

function getInitialSiteLanguage(): SiteLanguage {
  try {
    const saved = localStorage.getItem(SITE_LANGUAGE_KEY);
    if (saved === "fr" || saved === "en") return saved;
  } catch {
    // Fall back to the browser language when storage is unavailable.
  }
  return detectSiteLanguage();
}

const EN_TEXT: Record<string, string> = {
  "Une bibliothèque unifiée": "One unified library",
  "Retrouvez vos jeux Steam, Epic, GOG, Riot, EA, Ubisoft et vos jeux locaux dans un seul espace.": "Bring your Steam, Epic, GOG, Riot, EA, Ubisoft and locally installed games together in one place.",
  "TOUS VOS JEUX, AU MÊME ENDROIT": "ALL YOUR GAMES, IN ONE PLACE",
  "Toute votre collection, réunie dans une seule bibliothèque.": "Your entire collection, brought together in one library.",
  "Kami rassemble vos jeux Steam, Epic Games, GOG, Riot, EA, Ubisoft et vos installations locales. Retrouvez vos titres dans une vue unique, sans avoir à passer d’un launcher à l’autre.": "Kami brings together your Steam, Epic Games, GOG, Riot, EA, Ubisoft and locally installed games. Browse every title from one place without switching between launchers.",
  "Parcourez vos jeux depuis une bibliothèque centralisée.": "Browse your games from one central library.",
  "Filtrez, recherchez et triez votre collection.": "Filter, search and sort your collection.",
  "Retrouvez rapidement vos favoris et vos jeux récents.": "Quickly find your favourites and recently played games.",
  "Capture de la bibliothèque de jeux Kami Launcher": "Screenshot of the Kami Launcher game library",
  "Votre activité, en détail": "Your activity, at a glance",
  "Sessions, temps de jeu, calendriers, heatmaps et statistiques par jeu pour suivre vos habitudes.": "Sessions, playtime, calendars, heatmaps and per-game stats to help you understand your habits.",
  "VOTRE HISTORIQUE DE JEU": "YOUR GAMING HISTORY",
  "Comprenez vos habitudes, jeu après jeu.": "Understand your habits, one game at a time.",
  "L’espace Activité transforme votre historique en repères faciles à lire : temps de jeu, sessions, calendriers, heatmaps et statistiques par titre. Retrouvez votre rythme global et explorez les détails de votre collection.": "The Activity space turns your history into clear insights: playtime, sessions, calendars, heatmaps and per-game statistics. See your overall rhythm and explore your collection in detail.",
  "Suivez votre temps de jeu et vos sessions.": "Track your playtime and sessions.",
  "Visualisez votre activité dans le calendrier et les heatmaps.": "Explore your activity through calendars and heatmaps.",
  "Retrouvez des statistiques détaillées par jeu.": "Dive into detailed statistics for each game.",
  "Capture des statistiques et du récapitulatif d’activité de Kami Launcher": "Screenshot of Kami Launcher activity statistics and recap",
  "Capture Studio": "Capture Studio",
  "Replay buffer, clips, captures d’écran, marqueurs et raccourcis pour garder vos meilleurs moments.": "Replay buffer, clips, screenshots, markers and shortcuts to keep your best moments.",
  "VOS MEILLEURS MOMENTS, CONSERVÉS": "KEEP YOUR BEST MOMENTS",
  "Capturez ce qui compte, sans quitter votre jeu.": "Capture what matters without leaving your game.",
  "Capture Studio regroupe vos outils de capture dans un espace dédié. Gardez les dernières minutes avec le replay buffer, créez des clips, prenez des captures d’écran et ajoutez des marqueurs pour retrouver facilement une séquence.": "Capture Studio brings all your capture tools together in one place. Save the last few minutes with the replay buffer, create clips, take screenshots and add markers so you can find key moments again.",
  "Accédez au replay buffer et enregistrez un clip à la demande.": "Use the replay buffer and save a clip whenever you want.",
  "Retrouvez vos clips et captures d’écran au même endroit.": "Find your clips and screenshots in one place.",
  "Configurez vos raccourcis et vos marqueurs.": "Set up your shortcuts and markers.",
  "Capture de l’espace Capture Studio et du replay buffer de Kami Launcher": "Screenshot of Kami Launcher Capture Studio and replay buffer",
  "Une interface à votre image": "An interface that feels like yours",
  "Thèmes, couleurs, transparence, effets de verre, typographies et animations personnalisables.": "Customise themes, colours, transparency, glass effects, fonts and animations.",
  "APPARENCE STUDIO": "APPEARANCE STUDIO",
  "Composez une interface qui vous ressemble.": "Build an interface that reflects your style.",
  "Adaptez Kami à votre univers : choisissez vos thèmes et vos couleurs, ajustez la transparence et les effets de verre, puis personnalisez les éléments visuels de l’interface. L’aperçu ci-contre ouvre directement le véritable panneau Apparence.": "Make Kami your own: choose themes and colours, adjust transparency and glass effects, then customise the interface visuals. The preview here opens the actual Appearance panel.",
  "Personnalisez les thèmes, les couleurs et les accents.": "Customise themes, colours and accent tones.",
  "Ajustez la transparence et le rendu des panneaux.": "Adjust panel transparency and appearance.",
  "Retouchez les éléments visuels et les animations disponibles.": "Fine-tune visual elements and available animations.",
  "Capture réelle de l’Apparence Studio de Kami Launcher": "Screenshot of the Kami Launcher Appearance Studio",
  "Outils de performance": "Performance tools",
  "Des profils d’optimisation et réglages système adaptés aux possibilités de votre plateforme.": "Optimisation profiles and system settings tailored to your platform’s capabilities.",
  "BOOST & OPTIMISATION": "BOOST & OPTIMISATION",
  "Ajustez votre système selon votre façon de jouer.": "Tune your system to match the way you play.",
  "Le panneau Performance réunit des profils d’optimisation et des réglages avancés pour vos sessions. Les options proposées s’adaptent aux capacités détectées sur votre plateforme, afin de garder les réglages pertinents pour votre système.": "The Performance panel brings together optimisation profiles and advanced session settings. Available options adapt to your platform’s detected capabilities, keeping the controls relevant to your system.",
  "Choisissez un profil d’optimisation adapté à votre usage.": "Choose an optimisation profile that suits your needs.",
  "Ajustez les priorités du jeu et les options processeur disponibles.": "Adjust game priorities and available CPU options.",
  "Retrouvez les réglages système dans un panneau dédié.": "Manage system settings in one dedicated panel.",
  "Capture des outils de performance et des profils d’optimisation de Kami Launcher": "Screenshot of Kami Launcher performance tools and optimisation profiles",
  "Gérez les sauvegardes de vos jeux avec Ludusavi et les options de synchronisation configurées.": "Manage your game saves with Ludusavi and your configured sync options.",
  "SAVE MANAGER · LUDUSAVI": "SAVE MANAGER · LUDUSAVI",
  "Gardez la maîtrise de vos sauvegardes.": "Stay in control of your game saves.",
  "Save Manager s’appuie sur Ludusavi pour repérer les sauvegardes prises en charge, préparer des sauvegardes et restaurer vos données de jeu. La section dédiée présente également les options de synchronisation cloud gérées par Ludusavi et Rclone.": "Save Manager uses Ludusavi to detect supported game saves, create backups and restore your game data. Its dedicated section also presents the cloud sync options managed by Ludusavi and Rclone.",
  "Consultez les jeux et données de sauvegarde détectés.": "Browse detected games and their save data.",
  "Préparez des sauvegardes et restaurez vos fichiers.": "Create backups and restore your files.",
  "Accédez aux actions de synchronisation cloud configurées.": "Access your configured cloud sync actions.",
  "Capture réelle du Save Manager Ludusavi de Kami Launcher": "Screenshot of Kami Launcher Ludusavi Save Manager",
  "Navigation principale": "Main navigation",
  "Kami Launcher, accueil": "Kami Launcher, home",
  "Choisir la langue": "Choose language",
  "L’interface": "The interface",
  "Fonctionnalités": "Features",
  "Téléchargements": "Downloads",
  "VOTRE UNIVERS GAMING, UNIFIÉ": "YOUR GAMING WORLD, UNITED",
  "Tous vos jeux.": "All your games.",
  "Toute votre ": "Your entire ",
  "expérience.": "experience.",
  "Kami rassemble votre bibliothèque, vos statistiques, vos captures et vos réglages dans une interface unique, pensée pour vous laisser profiter de vos jeux.": "Kami brings your library, stats, captures and settings together in one interface, so you can focus on enjoying your games.",
  "Pensé pour les joueurs": "Built for players",
  "ACCUEIL": "HOME",
  "INTERFACE": "INTERFACE",
  "Écran d’accueil de Kami Launcher avec les détails d’un jeu": "Kami Launcher home screen showing game details",
  "Bibliothèque unifiée": "Unified library",
  "Tous vos jeux au même endroit": "All your games in one place",
  "Votre activité": "Your activity",
  "Sessions et statistiques détaillées": "Sessions and detailed statistics",
  "Points forts de Kami Launcher": "Kami Launcher highlights",
  "Un seul launcher": "One launcher",
  "Vos bibliothèques réunies": "All your libraries together",
  "Local d’abord": "Local first",
  "Vos données restent chez vous": "Your data stays on your device",
  "À votre image": "Make it yours",
  "Une interface personnalisable": "A customisable interface",
  "Projet transparent": "Open source",
  "Un projet transparent": "An open project",
  "DÉCOUVREZ KAMI": "DISCOVER KAMI",
  "Une seule interface.": "One interface.",
  "Tous vos essentiels.": "Everything you need.",
  "Explorez les vrais écrans de Kami Launcher. La démo en ligne reprend les composants de l’application et vous permet de naviguer dans ses différentes pages.": "Explore the real Kami Launcher screens. The online demo uses the application’s actual components and lets you navigate through its different sections.",
  "Bibliothèque de jeux de Kami Launcher": "Kami Launcher game library",
  "BIBLIOTHÈQUE": "LIBRARY",
  "VOTRE COLLECTION, ENFIN RÉUNIE": "YOUR COLLECTION, ALL IN ONE PLACE",
  "Retrouvez votre prochain jeu en un instant.": "Find your next game in an instant.",
  "Parcourez vos jeux, filtrez par plateforme, gérez vos favoris et retrouvez vos titres avec la recherche et les vues grille ou liste.": "Browse your games, filter by platform, manage favourites and find titles with search and grid or list views.",
  "Explorer la démo": "Explore the demo",
  "BIEN PLUS QU’UNE BIBLIOTHÈQUE": "MORE THAN JUST A LIBRARY",
  "Tout ce qui entoure": "Everything around",
  "votre expérience.": "your experience.",
  "Chaque espace est conçu pour fonctionner ensemble : votre collection, vos statistiques, vos réglages et vos sauvegardes restent accessibles depuis Kami.": "Every space is designed to work together: your collection, stats, settings and saves are always within reach in Kami.",
  "Découvrir ": "Discover ",
  "Voir le détail": "View details",
  "VISITE GUIDÉE DE L’APPLICATION": "A GUIDED TOUR OF THE APP",
  "Chaque fonctionnalité mérite son espace.": "Every feature has its place.",
  "Découvrez à quoi sert chaque partie de Kami grâce à une capture optimisée. Chaque bouton ouvre directement l’écran correspondant dans la démo du launcher.": "See what each part of Kami can do through an optimised screenshot. Every button opens the corresponding screen in the launcher demo.",
  "Explorer cette page dans la démo": "Explore this page in the demo",
  "CAPTURE DE L’APP": "APP SCREENSHOT",
  "VOTRE ENVIRONNEMENT": "YOUR SETUP",
  "Le contrôle reste": "You stay",
  "entre vos mains.": "in control.",
  "Kami privilégie le fonctionnement local. Les services connectés restent optionnels et les capacités disponibles dépendent de votre système et de vos outils.": "Kami prioritises local operation. Connected services are optional, and available capabilities depend on your system and tools.",
  "Synchronisation optionnelle": "Optional sync",
  "Retrouvez vos données sur plusieurs appareils avec une configuration compatible.": "Access your data across multiple devices with a compatible setup.",
  "Personnalisez les informations et visuels partagés avec Discord.": "Customise the information and visuals shared with Discord.",
  "Projet ouvert": "Open source project",
  "Le code et les évolutions du projet sont consultables sur GitHub.": "The source code and project progress are available on GitHub.",
  "À VOUS DE JOUER": "READY WHEN YOU ARE",
  "Entrez dans": "Step into",
  "l’univers Kami.": "the Kami universe.",
  "Parcourez l’interface en ligne ou téléchargez le launcher pour connecter vos jeux et retrouver vos données locales.": "Explore the online interface or download the launcher to connect your games and access your local data.",
  "Windows · Linux · macOS — fonctionnalités selon la plateforme": "Windows · Linux · macOS — features vary by platform",
  "Un launcher PC open source, pensé pour votre bibliothèque.": "An open-source PC launcher, built around your game library.",
  "Télécharger pour Windows": "Download for Windows",
  "Télécharger pour Mac": "Download for Mac",
  "Télécharger pour Linux": "Download for Linux",
  "Autres téléchargements sur GitHub": "More downloads on GitHub",
  "Tester vous-même en ligne": "Try it online",
  "Voir la démo du lanceur": "Explore the launcher demo"
};

function translate(text: string, language: SiteLanguage): string {
  return language === "fr" ? text : (EN_TEXT[text] ?? text);
}

function demoPageUrl(page: string) {
  return `${DEMO_URL}?page=${encodeURIComponent(page)}`;
}

const FEATURES = [
  {
    icon: Gamepad2,
    number: "01",
    title: "Une bibliothèque unifiée",
    copy: "Retrouvez vos jeux Steam, Epic, GOG, Riot, EA, Ubisoft et vos jeux locaux dans un seul espace.",
    page: "library",
    eyebrow: "TOUS VOS JEUX, AU MÊME ENDROIT",
    detailTitle: "Toute votre collection, réunie dans une seule bibliothèque.",
    description: "Kami rassemble vos jeux Steam, Epic Games, GOG, Riot, EA, Ubisoft et vos installations locales. Retrouvez vos titres dans une vue unique, sans avoir à passer d’un launcher à l’autre.",
    points: [
      "Parcourez vos jeux depuis une bibliothèque centralisée.",
      "Filtrez, recherchez et triez votre collection.",
      "Retrouvez rapidement vos favoris et vos jeux récents.",
    ],
    image: "game-launcher-library.webp",
    imageAlt: "Capture de la bibliothèque de jeux Kami Launcher",
  },
  {
    icon: Activity,
    number: "02",
    title: "Votre activité, en détail",
    copy: "Sessions, temps de jeu, calendriers, heatmaps et statistiques par jeu pour suivre vos habitudes.",
    page: "activity",
    eyebrow: "VOTRE HISTORIQUE DE JEU",
    detailTitle: "Comprenez vos habitudes, jeu après jeu.",
    description: "L’espace Activité transforme votre historique en repères faciles à lire : temps de jeu, sessions, calendriers, heatmaps et statistiques par titre. Retrouvez votre rythme global et explorez les détails de votre collection.",
    points: [
      "Suivez votre temps de jeu et vos sessions.",
      "Visualisez votre activité dans le calendrier et les heatmaps.",
      "Retrouvez des statistiques détaillées par jeu.",
    ],
    image: "game-launcher-wrapped.webp",
    imageAlt: "Capture des statistiques et du récapitulatif d’activité de Kami Launcher",
  },
  {
    icon: Video,
    number: "03",
    title: "Capture Studio",
    copy: "Replay buffer, clips, captures d’écran, marqueurs et raccourcis pour garder vos meilleurs moments.",
    page: "captures",
    eyebrow: "VOS MEILLEURS MOMENTS, CONSERVÉS",
    detailTitle: "Capturez ce qui compte, sans quitter votre jeu.",
    description: "Capture Studio regroupe vos outils de capture dans un espace dédié. Gardez les dernières minutes avec le replay buffer, créez des clips, prenez des captures d’écran et ajoutez des marqueurs pour retrouver facilement une séquence.",
    points: [
      "Accédez au replay buffer et enregistrez un clip à la demande.",
      "Retrouvez vos clips et captures d’écran au même endroit.",
      "Configurez vos raccourcis et vos marqueurs.",
    ],
    image: "game-launcher-replay.webp",
    imageAlt: "Capture de l’espace Capture Studio et du replay buffer de Kami Launcher",
  },
  {
    icon: Palette,
    number: "04",
    title: "Une interface à votre image",
    copy: "Thèmes, couleurs, transparence, effets de verre, typographies et animations personnalisables.",
    page: "appearance",
    eyebrow: "APPARENCE STUDIO",
    detailTitle: "Composez une interface qui vous ressemble.",
    description: "Adaptez Kami à votre univers : choisissez vos thèmes et vos couleurs, ajustez la transparence et les effets de verre, puis personnalisez les éléments visuels de l’interface. L’aperçu ci-contre ouvre directement le véritable panneau Apparence.",
    points: [
      "Personnalisez les thèmes, les couleurs et les accents.",
      "Ajustez la transparence et le rendu des panneaux.",
      "Retouchez les éléments visuels et les animations disponibles.",
    ],
    image: "game-launcher-appearance.webp",
    imageAlt: "Capture réelle de l’Apparence Studio de Kami Launcher",
  },
  {
    icon: Zap,
    number: "05",
    title: "Outils de performance",
    copy: "Des profils d’optimisation et réglages système adaptés aux possibilités de votre plateforme.",
    page: "boost",
    eyebrow: "BOOST & OPTIMISATION",
    detailTitle: "Ajustez votre système selon votre façon de jouer.",
    description: "Le panneau Performance réunit des profils d’optimisation et des réglages avancés pour vos sessions. Les options proposées s’adaptent aux capacités détectées sur votre plateforme, afin de garder les réglages pertinents pour votre système.",
    points: [
      "Choisissez un profil d’optimisation adapté à votre usage.",
      "Ajustez les priorités du jeu et les options processeur disponibles.",
      "Retrouvez les réglages système dans un panneau dédié.",
    ],
    image: "game-launcher-boost.webp",
    imageAlt: "Capture des outils de performance et des profils d’optimisation de Kami Launcher",
  },
  {
    icon: HardDrive,
    number: "06",
    title: "Save Manager",
    copy: "Gérez les sauvegardes de vos jeux avec Ludusavi et les options de synchronisation configurées.",
    page: "saves",
    eyebrow: "SAVE MANAGER · LUDUSAVI",
    detailTitle: "Gardez la maîtrise de vos sauvegardes.",
    description: "Save Manager s’appuie sur Ludusavi pour repérer les sauvegardes prises en charge, préparer des sauvegardes et restaurer vos données de jeu. La section dédiée présente également les options de synchronisation cloud gérées par Ludusavi et Rclone.",
    points: [
      "Consultez les jeux et données de sauvegarde détectés.",
      "Préparez des sauvegardes et restaurez vos fichiers.",
      "Accédez aux actions de synchronisation cloud configurées.",
    ],
    image: "game-launcher-saves.webp",
    imageAlt: "Capture réelle du Save Manager Ludusavi de Kami Launcher",
  },
];

function Screenshot({
  file,
  alt,
  className = "",
  loading = "lazy",
  fetchPriority = "auto",
}: {
  file: string;
  alt: string;
  className?: string;
  loading?: "eager" | "lazy";
  fetchPriority?: "high" | "low" | "auto";
}) {
  return (
    <img
      className={className}
      src={BASE + "screenshots/" + file}
      alt={alt}
      width={720}
      height={434}
      sizes="(max-width: 760px) 100vw, 50vw"
      loading={loading}
      decoding="async"
      fetchPriority={fetchPriority}
    />
  );
}

function DemoButton({ secondary = false, compact = false, language }: { secondary?: boolean; compact?: boolean; language: SiteLanguage }) {
  return (
    <a
      className={`site-button ${secondary ? "site-button-secondary" : "site-button-primary"} ${compact ? "site-button-compact" : ""}`}
      href={DEMO_URL}
    >
      {secondary ? <Play size={16} fill="currentColor" /> : <Sparkles size={16} />}
      <span>{translate(secondary ? "Tester vous-même en ligne" : "Voir la démo du lanceur", language)}</span>
      <ArrowUpRight size={15} className="button-arrow" />
    </a>
  );
}

function PlatformDownloads({ id, language }: { id?: string; language: SiteLanguage }) {
  return (
    <div className="platform-downloads" id={id}>
      <div className="platform-download-buttons">
        <button
          type="button"
          className="site-button site-button-download platform-download-button"
          onClick={() => void downloadLatestBuild("windows")}
        >
          <WindowsIcon className="platform-download-icon" />
          <span>{translate("Télécharger pour Windows", language)}</span>
        </button>
        <button
          type="button"
          className="site-button site-button-download platform-download-button"
          onClick={() => void downloadLatestBuild("macos")}
        >
          <AppleIcon className="platform-download-icon" />
          <span>{translate("Télécharger pour Mac", language)}</span>
        </button>
        <button
          type="button"
          className="site-button site-button-download platform-download-button"
          onClick={() => void downloadLatestBuild("linux")}
        >
          <Terminal size={16} />
          <span>{translate("Télécharger pour Linux", language)}</span>
        </button>
      </div>
      <a className="platform-download-more" href={RELEASES_URL} target="_blank" rel="noreferrer">
        {translate("Autres téléchargements sur GitHub", language)}
        <ArrowUpRight size={12} />
      </a>
    </div>
  );
}

export default function LandingPage() {
  const [language, setLanguage] = useState<SiteLanguage>(getInitialSiteLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = language === "fr" ? "Kami Launcher — Votre univers gaming, unifié" : "Kami Launcher — Your gaming world, united";
    const description = language === "fr"
      ? "Kami Launcher réunit votre bibliothèque de jeux, vos statistiques, vos captures et vos réglages dans une interface unique."
      : "Kami Launcher brings your game library, stats, captures and settings together in one interface.";
    document.querySelector('meta[name="description"]')?.setAttribute("content", description);
    document.querySelector('meta[property="og:title"]')?.setAttribute(
      "content",
      language === "fr" ? "Kami Launcher — Tous vos jeux. Toute votre expérience." : "Kami Launcher — All your games. Your entire experience."
    );
    document.querySelector('meta[property="og:description"]')?.setAttribute(
      "content",
      description
    );
  }, [language]);

  const chooseLanguage = (next: SiteLanguage) => {
    setLanguage(next);
    try { localStorage.setItem(SITE_LANGUAGE_KEY, next); } catch { /* keep the choice for this session */ }
  };

  const features = useMemo(() => FEATURES.map((feature) => ({
    ...feature,
    title: translate(feature.title, language),
    copy: translate(feature.copy, language),
    eyebrow: translate(feature.eyebrow, language),
    detailTitle: translate(feature.detailTitle, language),
    description: translate(feature.description, language),
    points: feature.points.map((point) => translate(point, language)),
    imageAlt: translate(feature.imageAlt, language),
  })), [language]);

  const tx = (text: string) => translate(text, language);

  return (
    <div className="kami-site">
      <header className="site-header">
        <nav className="site-nav site-shell" aria-label={tx("Navigation principale")}>
          <a className="brand-lockup" href={BASE} aria-label={tx("Kami Launcher, accueil")}>
            <img src={BASE + "game-launcher-logo.png"} alt="" width="36" height="36" />
            <span>Kami<span className="brand-light"> Launcher</span></span>
          </a>
          <div className="nav-links">
            <a href="#interface">{tx("L’interface")}</a>
            <a href="#features">{tx("Fonctionnalités")}</a>
          </div>
          <div className="nav-actions">
            <div className="site-language-switch" role="group" aria-label={tx("Choisir la langue")}>
              <button type="button" onClick={() => chooseLanguage("fr")} className={language === "fr" ? "active" : ""} aria-pressed={language === "fr"}>FR</button>
              <button type="button" onClick={() => chooseLanguage("en")} className={language === "en" ? "active" : ""} aria-pressed={language === "en"}>EN</button>
            </div>
            <DemoButton compact secondary language={language} />
            <a className="nav-download" href="#downloads">
              <Download size={15} /> {tx("Téléchargements")}
            </a>
          </div>
        </nav>
      </header>

      <main>
        <section id="top" className="hero-section site-shell">
          <div className="hero-copy">
            <motion.div
              className="hero-kicker"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
            >
              <span className="status-dot" /> {tx("VOTRE UNIVERS GAMING, UNIFIÉ")}
            </motion.div>
            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.06, duration: 0.55 }}
            >
              {tx("Tous vos jeux.")}
              <br />
              {tx("Toute votre ")}<span>{tx("expérience.")}</span>
            </motion.h1>
            <motion.p
              className="hero-lead"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12, duration: 0.55 }}
            >
              {tx("Kami rassemble votre bibliothèque, vos statistiques, vos captures et vos réglages dans une interface unique, pensée pour vous laisser profiter de vos jeux.")}
            </motion.p>
            <motion.div
              className="hero-actions"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.55 }}
            >
              <PlatformDownloads id="downloads" language={language} />
              <DemoButton language={language} />
            </motion.div>
            <div className="hero-meta">
              <span><ShieldCheck size={14} /> Open source</span>
              <span><Monitor size={14} /> Windows · Linux · macOS</span>
              <span><Heart size={14} /> {tx("Pensé pour les joueurs")}</span>
            </div>
          </div>

          <motion.div
            className="hero-product"
            initial={{ opacity: 0, scale: 0.96, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ delay: 0.12, duration: 0.7 }}
          >
            <div className="hero-glow" />
            <div className="product-window">
              <div className="product-window-bar">
                <div className="window-lights"><i /><i /><i /></div>
                <span>KAMI LAUNCHER <b>/</b> {tx("ACCUEIL")}</span>
                <span className="window-live"><i /> {tx("INTERFACE")}</span>
              </div>
              <div className="product-image-wrap">
                <Screenshot
                  file="game-launcher-hero.webp"
                  loading="eager"
                  fetchPriority="high"
                  alt={tx("Écran d’accueil de Kami Launcher avec les détails d’un jeu")}
                  className="product-image"
                />
              </div>
            </div>
            <div className="hero-float hero-float-library">
              <span className="float-icon"><Gamepad2 size={17} /></span>
              <span><strong>{tx("Bibliothèque unifiée")}</strong><small>{tx("Tous vos jeux au même endroit")}</small></span>
            </div>
            <div className="hero-float hero-float-activity">
              <span className="float-icon"><Activity size={17} /></span>
              <span><strong>{tx("Votre activité")}</strong><small>{tx("Sessions et statistiques détaillées")}</small></span>
            </div>
          </motion.div>
        </section>

        <section className="proof-strip site-shell" aria-label={tx("Points forts de Kami Launcher")}>
          <div><strong>{tx("Un seul launcher")}</strong><span>{tx("Vos bibliothèques réunies")}</span></div>
          <div><strong>{tx("Local d’abord")}</strong><span>{tx("Vos données restent chez vous")}</span></div>
          <div><strong>{tx("À votre image")}</strong><span>{tx("Une interface personnalisable")}</span></div>
          <div><strong>{tx("Open source")}</strong><span>{tx("Un projet transparent")}</span></div>
        </section>

        <section id="interface" className="interface-section section-block site-shell">
          <div className="section-heading">
            <div>
              <span className="section-eyebrow">{tx("DÉCOUVREZ KAMI")}</span>
              <h2>{tx("Une seule interface.")}<br /><span>{tx("Tous vos essentiels.")}</span></h2>
            </div>
            <div className="section-aside">
              <p>
                {tx("Explorez les vrais écrans de Kami Launcher. La démo en ligne reprend les composants de l’application et vous permet de naviguer dans ses différentes pages.")}
              </p>
              <DemoButton compact language={language} />
            </div>
          </div>

          <a className="library-feature" href={DEMO_URL}>
            <div className="library-feature-image">
              <Screenshot
                file="game-launcher-library.webp"
                alt={tx("Bibliothèque de jeux de Kami Launcher")}
              />
              <span className="image-corner-label"><Gamepad2 size={13} /> {tx("BIBLIOTHÈQUE")}</span>
            </div>
            <div className="library-feature-copy">
              <span className="section-eyebrow">{tx("VOTRE COLLECTION, ENFIN RÉUNIE")}</span>
              <h3>{tx("Retrouvez votre prochain jeu en un instant.")}</h3>
              <p>{tx("Parcourez vos jeux, filtrez par plateforme, gérez vos favoris et retrouvez vos titres avec la recherche et les vues grille ou liste.")}</p>
              <span className="text-link">{tx("Explorer la démo")} <ArrowRight size={15} /></span>
            </div>
          </a>
        </section>

        <section id="features" className="feature-section section-block">
          <div className="site-shell">
            <div className="section-heading">
              <div>
                <span className="section-eyebrow">{tx("BIEN PLUS QU’UNE BIBLIOTHÈQUE")}</span>
                <h2>{tx("Tout ce qui entoure")}<br /><span>{tx("votre expérience.")}</span></h2>
              </div>
              <p>
                {tx("Chaque espace est conçu pour fonctionner ensemble : votre collection, vos statistiques, vos réglages et vos sauvegardes restent accessibles depuis Kami.")}
              </p>
            </div>
            <div className="feature-grid">
              {features.map((feature) => {
                const Icon = feature.icon;
                return (
                  <a
                    className="feature-card glass-panel"
                    href={`#feature-${feature.page}`}
                    key={feature.number}
                    aria-label={`${tx("Découvrir ")}${feature.title}`}
                  >
                    <div className="feature-card-top">
                      <span className="feature-icon"><Icon size={19} /></span>
                      <span>{feature.number}</span>
                    </div>
                    <h3>{feature.title}</h3>
                    <p>{feature.copy}</p>
                    <span className="feature-card-footer">{tx("Voir le détail")} <ArrowRight size={14} /></span>
                  </a>
                );
              })}
            </div>

            <div className="feature-details-heading">
              <div>
                <span className="section-eyebrow">{tx("VISITE GUIDÉE DE L’APPLICATION")}</span>
                <h3>{tx("Chaque fonctionnalité mérite son espace.")}</h3>
              </div>
              <p>
                {tx("Découvrez à quoi sert chaque partie de Kami grâce à une capture optimisée. Chaque bouton ouvre directement l’écran correspondant dans la démo du launcher.")}
              </p>
            </div>

            <div className="feature-details-list">
              {features.map((feature, index) => (
                <article
                  className={`feature-detail ${index % 2 === 1 ? "feature-detail-reverse" : ""}`}
                  id={`feature-${feature.page}`}
                  key={feature.page}
                >
                  <div className="feature-detail-copy">
                    <span className="feature-detail-eyebrow">{feature.number} / {feature.eyebrow}</span>
                    <h3>{feature.detailTitle}</h3>
                    <p>{feature.description}</p>
                    <ul className="feature-detail-points">
                      {feature.points.map((point) => <li key={point}>{point}</li>)}
                    </ul>
                    <a className="site-button site-button-primary feature-detail-cta" href={demoPageUrl(feature.page)}>
                      <Play size={15} fill="currentColor" />
                      <span>{tx("Explorer cette page dans la démo")}</span>
                      <ArrowUpRight size={15} className="button-arrow" />
                    </a>
                  </div>

                  <div className="feature-preview">
                    <div className="feature-preview-toolbar">
                      <span className="feature-preview-lights"><i /><i /><i /></span>
                      <span className="feature-preview-label">KAMI LAUNCHER <b>/</b> {feature.title}</span>
                      <span className="feature-preview-tag">{tx("CAPTURE DE L’APP")}</span>
                    </div>
                    <div className="feature-preview-screen">
                      <Screenshot
                        file={feature.image}
                        alt={feature.imageAlt || feature.title}
                        className="feature-preview-image"
                      />
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="ecosystem-section section-block">
          <div className="site-shell ecosystem-inner">
            <div>
              <span className="section-eyebrow">{tx("VOTRE ENVIRONNEMENT")}</span>
              <h2>{tx("Le contrôle reste")}<br /><span>{tx("entre vos mains.")}</span></h2>
              <p>{tx("Kami privilégie le fonctionnement local. Les services connectés restent optionnels et les capacités disponibles dépendent de votre système et de vos outils.")}</p>
            </div>
            <div className="ecosystem-points">
              <div><span className="ecosystem-icon"><ShieldCheck size={17} /></span><span><strong>{tx("Local d’abord")}</strong><small>{tx("Vos bibliothèques et historiques restent sur votre appareil.")}</small></span></div>
              <div><span className="ecosystem-icon"><Cloud size={17} /></span><span><strong>{tx("Synchronisation optionnelle")}</strong><small>{tx("Retrouvez vos données sur plusieurs appareils avec une configuration compatible.")}</small></span></div>
              <div><span className="ecosystem-icon"><AudioLines size={17} /></span><span><strong>Discord Rich Presence</strong><small>{tx("Personnalisez les informations et visuels partagés avec Discord.")}</small></span></div>
              <div><span className="ecosystem-icon"><Github size={17} /></span><span><strong>{tx("Projet ouvert")}</strong><small>{tx("Le code et les évolutions du projet sont consultables sur GitHub.")}</small></span></div>
            </div>
          </div>
        </section>

        <section className="final-section site-shell">
          <div className="final-card">
            <div className="final-orb"><img src={BASE + "game-launcher-logo.png"} alt="" /></div>
            <span className="section-eyebrow">{tx("À VOUS DE JOUER")}</span>
            <h2>{tx("Entrez dans")}<br /><span>{tx("l’univers Kami.")}</span></h2>
            <p>{tx("Parcourez l’interface en ligne ou téléchargez le launcher pour connecter vos jeux et retrouver vos données locales.")}</p>
            <div className="final-actions">
              <DemoButton language={language} />
              <PlatformDownloads language={language} />
            </div>
            <span className="platform-note">{tx("Windows · Linux · macOS — fonctionnalités selon la plateforme")}</span>
          </div>
        </section>
      </main>

      <footer className="site-footer site-shell">
        <a className="brand-lockup" href={BASE}>
          <img src={BASE + "game-launcher-logo.png"} alt="" width="29" height="29" />
          <span>Kami<span className="brand-light"> Launcher</span></span>
        </a>
        <span>{tx("Un launcher PC open source, pensé pour votre bibliothèque.")}</span>
        <div className="footer-links">
          <a href={DISCORD_URL} target="_blank" rel="noreferrer">Discord</a>
          <a href={REPOSITORY_URL} target="_blank" rel="noreferrer"><Github size={14} /> GitHub</a>
          <a href={RELEASES_URL} target="_blank" rel="noreferrer">Releases <ArrowUpRight size={13} /></a>
        </div>
      </footer>
    </div>
  );
}
