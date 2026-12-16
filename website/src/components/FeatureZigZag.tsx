import { ImagePlus, Video, ArrowRight } from "lucide-react";
import type { PaletteConfig } from "../data/gameLauncherData";
import type { ArticleId } from "../data/gameLauncherBlog";
import { getArticleHref } from "../data/seo";
import type { LightboxImage } from "./ImageLightbox";

interface FeatureZigZagProps {
  palette: PaletteConfig;
  onOpenArticle: (id: ArticleId) => void;
  onOpenLightbox: (img: LightboxImage) => void;
}

interface FeatureItem {
  id: string;
  articleId: ArticleId;
  title: string;
  eyebrow: string;
  paragraphs: string[];
  ctaLabel: string;
  mediaKind: "image" | "video";
  mediaPath: string;
  mediaLabel: string;
  reverse?: boolean;
}

const FEATURES: FeatureItem[] = [
  {
    id: "library", articleId: "unified-library", eyebrow: "01 · Bibliothèque unifiée",
    title: "Tous vos jeux. Un seul endroit.",
    paragraphs: [
      "Retrouvez vos jeux Steam, Epic Games, Riot, Battle.net, Ubisoft Connect, EA app, GOG, Xbox et vos jeux locaux dans une bibliothèque claire.",
      "Les intégrations récentes étendent la détection à Rockstar Games Launcher et RecompLauncher. Prism Launcher est également pris en charge sur macOS. Les sources disponibles dépendent de votre système.",
    ],
    ctaLabel: "Découvrir la bibliothèque", mediaKind: "image",
    mediaPath: "website/public/screenshots/features/kami-unified-library.png",
    mediaLabel: "Capture de la bibliothèque avec filtres, favoris et jaquettes",
  },
  {
    id: "epic", articleId: "epic-rockstar-recomp", eyebrow: "02 · Nouvelles intégrations",
    title: "Des intégrations qui vont plus loin.",
    paragraphs: [
      "La détection Epic gère davantage de formats de manifestes et peut enrichir les fiches avec les métadonnées EGData : nom officiel, description, identifiant de lancement et illustrations.",
      "Rockstar Games Launcher et RecompLauncher rejoignent les sources prises en charge. Sur RecompLauncher, le lancement conserve son suivi de jeu et ses sauvegardes.",
    ],
    ctaLabel: "Voir les intégrations", mediaKind: "video",
    mediaPath: "website/public/videos/features/kami-launcher-integrations.mp4",
    mediaLabel: "Vidéo de démonstration Epic, Rockstar et RecompLauncher", reverse: true,
  },
  {
    id: "appearance", articleId: "themes-and-language", eyebrow: "03 · Apparence & langues",
    title: "Une interface à votre image.",
    paragraphs: [
      "Personnalisez les couleurs, les effets de verre, la vignette et la couleur de l’écran de chargement. Les réglages de thème ont été affinés pour rester cohérents pendant le démarrage.",
      "Choisissez votre langue dès le premier lancement : français, anglais, espagnol, allemand ou polonais. Les traductions couvrent désormais les paramètres, docks, notifications et menus.",
    ],
    ctaLabel: "Personnaliser Kami", mediaKind: "image",
    mediaPath: "website/public/screenshots/features/kami-appearance-language.png",
    mediaLabel: "Capture de l’éditeur de thème et du sélecteur de langue",
  },
  {
    id: "replay", articleId: "instant-replay", eyebrow: "04 · Capture Studio",
    title: "Ne ratez plus les moments importants.",
    paragraphs: [
      "Le replay buffer s’appuie sur les encodeurs matériels disponibles et sur des chemins de capture optimisés, notamment le transfert GPU sans aller-retour CPU lorsque la configuration le permet.",
      "Réglez la durée, la qualité et les sources audio, puis retrouvez vos clips dans la galerie. La disponibilité varie selon l’OS, les pilotes et l’environnement de bureau.",
    ],
    ctaLabel: "Configurer le replay", mediaKind: "video",
    mediaPath: "website/public/videos/features/kami-instant-replay.mp4",
    mediaLabel: "Vidéo de démonstration du replay buffer", reverse: true,
  },
  {
    id: "auto-clips", articleId: "smart-auto-clips", eyebrow: "05 · Auto-Clips intelligents",
    title: "Les highlights se montent tout seuls.",
    paragraphs: [
      "Les événements proches peuvent désormais être regroupés dans une seule séquence : le premier ouvre une fenêtre, les suivants la prolongent et peuvent faire évoluer le nom du clip avant une sauvegarde unique.",
      "Les détections s’appuient sur les intégrations disponibles, les succès Steam, certaines API de jeu et l’OCR Windows. Un récapitulatif de fin de match présente les clips et événements détectés.",
    ],
    ctaLabel: "Comprendre les Auto-Clips", mediaKind: "video",
    mediaPath: "website/public/videos/features/kami-smart-auto-clips.mp4",
    mediaLabel: "Vidéo d’une séquence d’événements regroupés en clip",
  },
  {
    id: "boost", articleId: "game-boost", eyebrow: "06 · Game Launcher Boost",
    title: "Des optimisations pensées pour la session.",
    paragraphs: [
      "Pendant une partie reconnue, Kami peut ajuster certains paramètres d’alimentation et de priorité, cibler le GPU dédié et limiter la contention de quelques applications d’arrière-plan connues.",
      "Les changements temporaires sont restaurés à la fin de la session. Le système évite de vider la mémoire du jeu et signale les actions bloquées par certains anti-cheats. Aucun gain de FPS n’est garanti.",
    ],
    ctaLabel: "Voir comment fonctionne Boost", mediaKind: "image",
    mediaPath: "website/public/screenshots/features/kami-game-boost.png",
    mediaLabel: "Capture des profils et indicateurs Game Launcher Boost", reverse: true,
  },
  {
    id: "saves", articleId: "save-manager", eyebrow: "07 · Save Manager",
    title: "Vos sauvegardes restent sous contrôle.",
    paragraphs: [
      "L’intégration Ludusavi permet de détecter les sauvegardes prises en charge, de les sauvegarder et de les restaurer individuellement ou en lot.",
      "Rclone peut connecter les actions d’envoi et de récupération à un stockage cloud configuré. Vérifiez toujours une archive et gardez une copie avant toute restauration.",
    ],
    ctaLabel: "Protéger ses sauvegardes", mediaKind: "image",
    mediaPath: "website/public/screenshots/features/kami-save-manager.png",
    mediaLabel: "Capture du Save Manager et de la liste des sauvegardes",
  },
  {
    id: "sync", articleId: "sync-and-mobile", eyebrow: "08 · Synchronisation",
    title: "Votre activité, sur tous vos appareils.",
    paragraphs: [
      "Utilisez Kami entièrement en local ou configurez la synchronisation optionnelle avec Supabase pour partager les sessions et certaines statistiques entre ordinateurs.",
      "Le compagnon mobile Kami Activity est une PWA dédiée à la consultation des statistiques synchronisées. Il ne lance pas les jeux et n’accède pas aux fichiers du PC.",
    ],
    ctaLabel: "Configurer la synchronisation", mediaKind: "image",
    mediaPath: "website/public/screenshots/features/kami-mobile-companion.png",
    mediaLabel: "Capture du compagnon mobile et des appareils synchronisés", reverse: true,
  },
  {
    id: "updates", articleId: "updates-and-troubleshooting", eyebrow: "09 · Mises à jour",
    title: "Restez à jour, sans interrompre une partie.",
    paragraphs: [
      "Le système de mise à jour peut télécharger les nouvelles versions en arrière-plan, vérifier leur signature et installer la mise à jour sans fenêtre d’installateur.",
      "L’installation n’intervient pas pendant une session de jeu. Vous gardez aussi un contrôle manuel depuis Paramètres → Mises à jour.",
    ],
    ctaLabel: "Comprendre les mises à jour", mediaKind: "video",
    mediaPath: "website/public/videos/features/kami-silent-updates.mp4",
    mediaLabel: "Vidéo de démonstration de la mise à jour silencieuse",
  },
];

export function FeatureZigZag({ palette, onOpenArticle }: FeatureZigZagProps) {
  return (
    <div className="py-4 sm:py-8">
      <div className="u-shell pb-8">
        <p className="text-xs sm:text-sm font-semibold uppercase tracking-[0.18em]" style={{ color: palette.accentHex }}>L’écosystème Kami</p>
        <h2 className="mt-4 max-w-[850px] text-[38px] sm:text-[54px] lg:text-[68px] leading-[0.98] tracking-[-0.055em] font-semibold text-[#f5f5f5]">Bien plus qu’un simple launcher.</h2>
        <p className="mt-5 max-w-[660px] text-base sm:text-lg leading-relaxed text-[#bdbdbd]">Une bibliothèque unifiée, des outils de jeu, des captures intelligentes et des réglages qui vous laissent le contrôle.</p>
      </div>
      {FEATURES.map((item) => (
        <section key={item.id} id={item.id} className="py-12 sm:py-16 lg:py-[72px]">
          <div className="u-shell grid grid-cols-1 md:grid-cols-2 items-center gap-9 lg:gap-[76px]">
            <div className={`max-w-[520px] ${item.reverse ? "order-1 md:order-2" : "order-1"}`}>
              <span className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: palette.accentHex }}>{item.eyebrow}</span>
              <h3 className="mt-4 font-semibold text-[34px] sm:text-[43px] lg:text-[50px] leading-[1.02] tracking-[-0.05em] text-[#f5f5f5]" style={{ textWrap: "balance" }}>{item.title}</h3>
              {item.paragraphs.map((paragraph, index) => <p key={index} className="mt-5 text-[15px] sm:text-base leading-[1.7] text-[#c8c8c8]">{paragraph}</p>)}
              <a href={getArticleHref(item.articleId)} onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault(); onOpenArticle(item.articleId);
              }} className="game-launcher-press mt-7 inline-flex items-center gap-2 min-h-[48px] px-5 rounded-full bg-[#383838] hover:bg-[#484848] text-sm font-semibold text-[#f5f5f5]">
                {item.ctaLabel}<ArrowRight className="w-4 h-4" />
              </a>
            </div>
            <div className={`relative min-h-[250px] sm:min-h-[330px] rounded-[26px] p-5 sm:p-7 flex flex-col justify-between overflow-hidden ${item.reverse ? "order-2 md:order-1" : "order-2"}`}
              style={{ background: item.reverse ? palette.studioMeshAlt : palette.studioMesh }}>
              <div className="absolute inset-3 rounded-[19px] border border-black/10 pointer-events-none" />
              <div className="relative flex items-center justify-between gap-3 text-[#14251e]">
                <span className="text-[11px] font-bold uppercase tracking-[0.16em]">Média à ajouter</span>
                {item.mediaKind === "video" ? <Video className="w-5 h-5" /> : <ImagePlus className="w-5 h-5" />}
              </div>
              <div className="relative py-8 text-center text-[#14251e]">
                <div className="mx-auto w-16 h-16 rounded-[20px] bg-white/35 backdrop-blur flex items-center justify-center">
                  {item.mediaKind === "video" ? <Video className="w-7 h-7" /> : <ImagePlus className="w-7 h-7" />}
                </div>
                <p className="mt-5 font-semibold text-lg sm:text-xl tracking-tight">{item.mediaLabel}</p>
                <p className="mt-3 text-xs sm:text-sm font-mono break-all opacity-70">{item.mediaPath}</p>
              </div>
              <p className="relative text-[10px] font-semibold uppercase tracking-[0.15em] text-[#14251e]/70">Placeholder {item.mediaKind === "video" ? "vidéo" : "image"} · Kami Launcher</p>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
