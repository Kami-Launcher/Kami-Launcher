export type BlogCategory = "guides" | "library" | "features";

export type ArticleId =
  | "getting-started"
  | "unified-library"
  | "epic-rockstar-recomp"
  | "instant-replay"
  | "smart-auto-clips"
  | "game-boost"
  | "themes-and-language"
  | "save-manager"
  | "sync-and-mobile"
  | "updates-and-troubleshooting";

export interface BlogArticle {
  id: ArticleId;
  category: BlogCategory;
  categoryLabel: string;
  title: string;
  date: string;
  dateIso: string;
  readTime: string;
  summary: string;
  searchKeywords: string;
  mediaType: "screenshot" | "emblem";
  screenshotSrc?: string;
  platform?: "steam" | "riot" | "battlenet" | "xbox" | "rust";
  mediaPlaceholder: { kind: "image" | "video"; title: string; path: string };
  markdown: string;
}

export const BLOG_FILTERS: { id: "all" | BlogCategory; label: string }[] = [
  { id: "all", label: "Tous les guides" },
  { id: "guides", label: "Bien démarrer" },
  { id: "library", label: "Bibliothèque" },
  { id: "features", label: "Fonctionnalités" },
];

export const BLOG_ARTICLES: BlogArticle[] = [
  {
    id: "getting-started", category: "guides", categoryLabel: "Guide de démarrage",
    title: "Bien démarrer avec Kami Launcher",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "6 min",
    summary: "Installation, premier lancement, choix de langue, découverte de la bibliothèque et configuration essentielle.",
    searchKeywords: "installer installation premier démarrage langue français anglais allemand espagnol polonais configuration",
    mediaType: "emblem",
    mediaPlaceholder: { kind: "image", title: "Capture de l’assistant de premier lancement", path: "website/public/screenshots/guides/kami-first-launch.png" },
    markdown: `## Avant de commencer

Télécharge la version correspondant à ton système depuis la [dernière release GitHub](https://github.com/LeNomade75/game-launcher/releases/latest). Les fichiers réellement disponibles sont indiqués dans la release : installateur Windows, paquet macOS ou formats Linux selon la publication.

Kami Launcher est une application de bureau basée sur Tauri 2 et Rust. Le fonctionnement local ne nécessite pas de compte.

## 1. Installer l’application

1. Ouvre la page des versions et télécharge le paquet adapté à ton système.
2. Lance l’installateur ou ouvre le paquet téléchargé.
3. Sur macOS ou Linux, suis les éventuelles étapes de sécurité et dépendances indiquées dans la release.
4. Démarre Kami Launcher depuis le menu des applications.

Si ton système affiche un avertissement de sécurité, vérifie que le fichier provient bien de la page officielle des releases avant de poursuivre.

## 2. Choisir la langue

Au premier démarrage, l’application propose de choisir la langue de l’interface. Les langues disponibles sont le français, l’anglais, l’espagnol, l’allemand et le polonais. Tu peux ensuite modifier les préférences linguistiques dans les paramètres.

## 3. Laisser détecter les jeux

Ouvre la bibliothèque et laisse Kami analyser les installations compatibles. La détection dépend du système, des clients installés et de leurs emplacements. Tu peux aussi ajouter un jeu local en indiquant son exécutable.

## 4. Personnaliser l’interface

Dans les paramètres d’apparence, sélectionne une palette et ajuste les options disponibles : couleurs, effets de verre, vignette et comportement de l’écran de chargement. Les options peuvent varier selon la version.

## 5. Activer uniquement ce dont tu as besoin

Commence par la bibliothèque et le suivi de session. Configure ensuite les fonctions facultatives : captures, optimisation de session, sauvegardes ou synchronisation. Les outils externes et autorisations nécessaires sont signalés dans leurs réglages.

## À retenir

- Une utilisation locale est possible sans compte.
- Les intégrations et capacités dépendent de l’OS et des logiciels installés.
- Télécharge toujours l’application depuis les releases officielles.

**Visuel à ajouter :** capture de l’assistant de premier lancement et courte vidéo d’installation.`,
  },
  {
    id: "unified-library", category: "library", categoryLabel: "Bibliothèque",
    title: "Réunir ses jeux dans une seule bibliothèque",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "5 min",
    summary: "Comprendre la détection multi-launchers, les jeux locaux, les jaquettes, les favoris et les fiches de jeu.",
    searchKeywords: "bibliothèque Steam Epic Riot Rockstar RecompLauncher Prism Ubisoft EA GOG Xbox local jeux jaquettes",
    mediaType: "emblem", platform: "steam",
    mediaPlaceholder: { kind: "image", title: "Vue d’ensemble de la bibliothèque unifiée", path: "website/public/screenshots/guides/kami-library-setup.png" },
    markdown: `## Une bibliothèque, plusieurs sources

Kami Launcher rassemble les jeux détectés depuis plusieurs clients PC. Selon le système et la configuration, les sources comprennent Steam, Epic Games, Riot Games, Battle.net, Ubisoft Connect, EA app, GOG, Xbox / Microsoft Store, Rockstar Games Launcher et RecompLauncher. Prism Launcher est également pris en charge sur macOS. Sous Linux, Heroic peut servir de source pour les bibliothèques Epic et GOG.

La disponibilité exacte varie selon la plateforme et les installations présentes.

## 1. Vérifier les clients installés

Installe et lance au moins une fois le client d’origine si nécessaire. Vérifie que tes jeux sont bien installés et que les bibliothèques personnalisées sont accessibles depuis ta session.

## 2. Actualiser la bibliothèque

Ouvre Kami Launcher et laisse l’analyse repérer les jeux. Les titres détectés restent associés à leur source afin d’utiliser le mode de lancement approprié. Si un jeu n’apparaît pas, vérifie d’abord son installation et son client.

## 3. Ajouter un jeu local

Pour un jeu indépendant ou une installation sans client reconnu :

1. Ouvre l’outil d’ajout de jeu local.
2. Sélectionne le fichier exécutable du jeu.
3. Renseigne le nom et les informations facultatives proposées.
4. Ajoute une jaquette ou une illustration si tu le souhaites.

Ne sélectionne pas le launcher générique si tu peux choisir directement l’exécutable du jeu.

## 4. Organiser et personnaliser

Utilise la recherche, les filtres et les modes d’affichage pour retrouver tes titres. Les illustrations peuvent être enrichies avec les sources de métadonnées configurées, des images locales ou des URL prises en charge. Les jeux favoris offrent un accès rapide depuis l’interface.

## 5. Cas particulier : Epic Games

Les installations Epic peuvent utiliser plusieurs formats de manifestes. Si un titre n’est pas reconnu ou porte un nom interne, vérifie les métadonnées Epic / EGData et utilise l’action d’actualisation proposée sur la fiche du jeu lorsqu’elle est disponible.

## Dépannage rapide

- Jeu absent : vérifie que le client et le jeu sont installés sur le compte système courant.
- Mauvais chemin : vérifie le dossier d’installation ou ajoute le jeu manuellement.
- Nom ou illustration incorrects : actualise les métadonnées ou corrige les informations locales.
- Le jeu ne démarre pas : utilise le client d’origine pour vérifier que le jeu démarre indépendamment.

**Visuel à ajouter :** capture de la bibliothèque avec filtres, favoris et jaquettes personnalisées.`,
  },
  {
    id: "epic-rockstar-recomp", category: "library", categoryLabel: "Intégrations",
    title: "Epic, Rockstar, RecompLauncher et les autres intégrations",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "5 min",
    summary: "Conseils pour diagnostiquer les détections et lancements des intégrations ajoutées ou améliorées récemment.",
    searchKeywords: "Epic EGData manifestes Rockstar GTA Red Dead RecompLauncher Prism macOS launcher détection",
    mediaType: "emblem", platform: "xbox",
    mediaPlaceholder: { kind: "video", title: "Démonstration des nouvelles intégrations", path: "website/public/videos/guides/kami-new-launchers-demo.mp4" },
    markdown: `## Epic Games : manifestes et métadonnées

La détection Epic prend en compte plusieurs variantes de manifestes, y compris les manifestes binaires et JSON. Les métadonnées EGData peuvent compléter l’identifiant, le nom officiel, la description et les illustrations du jeu.

Si un jeu n’apparaît pas :
1. Vérifie qu’il est installé via Epic Games.
2. Ouvre les paramètres de jeux locaux et renseigne la clé EGData si la fonction la demande.
3. Retourne sur la fiche du jeu et lance l’actualisation des métadonnées.
4. Consulte le journal Epic si le lancement échoue encore.

Pour certains titres, un identifiant interne de build peut différer de l’identifiant commercial. Kami utilise les données de manifeste et les métadonnées disponibles pour résoudre ce cas.

## Rockstar Games Launcher

Sous Windows, les jeux Rockstar compatibles, notamment GTA V et Red Dead Redemption 2, peuvent être détectés et lancés via Rockstar Games Launcher. L’illustration et la page boutique peuvent provenir de Steam lorsque ces informations sont disponibles.

Assure-toi que le client Rockstar est installé et connecté, puis lance le jeu une première fois depuis le client si nécessaire.

## RecompLauncher

Les installations RecompLauncher compatibles sont prises en charge sur Windows, macOS et Linux, y compris certaines installations Flatpak et portables. Le lancement utilise l’option de lecture de RecompLauncher afin de préserver son suivi de temps de jeu et ses sauvegardes.

## Prism Launcher sur macOS

Prism Launcher est pris en charge sur macOS. Vérifie que l’application est installée à un emplacement accessible à ton utilisateur et que tes instances sont configurées dans Prism.

## Si un jeu ne se lance pas

- Teste d’abord le lancement depuis le client source.
- Vérifie les mises à jour du client et du jeu.
- Ne déplace pas manuellement les manifestes d’installation.
- Consulte les journaux de Kami et du client concerné avant de signaler un problème.

**Vidéo à ajouter :** parcours réel de détection puis lancement d’un jeu Epic, Rockstar et RecompLauncher.`,
  },
  {
    id: "instant-replay", category: "features", categoryLabel: "Capture Studio",
    title: "Configurer le replay buffer et les captures",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "7 min",
    summary: "Choisir la durée, la qualité, l’encodeur et les sources audio, puis comprendre les limites selon le système.",
    searchKeywords: "replay buffer instant replay capture GPU NVENC AMF Quick Sync FFmpeg H264 HEVC AV1 audio microphone Linux macOS",
    mediaType: "emblem",
    mediaPlaceholder: { kind: "image", title: "Panneau Capture Studio et réglages du replay", path: "website/public/screenshots/guides/kami-replay-settings.png" },
    markdown: `## Comment fonctionne le replay buffer ?

Le replay buffer conserve en mémoire les dernières minutes de jeu afin de sauvegarder un extrait après l’action. L’encodage peut s’appuyer sur les encodeurs matériels disponibles, notamment NVENC, AMF ou Intel Quick Sync, avec des solutions de repli selon la configuration.

## 1. Préparer l’environnement

Installe FFmpeg si ta configuration le demande et vérifie que les pilotes graphiques sont à jour. Ferme les applications de capture concurrentes pendant les premiers essais.

## 2. Choisir une durée et une qualité

Commence avec une durée courte et une résolution/fréquence raisonnables. Augmente progressivement la qualité après avoir vérifié :
- l’espace disque disponible ;
- la charge GPU et CPU ;
- la fluidité du jeu ;
- la synchronisation audio/vidéo.

H.264 offre une compatibilité large. HEVC et AV1 peuvent réduire la taille à qualité comparable, mais leur prise en charge dépend de l’encodeur et du lecteur.

## 3. Configurer le son

Sélectionne les sources audio proposées pour le son du jeu et le microphone. Effectue un test court avant une vraie session. Vérifie le niveau d’entrée et évite de saturer le micro.

## 4. Utiliser les raccourcis

Les raccourcis de capture configurés dans l’application permettent de sauvegarder un replay, de prendre une capture ou de poser un marqueur. Consulte les raccourcis affichés dans ta version plutôt que de supposer qu’ils sont identiques sur tous les systèmes.

## 5. Connaître les limites par OS

- **Windows :** les pipelines de capture évoluent selon les pilotes, les encodeurs et la version publiée. Teste le replay sur ta configuration avant de compter dessus pour un événement important.
- **Linux :** le replay nécessite FFmpeg et une session X11/XWayland ; une session Wayland uniquement n’est pas prise en charge par la configuration actuelle.
- **macOS :** les captures d’écran sont disponibles, mais le replay buffer n’est pas pris en charge dans la configuration actuelle.

## Dépannage

Si le replay ne démarre pas, vérifie FFmpeg, l’espace disque, les autorisations audio, les pilotes et les journaux de capture. Réduis temporairement la résolution ou la fréquence pour isoler un problème de performance.

**Visuel à ajouter :** capture des réglages et vidéo montrant le replay sauvegardé depuis le jeu.`,
  },
  {
    id: "smart-auto-clips", category: "features", categoryLabel: "Auto-Clips",
    title: "Comprendre les Auto-Clips et les détections de highlights",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "6 min",
    summary: "Découvrir les fenêtres d’événements, les clips combinés, les intégrations de jeu et le récapitulatif de fin de partie.",
    searchKeywords: "auto clips highlights Medal kill feed Valorant OCR WinRT LoL CS2 Dota 2 GSI Steam achievement ACE double triple quadra recap",
    mediaType: "emblem",
    mediaPlaceholder: { kind: "video", title: "Exemple d’une séquence Auto-Clip combinée", path: "website/public/videos/guides/kami-auto-clips.mp4" },
    markdown: `## Des événements regroupés dans un seul clip

Les Auto-Clips sont conçus pour enregistrer automatiquement certains moments importants sur les jeux et intégrations compatibles. Le système peut regrouper plusieurs événements proches dans une même séquence : un premier événement ouvre une courte fenêtre, les événements suivants la prolongent et peuvent faire évoluer le nom du clip. Le fichier est sauvegardé lorsque la séquence se termine.

## Sources de détection

Selon le jeu et le système, les déclencheurs peuvent provenir de :
- succès Steam ;
- Game State Integration pour certains jeux compatibles comme CS2 et Dota 2 ;
- Live Client API de League of Legends ;
- détection OCR Windows pour les jeux et événements compatibles.

VALORANT ne fournit pas la même API d’événements. Sur Windows, Kami peut analyser le kill feed avec l’OCR natif pendant une partie. La lecture est limitée à l’état de jeu actif : elle ne doit pas tourner dans les menus, la sélection d’agent ou sur le bureau.

## Conseils pour obtenir de bons clips

1. Active le replay buffer et vérifie qu’il enregistre correctement.
2. Choisis une durée qui inclut quelques secondes avant et après l’événement.
3. Vérifie que le jeu est reconnu et que l’intégration nécessaire est disponible.
4. Fais un essai en partie privée ou dans un environnement sans enjeu.
5. Contrôle le récapitulatif de fin de match et la galerie de clips.

## Récapitulatif de fin de partie

Pour les jeux pris en charge, le launcher peut présenter les clips sauvegardés, les clips automatiques et les événements détectés. Les autres jeux peuvent afficher un récapitulatif à leur fermeture, avec moins de détails.

## Limites

L’OCR dépend de la langue, du contraste, de la résolution et de la présentation du jeu. Les intégrations ne couvrent pas tous les titres et les événements peuvent être manqués. Vérifie toujours le résultat dans la galerie.

**Vidéo à ajouter :** séquence de jeu, détection de plusieurs événements et clip final assemblé.`,
  },
  {
    id: "game-boost", category: "features", categoryLabel: "Performances",
    title: "Utiliser Game Launcher Boost sans mauvaise surprise",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "6 min",
    summary: "Comprendre les profils de session, les optimisations temporaires et les protections qui restaurent le système.",
    searchKeywords: "Game Launcher Boost performance Windows power plan CPU priority working set trim Focus Mode Linux realtime FPS",
    mediaType: "emblem",
    mediaPlaceholder: { kind: "image", title: "Panneau Game Boost et état de session", path: "website/public/screenshots/guides/kami-game-boost.png" },
    markdown: `## Une optimisation limitée à la session de jeu

Game Launcher Boost applique des réglages ciblés pendant une session reconnue, puis restaure les paramètres concernés à la fin. Le comportement dépend de l’OS, du matériel, des permissions et des protections du jeu.

## Windows

Le mode de session peut notamment :
- sélectionner le GPU dédié pour le jeu avant son lancement ;
- ajuster le mode d’alimentation lorsque Windows le permet ;
- modifier la priorité du processus de jeu si elle n’est pas bloquée ;
- réduire la pression de certaines applications d’arrière-plan connues ;
- restaurer les réglages temporaires à la fin de la session.

Le nettoyage de mémoire cible des applications d’arrière-plan connues. Il ne vide pas la mémoire du jeu : cela évite de provoquer inutilement des défauts de page et des saccades.

Certains anti-cheats refusent les changements de priorité. Kami doit alors signaler que l’action n’a pas été appliquée plutôt que prétendre que le jeu est optimisé.

## Linux

Les actions de performance sont adaptées à Linux et restent limitées à la session. Elles n’incluent pas de vidage global des caches disque.

## Bien configurer son profil

1. Commence par le profil équilibré.
2. Lance un jeu et observe les indicateurs affichés.
3. Vérifie que les applications audio, anti-cheat, overlays et chat vocal ne sont pas perturbées.
4. Compare les résultats sur plusieurs sessions, dans les mêmes conditions.
5. Désactive une option si elle provoque un comportement indésirable.

## Ce que Boost ne promet pas

Aucun réglage ne garantit une hausse de FPS. Les gains dépendent des limites CPU/GPU, des pilotes, du jeu et des tâches déjà actives. Une optimisation peut être neutre sur une machine déjà bien configurée.

**Visuel à ajouter :** capture du profil actif, des indicateurs de session et du retour à l’état initial.`,
  },
  {
    id: "themes-and-language", category: "features", categoryLabel: "Personnalisation",
    title: "Personnaliser les thèmes, les effets et la langue",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "5 min",
    summary: "Créer une interface à ton goût et configurer le nouvel écran de chargement ainsi que les cinq langues.",
    searchKeywords: "thème apparence couleurs verre transparence vignette chargement langues français anglais allemand espagnol polonais",
    mediaType: "emblem",
    mediaPlaceholder: { kind: "image", title: "Éditeur de thème et palettes personnalisées", path: "website/public/screenshots/guides/kami-theme-editor.png" },
    markdown: `## Choisir une ambiance

Ouvre les paramètres d’apparence pour sélectionner une palette et personnaliser les éléments disponibles. Selon la version, les réglages couvrent les couleurs d’accent, les surfaces, le verre et la transparence, la vignette du fond et la couleur de l’écran de chargement.

## Ajuster les effets progressivement

Modifie un réglage à la fois et observe son effet sur la bibliothèque et les panneaux. Une vignette plus étendue peut assombrir une plus grande partie du fond. Les effets de verre dépendent également de l’image affichée et de la lisibilité du texte.

## Couleur de chargement

Les thèmes personnalisés peuvent définir une couleur de fond pour l’écran de chargement. Le mode automatique reprend la couleur calculée par le thème. Le démarrage utilise désormais un fond sombre ou la couleur du thème afin d’éviter le flash blanc avant l’interface.

## Langues

L’application propose cinq langues : français, anglais, espagnol, allemand et polonais. Le choix peut être effectué au premier lancement, puis ajusté dans les paramètres. Les traductions couvrent l’interface principale, les réglages, les docks, les notifications et les menus.

## Astuce

Après une personnalisation importante, ferme et relance l’application pour vérifier aussi le rendu du démarrage, pas uniquement celui de la fenêtre déjà ouverte.

**Visuel à ajouter :** captures avant/après des thèmes, de la vignette et de l’écran de chargement.`,
  },
  {
    id: "save-manager", category: "features", categoryLabel: "Sauvegardes",
    title: "Protéger ses sauvegardes avec Save Manager",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "5 min",
    summary: "Installer Ludusavi, repérer les données prises en charge et effectuer une sauvegarde ou une restauration prudente.",
    searchKeywords: "Save Manager Ludusavi Rclone sauvegarde restauration cloud sauvegardes jeux",
    mediaType: "emblem",
    mediaPlaceholder: { kind: "image", title: "Liste des jeux et état des sauvegardes", path: "website/public/screenshots/guides/kami-save-manager.png" },
    markdown: `## À quoi sert Save Manager ?

Save Manager s’appuie sur Ludusavi pour détecter les emplacements de sauvegarde connus, puis créer ou restaurer des copies. Rclone peut être utilisé pour les transferts cloud si un fournisseur est configuré.

## 1. Préparer Ludusavi

Depuis le panneau Save Manager, utilise les actions proposées pour détecter ou télécharger une version compatible de Ludusavi. Mets à jour le manifeste afin de bénéficier des dernières règles de sauvegarde disponibles.

## 2. Effectuer une sauvegarde

1. Sélectionne un jeu ou un groupe de jeux.
2. Vérifie les chemins détectés.
3. Ferme le jeu avant la copie pour éviter de sauvegarder des fichiers en cours d’écriture.
4. Lance la sauvegarde et vérifie le résultat.

## 3. Restaurer avec précaution

Une restauration peut remplacer des fichiers existants. Fais une sauvegarde de l’état actuel avant de restaurer un ancien point, puis vérifie le jeu après l’opération.

## 4. Utiliser un stockage cloud

Configure ton fournisseur dans Rclone, puis utilise les actions d’envoi et de récupération exposées par Save Manager. La disponibilité dépend de la configuration de Rclone et du fournisseur choisi.

## Bonnes pratiques

- Garde plusieurs versions si ton stockage le permet.
- Ne synchronise pas simultanément deux copies modifiées du même fichier.
- Vérifie la date et le contenu de l’archive avant une restauration.
- Une sauvegarde cloud ne remplace pas un test de restauration.

**Visuel à ajouter :** capture du panneau Save Manager et de la confirmation d’une sauvegarde.`,
  },
  {
    id: "sync-and-mobile", category: "guides", categoryLabel: "Synchronisation",
    title: "Configurer la synchronisation et le compagnon mobile",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "6 min",
    summary: "Choisir entre usage local et Supabase, relier ses appareils et consulter son activité sur mobile.",
    searchKeywords: "Supabase synchronisation multi PC appareils mobile PWA activité sessions compte cloud",
    mediaType: "emblem",
    mediaPlaceholder: { kind: "image", title: "Écran des appareils connectés et compagnon mobile", path: "website/public/screenshots/guides/kami-device-sync-mobile.png" },
    markdown: `## La synchronisation est facultative

Kami Launcher peut être utilisé en local sans compte. Pour partager les sessions et certaines statistiques entre plusieurs ordinateurs, configure un projet Supabase accessible.

## 1. Choisir son mode

- **Local uniquement :** aucune donnée n’est envoyée à un service distant par la synchronisation.
- **Service Kami :** utilise-le lorsqu’il est proposé et disponible dans ta version.
- **Supabase personnel :** configure ton propre projet hébergé ou auto-hébergé.

## 2. Préparer Supabase

Crée ou sélectionne ton projet Supabase et suis la documentation du dépôt pour le schéma et la configuration attendus. Renseigne uniquement les informations publiques prévues pour le client.

N’inscris jamais une clé service_role ou une clé secrète dans l’application. Ces secrets donnent des privilèges trop élevés pour être distribués dans un client desktop.

## 3. Relier les appareils

Configure chaque installation avec le même projet et le compte attendu. Vérifie l’état de connexion et laisse les changements hors ligne se synchroniser lorsque le réseau revient.

## 4. Utiliser le compagnon mobile

Kami Launcher Activity Mobile est une PWA distincte. Elle affiche les statistiques synchronisées, les sessions récentes, les récapitulatifs et l’état des appareils. Elle ne lance pas les jeux et n’accède pas aux fichiers locaux du PC.

- [Ouvrir le compagnon mobile](https://lenomade75.github.io/game-launcher-mobile/)
- [Consulter son dépôt](https://github.com/LeNomade75/game-launcher-mobile)

## Dépannage

Vérifie l’URL du projet, les clés publiques, les règles d’accès, la connexion réseau et le compte utilisé sur chaque appareil. Si un appareil reste hors ligne, les données locales ne sont pas nécessairement perdues : consulte son état avant de réinitialiser la configuration.

**Visuel à ajouter :** capture des paramètres Supabase, de la liste des appareils et de la PWA mobile.`,
  },
  {
    id: "updates-and-troubleshooting", category: "guides", categoryLabel: "Maintenance",
    title: "Mises à jour automatiques, journaux et dépannage",
    date: "16 déc. 2026", dateIso: "2026-12-16", readTime: "6 min",
    summary: "Comprendre les mises à jour signées en arrière-plan, les contrôles manuels et les premiers réflexes de diagnostic.",
    searchKeywords: "mise à jour automatique silencieuse signée updater latest.json journal logs crash dépannage release",
    mediaType: "emblem",
    mediaPlaceholder: { kind: "video", title: "Démonstration d’une mise à jour en arrière-plan", path: "website/public/videos/guides/kami-silent-update.mp4" },
    markdown: `## Mises à jour silencieuses et signées

Kami Launcher intègre un mécanisme de mise à jour qui peut télécharger une version en arrière-plan, vérifier sa signature puis l’installer sans fenêtre d’installateur. L’installation est différée lorsqu’un jeu est en cours d’exécution.

La fonction dépend des métadonnées de release et de la configuration de signature du projet. Si une mise à jour n’est pas proposée, vérifie la page des releases et la disponibilité de latest.json.

## Contrôler les mises à jour

Ouvre Paramètres → Mises à jour pour activer ou désactiver la vérification automatique et lancer une vérification manuelle. Redémarre l’application si la version téléchargée attend une installation.

Télécharge toujours les versions depuis la page officielle : https://github.com/LeNomade75/game-launcher/releases

## En cas de problème

1. Note la version de Kami Launcher et ton système.
2. Reproduis le problème et note les étapes exactes.
3. Vérifie les journaux de l’application et de l’intégration concernée.
4. Pour la capture, consulte également les journaux FFmpeg et OCR s’ils existent.
5. Ne publie jamais de jeton, mot de passe, clé API ou URL de webhook.

## Signaler un bug utilement

Une issue de qualité contient :
- la version de l’application ;
- le système et sa version ;
- le jeu ou le launcher concerné ;
- les étapes pour reproduire ;
- le comportement attendu et celui observé ;
- un extrait de journal expurgé des informations privées.

Tu peux ouvrir une issue sur le [dépôt GitHub](https://github.com/LeNomade75/game-launcher/issues).

**Vidéo à ajouter :** contrôle manuel, téléchargement en arrière-plan et installation après fermeture du jeu.`,
  },
];

export function getArticleById(id: ArticleId): BlogArticle {
  return BLOG_ARTICLES.find((article) => article.id === id) ?? BLOG_ARTICLES[0];
}
