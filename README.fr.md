<div align="center">
  <p><strong>Language:</strong> Français · <a href="README.md">English</a></p>
  <img src="website/public/game-launcher-logo.png" alt="Logo de Kami Launcher" width="112" />
  <h1>Kami Launcher</h1>
  <p><strong>Tous vos jeux. Votre activité. Votre expérience.</strong></p>
  <p>Un launcher PC moderne et personnalisable pour réunir votre bibliothèque, suivre votre temps de jeu, gérer vos sauvegardes et capturer vos meilleurs moments.</p>
  <p>
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/releases/latest"><img src="https://img.shields.io/github/v/release/LeNomade75/Kami-Launcher?display_name=tag" alt="Dernière version" /></a>
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/stargazers"><img src="https://img.shields.io/github/stars/LeNomade75/Kami-Launcher" alt="Stars GitHub" /></a>
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/raw/refs/heads/master/LICENSE"><img src="https://img.shields.io/github/license/LeNomade75/Kami-Launcher" alt="Licence" /></a>
  </p>
  <p>
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/releases/latest"><strong>⬇ Télécharger</strong></a> ·
    <a href="https://kami-launcher.vercel.app/"><strong>Site officiel</strong></a> ·
    <a href="https://discord.gg/tMqwcEmC9W"><strong>Discord</strong></a> ·
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/issues"><strong>Signaler un problème</strong></a>
  </p>
</div>
 
---

## 🎮 Votre bibliothèque, enfin réunie

Steam, Epic Games, GOG, Riot, EA app, Battle.net, Ubisoft Connect, Xbox et vos jeux installés manuellement : retrouvez vos titres au même endroit, sans devoir jongler entre plusieurs bibliothèques.

Kami Launcher est une application de bureau native construite avec **Tauri 2, Rust, React et TypeScript**. Elle fonctionne en local sans compte obligatoire. La synchronisation entre plusieurs ordinateurs est disponible en option via Supabase.

<!-- SCREENSHOT PLACEHOLDER: capture d'écran générale du launcher / bibliothèque -->
<!-- Déposer l'image dans website/public/screenshots/ puis décommenter la ligne suivante : -->
<!-- ![Interface principale de Kami Launcher](website/public/screenshots/kami-library-overview.png) -->

> 📸 **Préparer les visuels :** la liste complète des captures à réaliser, avec les cadrages et éléments à montrer, se trouve dans [docs/README_SCREENSHOTS.md](docs/README_SCREENSHOTS.md).

## ✨ Ce qui rend Kami Launcher différent

### 🕹️ Une bibliothèque intelligente
- Détection des jeux installés depuis les launchers compatibles.
- Ajout de jeux locaux avec exécutable, arguments de lancement et dossier de travail.
- Recherche, favoris, tri et affichage en grille ou en liste.
- Lancement et arrêt des jeux depuis une interface unique.
- Personnalisation des jaquettes, icônes, logos et illustrations.
- Détails Steam, captures et résumés de succès lorsque les données sont disponibles.

### Intégrations optionnelles

Le gestionnaire d'intégrations classe les outils détectés par catégorie et permet d'activer ou désactiver chaque source indépendamment. Il affiche la compatibilité avec Windows, macOS et Linux, l'état de détection, le chemin trouvé et le nombre de jeux ou profils reconnus.

- **Minecraft :** Prism Launcher (intégration native Kami), CurseForge, Modrinth App, OneClient, NoRisk Client, Lunar Client, Dawn, Feather, Badlion, ATLauncher et GDLauncher.
- **Modding :** profils Thunderstore et r2modman pour les jeux Steam compatibles.
- **Émulateurs :** bibliothèques RetroArch, Dolphin et PCSX2.

Lorsque l'intégration le permet, Kami lance directement le profil ou le jeu. Certaines applications ouvrent leur launcher parent, ce qui est indiqué dans le gestionnaire. Les intégrations optionnelles sont désactivées par défaut ; Prism reste activé par défaut.

<!-- SCREENSHOT PLACEHOLDER: bibliothèque avec jaquettes personnalisées -->
<!-- ![Bibliothèque de jeux](website/public/screenshots/kami-library-custom-artwork.png) -->

### 🎨 Apparence Studio — façonnez votre interface
Donnez à votre launcher une identité qui vous ressemble. Les réglages d'apparence permettent notamment d'ajuster :
- Les couleurs d'accent et l'ambiance visuelle.
- L'intensité des effets de verre et de transparence.
- Les animations et le mouvement de l'interface.
- La disposition de la bibliothèque et certains éléments de présentation.

Les options proposées peuvent évoluer selon les versions.

<!-- SCREENSHOT PLACEHOLDER: Apparence Studio, panneau des thèmes et couleurs -->
<!-- ![Apparence Studio](website/public/screenshots/kami-appearance-studio.png) -->
<!-- SCREENSHOT PLACEHOLDER: aperçu des effets de verre, transparence et animations -->
<!-- ![Personnalisation visuelle](website/public/screenshots/kami-appearance-effects.png) -->

### 📊 Statistiques et historique de jeu
Ne perdez plus le fil de vos sessions :
- Suivi local du temps de jeu et des sessions.
- Vues par jour, semaine, 30 derniers jours, année et historique complet.
- Calendrier d'activité, heatmaps et graphiques par jeu.
- Sessions récentes, récapitulatifs mensuels et statistiques de bibliothèque.
- Export des sessions et totaux quotidiens au format CSV.

Les statistiques historiques détaillées reposent sur les sessions enregistrées par Kami Launcher. Les totaux importés depuis Playnite ou Steam ne recréent pas les anciennes sessions.

<!-- SCREENSHOT PLACEHOLDER: statistiques, heatmap et récapitulatif mensuel -->
<!-- ![Statistiques de jeu](website/public/screenshots/kami-activity-analytics.png) -->

### 🎬 Capture Studio : gardez vos meilleurs moments
Le studio de capture rassemble les outils pour enregistrer et retrouver vos moments de jeu :
- Replay buffer avec durée, qualité, résolution et fréquence d'images configurables.
- Choix des encodeurs matériels ou logiciels lorsque disponibles.
- Réglages du son du jeu et du microphone.
- Raccourcis globaux pour sauvegarder un replay, prendre une capture ou poser un marqueur.
- Découpage des clips, aperçu de forme d'onde et extraction d'images.
- Notifications, retours sonores et partage via webhook Discord en option.
- Détection automatique de certains événements et highlights sur les intégrations compatibles.

**À savoir :** les possibilités de capture varient selon le système. Sur Linux, le replay nécessite une session X11/XWayland et FFmpeg ; il n'est pas disponible dans une session Wayland uniquement. Sur macOS, les captures d'écran sont disponibles mais pas le replay buffer dans la configuration actuelle. La capture Windows est encore en cours de stabilisation dans la version publiée.

<!-- SCREENSHOT PLACEHOLDER: Capture Studio / replay buffer -->
<!-- ![Capture Studio](website/public/screenshots/kami-capture-studio.png) -->
<!-- SCREENSHOT PLACEHOLDER: éditeur de clips et timeline -->
<!-- ![Édition des clips](website/public/screenshots/kami-clip-editor.png) -->

### 🎞️ Medal.tv — retrouvez vos clips

Connectez votre compte Medal.tv pour parcourir votre bibliothèque de clips directement depuis Kami Launcher :
- Connexion à Medal.tv depuis l'application.
- Synchronisation des clips associés au compte connecté, y compris les clips privés accessibles avec cette session.
- Affichage des titres, jeux associés, miniatures, dates, durées et vues.
- Chargement paginé pour les grandes bibliothèques et cache local pour accélérer la navigation.
- Possibilité d'épingler vos clips favoris.

<!-- SCREENSHOT PLACEHOLDER: bibliothèque Medal.tv intégrée à Kami, avec plusieurs clips, miniatures et informations visibles -->
<!-- ![Intégration Medal.tv](website/public/screenshots/kami-medal-library.png) -->

### 🎮 Discord Rich Presence

Affichez votre activité Kami Launcher sur Discord et personnalisez son apparence :
- Activation ou désactivation de Rich Presence.
- Choix des visuels et des variantes claires ou sombres.
- Personnalisation des images principales et secondaires.
- Prévisualisation du rendu depuis Kami Launcher.
- Profils Rich Presence configurables individuellement pour les jeux compatibles.

<!-- SCREENSHOT PLACEHOLDER: aperçu des paramètres Discord Rich Presence, avec choix des images et thème -->
<!-- ![Paramètres Discord Rich Presence](website/public/screenshots/kami-discord-rich-presence-settings.png) -->
<!-- SCREENSHOT PLACEHOLDER: aperçu du profil Kami Launcher visible dans le profil Discord d'un utilisateur -->
<!-- ![Discord Rich Presence en action](website/public/screenshots/kami-discord-rich-presence-live.png) -->

### 🐱 Icônes système et raccourcis personnalisés

Personnalisez aussi l'identité de Kami en dehors de sa fenêtre :
- Icône de l'application indépendante pour la barre des tâches Windows et le Dock macOS.
- Icône de la zone de notification Windows et de la barre de menus macOS configurable séparément.
- Plusieurs styles de logo Kami, couleurs du corps et des yeux.
- Arrière-plan transparent ou coloré, avec choix de couleur et aperçu avant application.
- Restauration des icônes par défaut.
- Sous Windows, personnalisation de l'icône du raccourci Bureau, génération d'icônes multi-résolutions et actualisation des raccourcis existants.

<!-- SCREENSHOT PLACEHOLDER: écran de personnalisation de l'icône de l'application et de l'icône de la zone de notification -->
<!-- ![Personnalisation des icônes système](website/public/screenshots/kami-system-icon-customization.png) -->
<!-- SCREENSHOT PLACEHOLDER: raccourci Kami Launcher sur le bureau Windows avec icône personnalisée -->
<!-- ![Icône de raccourci Windows](website/public/screenshots/kami-windows-shortcut-icon.png) -->

### ⚡ Outils de performance
Adaptez le comportement du système lorsque vous jouez :
- Profils Balanced, Competitive et Extreme.
- Priorité des processus et réglages CPU selon le système.
- Contrôles d'affinité CPU et de priorité I/O sur Linux.
- Options Windows dédiées aux plans d'alimentation, aux cœurs hybrides et à certains réglages gaming.
- Profils par jeu lorsque la plateforme le permet.

Ces réglages modifient certains paramètres du système. Les résultats dépendent du matériel, des pilotes et du jeu : aucun gain de FPS n'est garanti.

<!-- SCREENSHOT PLACEHOLDER: panneau des profils de performance -->
<!-- ![Outils de performance](website/public/screenshots/kami-performance-tools.png) -->

### 📈 FPS Benchmark et monitoring matériel

Analysez les performances d'un jeu pendant une session de benchmark. Le système s'appuie sur PresentMon pour collecter les métriques de rendu et de fluidité, puis conserve les résultats pour consultation :
- FPS moyens, minimums et maximums.
- **1 % Low** et **0,1 % Low**, ainsi que les temps de frame et leur évolution.
- Métriques de rendu et de latence exposées par PresentMon, selon le matériel et les données disponibles.
- Télémétrie matérielle pendant la session : utilisation, fréquence et température CPU ; utilisation, température, puissance, fréquences, mémoire vidéo et ventilateur GPU lorsque ces mesures sont prises en charge.
- Historique des benchmarks, graphiques d'évolution et statistiques min./moy./max.
- Export des résultats et des données de télémétrie au format CSV.

La disponibilité des métriques matérielles dépend du système, du GPU, des pilotes et des capteurs exposés. Certaines métriques peuvent donc être absentes sur une configuration donnée.

<!-- SCREENSHOT PLACEHOLDER: écran du FPS Benchmark montrant les FPS moyens, 1% low, 0,1% low et les statistiques principales d'une session -->
<!-- ![FPS Benchmark — résultats](website/public/screenshots/kami-fps-benchmark-results.png) -->
<!-- SCREENSHOT PLACEHOLDER: graphiques temporels FPS/frametime et télémétrie CPU/GPU pendant un benchmark -->
<!-- ![FPS Benchmark — graphiques et télémétrie](website/public/screenshots/kami-fps-benchmark-telemetry.png) -->
<!-- SCREENSHOT PLACEHOLDER: historique de benchmarks avec plusieurs sessions sélectionnables et comparaison des résultats -->
<!-- ![Historique des benchmarks](website/public/screenshots/kami-fps-benchmark-history.png) -->
<!-- SCREENSHOT PLACEHOLDER: exemple de rapport CSV exporté ou aperçu de ses colonnes dans un tableur -->
<!-- ![Rapport CSV de benchmark](website/public/screenshots/kami-fps-benchmark-csv.png) -->

### 🖥️ Overlay FPS personnalisable

Affichez les informations de performance par-dessus votre jeu grâce à un overlay indépendant :
- Affichage en jeu des FPS et des métriques sélectionnées.
- Modules réorganisables en lignes et colonnes.
- Ajout, suppression, déplacement et redimensionnement des modules.
- Personnalisation de la taille, de la position, de la transparence et du style.
- Réglages globaux et préférences spécifiques par jeu.

Les informations visibles dépendent des données disponibles pendant la session.

<!-- SCREENSHOT PLACEHOLDER: overlay FPS visible par-dessus un jeu, avec plusieurs statistiques lisibles -->
<!-- ![Overlay FPS en jeu](website/public/screenshots/kami-fps-overlay-in-game.png) -->
<!-- SCREENSHOT PLACEHOLDER: éditeur de l'overlay montrant la disposition en grille, les modules déplaçables et les contrôles de personnalisation -->
<!-- ![Éditeur de l'overlay FPS](website/public/screenshots/kami-fps-overlay-editor.png) -->

### 💾 Save Manager
Protégez votre progression grâce à l'intégration de [Ludusavi](https://github.com/mtkennerly/ludusavi) :
- Détection ou téléchargement d'une version compatible.
- Sauvegarde et restauration des données de jeux, individuellement ou en lot.
- Initialisation et mise à jour du manifeste.
- Actions d'envoi et de récupération cloud via les fournisseurs configurés dans Ludusavi et Rclone.

<!-- SCREENSHOT PLACEHOLDER: Save Manager, liste des sauvegardes -->
<!-- ![Save Manager](website/public/screenshots/kami-save-manager.png) -->

### ☁️ Synchronisation multi-PC (facultative)
Choisissez votre mode d'utilisation :
- **Local uniquement :** aucune création de compte ni aucun service distant nécessaire.
- **Service officiel :** lorsque le service Kami Launcher est proposé et accessible.
- **Votre propre Supabase :** utilisez votre projet hébergé ou auto-hébergé.

Une fois configurée, la synchronisation peut partager les sessions suivies et des statistiques par appareil. Les changements effectués hors ligne restent stockés localement en attendant la synchronisation.

> La synchronisation nécessite un projet Supabase configuré et accessible. Ne saisissez jamais de clé Supabase `service_role` ou secrète dans l'application. Consultez [la documentation Supabase](supabase/README.md).

<!-- SCREENSHOT PLACEHOLDER: paramètres de compte et appareils synchronisés -->
<!-- ![Synchronisation multi-appareils](website/public/screenshots/kami-device-sync.png) -->

## 🌐 Démo interactive dans le navigateur

Une démonstration web permet d'explorer une partie de l'interface de Kami Launcher sans installer l'application : bibliothèque préremplie, aperçu de Capture Studio, aperçu Medal et réglages simulés. Cette démo fonctionne dans un environnement simulé ; les fonctions nécessitant un accès direct au système (lancement de jeux, capture réelle, matériel, intégrations natives) restent réservées à l'application de bureau.

- **[Ouvrir le site et la démo](https://kami-launcher.vercel.app/)**

<!-- SCREENSHOT PLACEHOLDER: capture de la démo web dans un navigateur, avec bibliothèque de démonstration -->
<!-- ![Démo web de Kami Launcher](website/public/screenshots/kami-web-demo.png) -->

## 🖥️ Compatibilité

Kami Launcher est conçu pour **Windows, Linux et macOS**. Les sources détectées et les outils disponibles dépendent du système et des applications installées.

| Plateforme | Sources de jeux détectées |
| --- | --- |
| **Windows** | Steam, Epic Games, Riot Games, Battle.net, Ubisoft Connect, EA app, GOG Galaxy, Xbox / Microsoft Store et jeux locaux |
| **Linux** | Steam, Epic Games et GOG via Heroic Games Launcher, et jeux locaux |
| **macOS** | Steam, Epic Games et jeux locaux |

Sous Linux, Heroic permet notamment de gérer les bibliothèques Epic et GOG. La compatibilité des fonctions avancées (capture, performances, OCR) dépend également des outils et composants présents sur la machine.

<!-- SCREENSHOT PLACEHOLDER: Kami Launcher sur Windows, Linux et macOS -->
<!-- ![Kami Launcher sur plusieurs plateformes](website/public/screenshots/kami-cross-platform.png) -->

## 📱 Companion mobile

**[Kami Launcher Activity Mobile](https://github.com/LeNomade75/game-launcher-mobile)** est une application web mobile installable comme PWA. Elle affiche les statistiques synchronisées : temps de jeu, activité, sessions récentes, récapitulatifs et état des appareils.

Elle ne lance pas les jeux et n'accède pas aux fichiers locaux du PC. Elle nécessite une connexion réseau et un compte Kami Launcher configuré avec Supabase.

- **Ouvrir :** [Kami Launcher Activity Mobile](https://lenomade75.github.io/game-launcher-mobile/)
- **Code source :** [game-launcher-mobile](https://github.com/LeNomade75/game-launcher-mobile)

<!-- SCREENSHOT PLACEHOLDER: compagnon mobile -->
<!-- ![Compagnon mobile](website/public/screenshots/kami-mobile-companion.png) -->

## ⬇️ Télécharger et installer

Rendez-vous sur la page des versions pour récupérer le paquet adapté à votre système :

<div align="center">
  <a href="https://github.com/Kami-Launcher/Kami-Launcher/releases/latest"><strong>➡️ TÉLÉCHARGER LA DERNIÈRE VERSION</strong></a>
</div>

Les versions publiées peuvent proposer les formats suivants selon la release :
- **Windows :** installateur `.exe` et/ou paquet `.msi`.
- **Linux :** `.AppImage`, `.deb` et/ou `.rpm`.
- **macOS :** image disque `.dmg` et archive de l'application.

Ouvrez la release et choisissez le fichier correspondant à votre système. Les formats réellement disponibles sont indiqués dans les fichiers joints à chaque version.

## 🧰 Lancer le projet depuis les sources

### Prérequis
- Node.js 20 ou plus récent et npm.
- Rust stable via [rustup](https://rustup.rs/).
- Les dépendances natives requises par [Tauri 2](https://v2.tauri.app/start/prerequisites/).

### Démarrer en développement

Depuis la racine du dépôt :

```bash
npm ci
npm run tauri dev
```

### Construire l'application

```bash
npm run tauri build
```

Les exécutables et bundles sont générés dans `src-tauri/target/release/`. Sous Linux (Debian/Ubuntu), consultez les [prérequis Tauri](https://v2.tauri.app/start/prerequisites/) pour installer les bibliothèques système nécessaires avant la compilation.

## 🔌 Outils complémentaires

Certaines fonctions s'appuient sur des logiciels externes facultatifs :

| Outil | Utilisation |
| --- | --- |
| [FFmpeg](https://ffmpeg.org/) | Replay buffer, clips et certaines captures |
| [Tesseract](https://tesseract-ocr.github.io/) | OCR sur les configurations Linux compatibles |
| `grim`, `spectacle`, `gnome-screenshot` | Captures d'écran sous Linux |
| `pactl` | Détection et capture audio sous Linux |
| `powerprofilesctl` | Profils d'alimentation Linux |
| [Heroic Games Launcher](https://heroicgameslauncher.com/) | Détection Epic et GOG sous Linux |
| [Ludusavi](https://github.com/mtkennerly/ludusavi) et [Rclone](https://rclone.org/) | Sauvegarde des sauvegardes de jeux et stockage cloud |

L'absence d'un outil facultatif peut désactiver la fonction associée sans empêcher l'utilisation de la bibliothèque locale.

## 🔐 Confidentialité et sécurité

- Kami Launcher peut être utilisé sans compte et sans synchronisation distante.
- Les données de jeu suivies localement restent disponibles sur l'ordinateur.
- Les identifiants IGDB et les jetons de compte sont stockés dans le coffre d'identifiants du système d'exploitation.
- Certains paramètres et secrets d'intégration restent dans le fichier de configuration local et ne sont pas chiffrés : protégez votre session utilisateur.
- Les exports CSV contiennent des données d'activité. Vérifiez leur contenu avant de les partager.

Consultez [SECURITY_NOTES.md](SECURITY_NOTES.md) avant de transmettre des diagnostics. Ne publiez jamais de mot de passe, jeton, clé API ou URL de webhook dans une issue.

### Exportateur Playnite

Un module complémentaire pour [Playnite](https://playnite.link/) permet d'exporter vers Kami Launcher les entrées de jeux personnalisées de Playnite. Il est utile pour transférer des jeux ajoutés manuellement. **Il n'exporte pas les jeux importés par les plugins de bibliothèques de Playnite** (Steam, Epic, GOG, Xbox, etc.).

L'exportateur est fourni séparément dans le dépôt, dans le dossier tools/playnite-exporter/. Consultez son [guide de construction](tools/playnite-exporter/README.md).

<!-- SCREENSHOT PLACEHOLDER: menu Extensions de Playnite montrant la commande d'exportateur Kami -->
<!-- ![Exportateur Kami Launcher dans Playnite](website/public/screenshots/kami-playnite-exporter-menu.png) -->
<!-- SCREENSHOT PLACEHOLDER: résultat de l'import dans Kami avec des jeux personnalisés transférés depuis Playnite -->
<!-- ![Jeux importés depuis Playnite](website/public/screenshots/kami-playnite-imported-games.png) -->

## 🤝 Contribuer

Les retours, idées et contributions sont les bienvenus !

1. Consultez les [issues existantes](https://github.com/Kami-Launcher/Kami-Launcher/issues).
2. Pour un bug, indiquez votre système, la version de Kami Launcher et les étapes pour reproduire le problème.
3. Précisez les outils externes installés lorsque cela concerne la capture ou les performances.
4. Décrivez les tests effectués avec votre pull request.

Pour un problème de sécurité, évitez de publier des détails exploitables dans une issue publique.

## 📄 Licences

Le code original de Kami Launcher est distribué sous licence [MIT](LICENSE).

Les intégrations adaptées de Kuro Launcher, notamment `src-tauri/src/plugins_extra.rs` et les implémentations OneClient / NoRisk de `src-tauri/src/plugins.rs`, restent soumises à la **PolyForm Noncommercial License 1.0.0**. La notice de copyright requise et le texte de cette licence sont conservés dans [LICENSE.md](LICENSE.md). Ces portions ne sont pas relicenciées sous MIT.

La réutilisation et la distribution de ces portions doivent respecter les conditions PolyForm Noncommercial, notamment la limitation aux usages non commerciaux et la conservation des notices.

## 🔗 Liens utiles

- [Site officiel](https://kami-launcher.vercel.app/)
- [Téléchargements](https://github.com/Kami-Launcher/Kami-Launcher/releases)
- [Discord](https://discord.gg/tMqwcEmC9W)
- [Issues et suggestions](https://github.com/Kami-Launcher/Kami-Launcher/issues)
- [Compagnon mobile](https://github.com/LeNomade75/game-launcher-mobile)
