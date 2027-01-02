# Captures d'écran à réaliser pour le README

Ce document répertorie les visuels à préparer pour illustrer les fonctionnalités de Kami Launcher. Les images peuvent être ajoutées progressivement : les emplacements correspondants sont déjà prévus dans le README.md.

## Consignes générales

- **Format conseillé :** PNG pour les captures d'interface. Utiliser une résolution suffisante pour que les textes restent lisibles.
- **Cadrage :** privilégier une capture de l'application entière ou du panneau utile, sans fenêtre parasite ni informations personnelles.
- **Données :** utiliser des jeux, comptes, noms de profils et chemins fictifs ou non sensibles. Masquer les identifiants, adresses e-mail, jetons, clés API, URLs de webhook et données privées.
- **Cohérence :** garder si possible le même thème visuel et la même résolution pour les captures d'une même série.
- **Emplacement :** enregistrer les fichiers dans website/public/screenshots/ en respectant exactement les noms ci-dessous.
- **Intégration :** une fois une image prête, décommenter la ligne Markdown associée dans le README. Les commentaires HTML servent uniquement de repères et ne s'affichent pas sur GitHub.

## Liste des visuels

### 1. Vue générale et bibliothèque

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-library-overview.png | Vue d'ensemble de Kami Launcher au démarrage : fenêtre entière, barre latérale, navigation et bibliothèque visible avec plusieurs jaquettes. C'est l'image principale sous le titre du README. | Essentielle |
| kami-library-custom-artwork.png | Bibliothèque en grille montrant des jaquettes, logos et icônes personnalisés sur plusieurs jeux. Choisir une collection visuellement variée. | Haute |

### 2. Apparence Studio

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-appearance-studio.png | Panneau Apparence Studio ouvert, montrant les thèmes, couleurs d'accent et principaux réglages de personnalisation. | Haute |
| kami-appearance-effects.png | Exemple visuel des effets de verre/transparence et des animations ou réglages de mouvement. Montrer clairement le résultat sur l'interface, pas seulement les contrôles. | Moyenne |

### 3. Statistiques et historique

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-activity-analytics.png | Page de statistiques avec calendrier/heatmap, graphiques d'activité, temps de jeu et récapitulatif. Utiliser des données de démonstration suffisamment remplies pour rendre les graphiques intéressants. | Haute |

### 4. Capture Studio

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-capture-studio.png | Vue principale de Capture Studio avec configuration du replay buffer, qualité/résolution, encodeur et pistes audio si possible. | Haute |
| kami-clip-editor.png | Éditeur de clip avec timeline, forme d'onde audio, marqueurs et aperçu vidéo. Utiliser un clip de démonstration non privé. | Haute |

### 5. Medal.tv

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-medal-library.png | Bibliothèque Medal intégrée à Kami, avec plusieurs clips, miniatures, titres, jeux et métadonnées visibles. Ne pas exposer de compte ou de clips privés appartenant à une autre personne. | Haute |

### 6. Discord Rich Presence

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-discord-rich-presence-settings.png | Paramètres Rich Presence dans Kami : activation, choix des images, thèmes clair/sombre et options de personnalisation. | Haute |
| kami-discord-rich-presence-live.png | Aperçu réel du profil ou de l'activité Kami Launcher affiché dans Discord. Utiliser un compte de démonstration et masquer les informations personnelles. | Moyenne |

### 7. Icônes système et raccourcis

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-system-icon-customization.png | Écran de personnalisation des icônes : icône de l'application, icône de la zone de notification/barre de menus, styles du logo, couleurs, arrière-plan et aperçu. | Moyenne |
| kami-windows-shortcut-icon.png | Bureau Windows montrant un raccourci Kami Launcher avec une icône personnalisée. Éviter d'afficher des fichiers ou noms personnels sur le bureau. | Basse |

### 8. FPS Benchmark et monitoring matériel

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-fps-benchmark-results.png | Résultats d'un benchmark terminé : FPS moyen, minimum/maximum, 1 % Low, 0,1 % Low et durée. Choisir une session avec des données réalistes et lisibles. | Essentielle |
| kami-fps-benchmark-telemetry.png | Graphiques temporels FPS/frametime et télémétrie CPU/GPU pendant une session. Faire apparaître les légendes et unités. | Essentielle |
| kami-fps-benchmark-history.png | Historique contenant plusieurs benchmarks enregistrés, avec dates, jeux et métriques principales. Idéalement montrer comment sélectionner une session. | Haute |
| kami-fps-benchmark-csv.png | Aperçu d'un export CSV de benchmark ouvert dans un tableur, avec quelques colonnes représentatives (temps, FPS/frametime et télémétrie matérielle). Ne pas afficher un chemin utilisateur. | Moyenne |

### 9. Overlay FPS

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-fps-overlay-in-game.png | Capture d'un jeu en cours avec l'overlay Kami visible par-dessus. Montrer plusieurs métriques lisibles sans masquer l'action importante du jeu. | Essentielle |
| kami-fps-overlay-editor.png | Éditeur de l'overlay dans Kami : disposition des modules, lignes/colonnes, déplacement ou redimensionnement et contrôles d'apparence. | Haute |

### 10. Save Manager et synchronisation

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-save-manager.png | Save Manager avec une liste de jeux et l'état de leurs sauvegardes, ainsi que les actions de sauvegarde/restauration. Utiliser des noms de démonstration. | Moyenne |
| kami-device-sync.png | Paramètres de synchronisation montrant le compte ou l'état de connexion et plusieurs appareils associés. Masquer les e-mails, identifiants, URLs et clés. | Moyenne |

### 11. Compatibilité, mobile et démo web

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-cross-platform.png | Présentation de Kami sur Windows, Linux et macOS. Idéalement trois captures alignées ou un montage cohérent, en veillant à ne pas suggérer qu'une fonction non prise en charge est disponible sur toutes les plateformes. | Basse |
| kami-mobile-companion.png | Capture du compagnon mobile montrant les statistiques, sessions récentes et résumé d'activité sur un écran de smartphone. | Moyenne |
| kami-web-demo.png | Démo interactive de Kami ouverte dans un navigateur, avec bibliothèque de démonstration visible et chrome du navigateur discret. | Basse |

### 12. Exportateur Playnite

| Fichier | Description de la capture | Priorité |
|---|---|---|
| kami-playnite-exporter-menu.png | Menu Extensions de Playnite ouvert, avec la commande de l'exportateur Kami clairement visible. | Basse |
| kami-playnite-imported-games.png | Bibliothèque Kami après import, montrant quelques jeux personnalisés transférés depuis Playnite. | Basse |

## Ordre conseillé

Pour rendre le README convaincant rapidement, commencer par ces six visuels :

1. kami-library-overview.png
2. kami-fps-benchmark-results.png
3. kami-fps-benchmark-telemetry.png
4. kami-fps-overlay-in-game.png
5. kami-medal-library.png
6. kami-discord-rich-presence-settings.png

Les autres captures peuvent être ajoutées ensuite. Il n'est pas nécessaire de produire tous les visuels avant de publier une mise à jour du README.
