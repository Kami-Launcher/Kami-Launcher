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
  Video,
  Zap,
} from "lucide-react";

const BASE = import.meta.env.BASE_URL || "/";
const DEMO_URL = BASE + "demo/";
const RELEASES_URL = "https://github.com/LeNomade75/Kami-Launcher/releases/latest";
const REPOSITORY_URL = "https://github.com/LeNomade75/Kami-Launcher";
const DISCORD_URL = "https://discord.gg/tMqwcEmC9W";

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
    image: "game-launcher-library.png",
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
    image: "game-launcher-wrapped.png",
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
    image: "game-launcher-replay.png",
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
    image: "game-launcher-boost.png",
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

const SHOWCASES = [
  {
    image: "game-launcher-replay.png",
    eyebrow: "CAPTURE STUDIO",
    title: "Ne perdez plus vos meilleurs moments.",
    copy: "Replay buffer, clips et captures réunis dans un espace dédié.",
    size: "showcase-large",
  },
  {
    image: "game-launcher-boost.png",
    eyebrow: "PERFORMANCE",
    title: "Gardez le contrôle.",
    copy: "Retrouvez vos profils et réglages de performance.",
    size: "",
  },
  {
    image: "game-launcher-social.png",
    eyebrow: "SOCIAL",
    title: "Jouez ensemble.",
    copy: "Profil, présence et activité de vos amis.",
    size: "",
  },
  {
    image: "game-launcher-wrapped.png",
    eyebrow: "STATISTIQUES",
    title: "Revivez votre année de jeu.",
    copy: "Sessions, temps de jeu et récapitulatifs.",
    size: "showcase-wide",
  },
];

function Screenshot({
  file,
  alt,
  className = "",
}: {
  file: string;
  alt: string;
  className?: string;
}) {
  return (
    <img
      className={className}
      src={BASE + "screenshots/" + file}
      alt={alt}
      loading="lazy"
      decoding="async"
    />
  );
}

function DemoButton({ secondary = false, compact = false }: { secondary?: boolean; compact?: boolean }) {
  return (
    <a
      className={`site-button ${secondary ? "site-button-secondary" : "site-button-primary"} ${compact ? "site-button-compact" : ""}`}
      href={DEMO_URL}
    >
      {secondary ? <Play size={16} fill="currentColor" /> : <Sparkles size={16} />}
      <span>{secondary ? "Tester vous-même en ligne" : "Voir la démo du lanceur"}</span>
      <ArrowUpRight size={15} className="button-arrow" />
    </a>
  );
}

export default function LandingPage() {
  return (
    <div className="kami-site">
      <header className="site-header">
        <nav className="site-nav site-shell" aria-label="Navigation principale">
          <a className="brand-lockup" href={BASE} aria-label="Kami Launcher, accueil">
            <img src={BASE + "game-launcher-logo.png"} alt="" width="36" height="36" />
            <span>Kami<span className="brand-light"> Launcher</span></span>
          </a>
          <div className="nav-links">
            <a href="#interface">L’interface</a>
            <a href="#features">Fonctionnalités</a>
            <a href="#showcase">Aperçus</a>
          </div>
          <div className="nav-actions">
            <DemoButton compact secondary />
            <a className="nav-download" href={RELEASES_URL} target="_blank" rel="noreferrer">
              <Download size={15} /> Télécharger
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
              <span className="status-dot" /> VOTRE UNIVERS GAMING, UNIFIÉ
            </motion.div>
            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.06, duration: 0.55 }}
            >
              Tous vos jeux.
              <br />
              Toute votre <span>expérience.</span>
            </motion.h1>
            <motion.p
              className="hero-lead"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12, duration: 0.55 }}
            >
              Kami rassemble votre bibliothèque, vos statistiques, vos captures et vos
              réglages dans une interface unique, pensée pour vous laisser profiter de vos jeux.
            </motion.p>
            <motion.div
              className="hero-actions"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.55 }}
            >
              <DemoButton />
              <a className="site-button site-button-download" href={RELEASES_URL} target="_blank" rel="noreferrer">
                <Download size={16} /> Télécharger Kami
              </a>
            </motion.div>
            <div className="hero-meta">
              <span><ShieldCheck size={14} /> Open source</span>
              <span><Monitor size={14} /> Windows · Linux · macOS</span>
              <span><Heart size={14} /> Pensé pour les joueurs</span>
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
                <span>KAMI LAUNCHER <b>/</b> ACCUEIL</span>
                <span className="window-live"><i /> INTERFACE</span>
              </div>
              <div className="product-image-wrap">
                <Screenshot
                  file="game-launcher-hero.png"
                  alt="Écran d’accueil de Kami Launcher avec les détails d’un jeu"
                  className="product-image"
                />
              </div>
            </div>
            <div className="hero-float hero-float-library">
              <span className="float-icon"><Gamepad2 size={17} /></span>
              <span><strong>Bibliothèque unifiée</strong><small>Tous vos jeux au même endroit</small></span>
            </div>
            <div className="hero-float hero-float-activity">
              <span className="float-icon"><Activity size={17} /></span>
              <span><strong>Votre activité</strong><small>Sessions et statistiques détaillées</small></span>
            </div>
          </motion.div>
        </section>

        <section className="proof-strip site-shell" aria-label="Points forts de Kami Launcher">
          <div><strong>Un seul launcher</strong><span>Vos bibliothèques réunies</span></div>
          <div><strong>Local d’abord</strong><span>Vos données restent chez vous</span></div>
          <div><strong>À votre image</strong><span>Une interface personnalisable</span></div>
          <div><strong>Open source</strong><span>Un projet transparent</span></div>
        </section>

        <section id="interface" className="interface-section section-block site-shell">
          <div className="section-heading">
            <div>
              <span className="section-eyebrow">DÉCOUVREZ KAMI</span>
              <h2>Une seule interface.<br /><span>Tous vos essentiels.</span></h2>
            </div>
            <div className="section-aside">
              <p>
                Explorez les vrais écrans de Kami Launcher. La démo en ligne reprend les composants
                de l’application et vous permet de naviguer dans ses différentes pages.
              </p>
              <DemoButton compact />
            </div>
          </div>

          <a className="library-feature" href={DEMO_URL}>
            <div className="library-feature-image">
              <Screenshot
                file="game-launcher-library.png"
                alt="Bibliothèque de jeux de Kami Launcher"
              />
              <span className="image-corner-label"><Gamepad2 size={13} /> BIBLIOTHÈQUE</span>
            </div>
            <div className="library-feature-copy">
              <span className="section-eyebrow">VOTRE COLLECTION, ENFIN RÉUNIE</span>
              <h3>Retrouvez votre prochain jeu en un instant.</h3>
              <p>
                Parcourez vos jeux, filtrez par plateforme, gérez vos favoris et retrouvez vos
                titres avec la recherche et les vues grille ou liste.
              </p>
              <span className="text-link">Explorer la démo <ArrowRight size={15} /></span>
            </div>
          </a>
        </section>

        <section id="features" className="feature-section section-block">
          <div className="site-shell">
            <div className="section-heading">
              <div>
                <span className="section-eyebrow">BIEN PLUS QU’UNE BIBLIOTHÈQUE</span>
                <h2>Tout ce qui entoure<br /><span>votre expérience.</span></h2>
              </div>
              <p>
                Chaque espace est conçu pour fonctionner ensemble : votre collection, vos
                statistiques, vos réglages et vos sauvegardes restent accessibles depuis Kami.
              </p>
            </div>
            <div className="feature-grid">
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <a
                    className="feature-card glass-panel"
                    href={`#feature-${feature.page}`}
                    key={feature.number}
                    aria-label={`Découvrir ${feature.title}`}
                  >
                    <div className="feature-card-top">
                      <span className="feature-icon"><Icon size={19} /></span>
                      <span>{feature.number}</span>
                    </div>
                    <h3>{feature.title}</h3>
                    <p>{feature.copy}</p>
                    <span className="feature-card-footer">Voir le détail <ArrowRight size={14} /></span>
                  </a>
                );
              })}
            </div>

            <div className="feature-details-heading">
              <div>
                <span className="section-eyebrow">VISITE GUIDÉE DE L’APPLICATION</span>
                <h3>Chaque fonctionnalité mérite son espace.</h3>
              </div>
              <p>
                Découvrez à quoi sert chaque partie de Kami et visualisez l’écran correspondant.
                Les aperçus interactifs ouvrent directement la bonne page du launcher.
              </p>
            </div>

            <div className="feature-details-list">
              {FEATURES.map((feature, index) => (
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
                      <span>Explorer cette page dans la démo</span>
                      <ArrowUpRight size={15} className="button-arrow" />
                    </a>
                  </div>

                  <div className="feature-preview">
                    <div className="feature-preview-toolbar">
                      <span className="feature-preview-lights"><i /><i /><i /></span>
                      <span className="feature-preview-label">KAMI LAUNCHER <b>/</b> {feature.title}</span>
                      <span className="feature-preview-tag">{feature.image ? "CAPTURE DE L’APP" : "APERÇU INTERACTIF"}</span>
                    </div>
                    <div className="feature-preview-screen">
                      {feature.image ? (
                        <Screenshot file={feature.image} alt={feature.imageAlt || feature.title} className="feature-preview-image" />
                      ) : (
                        <iframe
                          className="feature-live-preview"
                          src={`${demoPageUrl(feature.page)}&embedded=1`}
                          title={`Aperçu interactif de ${feature.title} dans Kami Launcher`}
                          loading="lazy"
                        />
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="showcase" className="showcase-section section-block site-shell">
          <div className="section-heading">
            <div>
              <span className="section-eyebrow">CHAQUE ÉCRAN A SA PLACE</span>
              <h2>Conçu pour être<br /><span>agréable à utiliser.</span></h2>
            </div>
            <p>
              Des panneaux détaillés aux statistiques, chaque partie du launcher conserve la même
              identité visuelle et les mêmes repères.
            </p>
          </div>
          <div className="showcase-grid">
            {SHOWCASES.map((item) => (
              <a className={`showcase-card glass-panel ${item.size}`} href={DEMO_URL} key={item.image}>
                <div className="showcase-copy">
                  <span className="section-eyebrow">{item.eyebrow}</span>
                  <h3>{item.title}</h3>
                  <p>{item.copy}</p>
                </div>
                <div className="showcase-image">
                  <Screenshot file={item.image} alt={item.title} />
                </div>
              </a>
            ))}
          </div>
          <div className="showcase-cta">
            <span>Envie de parcourir chaque page par vous-même ?</span>
            <DemoButton compact />
          </div>
        </section>

        <section className="ecosystem-section section-block">
          <div className="site-shell ecosystem-inner">
            <div>
              <span className="section-eyebrow">VOTRE ENVIRONNEMENT</span>
              <h2>Le contrôle reste<br /><span>entre vos mains.</span></h2>
              <p>
                Kami privilégie le fonctionnement local. Les services connectés restent optionnels
                et les capacités disponibles dépendent de votre système et de vos outils.
              </p>
            </div>
            <div className="ecosystem-points">
              <div><span className="ecosystem-icon"><ShieldCheck size={17} /></span><span><strong>Local d’abord</strong><small>Vos bibliothèques et historiques restent sur votre appareil.</small></span></div>
              <div><span className="ecosystem-icon"><Cloud size={17} /></span><span><strong>Synchronisation optionnelle</strong><small>Retrouvez vos données sur plusieurs appareils avec une configuration compatible.</small></span></div>
              <div><span className="ecosystem-icon"><AudioLines size={17} /></span><span><strong>Discord Rich Presence</strong><small>Personnalisez les informations et visuels partagés avec Discord.</small></span></div>
              <div><span className="ecosystem-icon"><Github size={17} /></span><span><strong>Projet ouvert</strong><small>Le code et les évolutions du projet sont consultables sur GitHub.</small></span></div>
            </div>
          </div>
        </section>

        <section className="final-section site-shell">
          <div className="final-card">
            <div className="final-orb"><img src={BASE + "game-launcher-logo.png"} alt="" /></div>
            <span className="section-eyebrow">À VOUS DE JOUER</span>
            <h2>Entrez dans<br /><span>l’univers Kami.</span></h2>
            <p>
              Parcourez l’interface en ligne ou téléchargez le launcher pour connecter vos jeux
              et retrouver vos données locales.
            </p>
            <div className="final-actions">
              <DemoButton />
              <a className="site-button site-button-secondary" href={RELEASES_URL} target="_blank" rel="noreferrer">
                <Download size={16} /> Télécharger la dernière version
              </a>
            </div>
            <span className="platform-note">Windows · Linux · macOS — fonctionnalités selon la plateforme</span>
          </div>
        </section>
      </main>

      <footer className="site-footer site-shell">
        <a className="brand-lockup" href={BASE}>
          <img src={BASE + "game-launcher-logo.png"} alt="" width="29" height="29" />
          <span>Kami<span className="brand-light"> Launcher</span></span>
        </a>
        <span>Un launcher PC open source, pensé pour votre bibliothèque.</span>
        <div className="footer-links">
          <a href={DISCORD_URL} target="_blank" rel="noreferrer">Discord</a>
          <a href={REPOSITORY_URL} target="_blank" rel="noreferrer"><Github size={14} /> GitHub</a>
          <a href={RELEASES_URL} target="_blank" rel="noreferrer">Releases <ArrowUpRight size={13} /></a>
        </div>
      </footer>
    </div>
  );
}
