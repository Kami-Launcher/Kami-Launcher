# Overlay FPS et benchmark FPS : suspension temporaire sur macOS

**Statut :** désactivés temporairement sur macOS uniquement.  
**Portée :** macOS (target_os = macos). Windows et Linux conservent leurs chemins existants.

Ce document décrit les garde-fous ajoutés pour masquer l'interface et empêcher toute activation de l'overlay FPS et du benchmark FPS sur macOS, tout en conservant leur implémentation pour une éventuelle reprise du développement.

## Éléments masqués sur macOS

### Paramètres globaux

Dans **Paramètres → Performance** :
- le bloc **Paramètres par défaut de l’overlay FPS** (FpsOverlayOptions) ;
- le panneau **FPS Benchmark** (FpsBenchmarkPanel), y compris ses commandes de configuration et d'enregistrement.

### Fiche d'un jeu

Dans le panneau de paramètres/personnalisation de chaque jeu :
- le bloc **Overlay FPS pour ce jeu** ;
- le panneau **FPS Benchmark** propre au jeu.

### Fenêtre overlay en jeu

- La route WebView dédiée ?fps-overlay=1 ne monte plus FpsStatsOverlay sur macOS. Elle retombe sur l'application principale.
- La fenêtre d'overlay FPS ne peut plus être affichée par les commandes natives macOS.

Le ScreenOverlay générique utilisé pour les flux de capture n'est pas concerné par cette désactivation.

## Garde-fous fonctionnels macOS

| Fichier | Garde-fou |
| --- | --- |
| src/components/SettingsView.tsx | Masque les options globales et le panneau benchmark si la plateforme est macOS. |
| src/components/GameDossier.tsx | Masque les options et le benchmark par jeu sur macOS. |
| src/main.tsx | Empêche de monter le composant de la fenêtre FPS overlay sur la route ?fps-overlay=1 sous macOS. |
| src-tauri/src/fps_overlay.rs | Les commandes de visibilité, de bascule, d'interaction et de géométrie sont inactives sur macOS. La visibilité renvoie toujours false. |
| src-tauri/src/fps_benchmark.rs | La configuration d'enregistrement exposée au runtime est désarmée par défaut sur macOS ; sa sauvegarde renvoie une erreur explicite ; le watcher de capture FPS est un no-op. |
| src-tauri/src/capture.rs | Le chargement de configuration FPS renvoie la configuration par défaut sur macOS : aucun raccourci FPS dédié n'est enregistré. |

Le benchmark natif est déjà implémenté autour de PresentMon et ses chemins de mesure sont conditionnés à Windows. Cette suspension n'essaie pas de porter PresentMon sur macOS.

## Données conservées

Les fichiers de configuration et l'historique déjà présents sur le disque ne sont pas supprimés. Les fonctions de lecture/export de l'historique et les structures de préférences restent dans le dépôt. Pendant la suspension, les interfaces ne sont pas montées, les commandes de démarrage ne peuvent pas armer un enregistrement et le watcher macOS ne déclenche aucune capture.

**Avant toute réactivation**, vérifier l'ancienne configuration d'enregistrement FPS locale et s'assurer que armed et wait_for_exit sont désactivés. Ne pas réactiver aveuglément une ancienne session qui aurait été armée avant cette suspension.

## Comment réactiver plus tard sur macOS

La réactivation doit se faire explicitement, après avoir choisi et testé une véritable implémentation native macOS. Retirer simplement les conditions d'affichage ne suffit pas.

1. **Définir la source de mesure native.** Le benchmark actuel s'appuie sur PresentMon/Windows. Concevoir et valider un collecteur macOS adapté, puis définir précisément les métriques réellement disponibles (FPS, frametimes, processus ciblé, limites de précision).
2. **Réactiver le benchmark Rust.** Dans src-tauri/src/fps_benchmark.rs, retirer les variantes cfg(target_os = macos) qui renvoient la configuration par défaut, refusent save_fps_recording_config ou neutralisent watch_running_games. Ajouter à la place l'implémentation macOS réelle ; ne pas simplement faire passer supported à true tant qu'aucune mesure fiable n'est branchée.
3. **Réactiver les commandes d'overlay.** Dans src-tauri/src/fps_overlay.rs, retirer les branches macOS qui renvoient false ou Ok(()). Vérifier ensuite la création/fermeture de la fenêtre, le niveau au-dessus du jeu, le clic traversant, l'interaction, les coordonnées multi-écrans et la persistance de la géométrie sur macOS.
4. **Réactiver la route WebView.** Dans src/main.tsx, autoriser à nouveau ?fps-overlay=1 sur macOS et confirmer que la fenêtre native correspondante peut charger FpsStatsOverlay.
5. **Réafficher l'interface.** Dans src/components/SettingsView.tsx et src/components/GameDossier.tsx, retirer uniquement les conditions !isMacOS entourant les composants FpsOverlayOptions et FpsBenchmarkPanel.
6. **Revalider le cycle de vie.** Vérifier l'armement/désarmement, les raccourcis globaux, le lancement et l'arrêt d'un jeu, la fermeture forcée de Kami, les changements d'écran/résolution, le redémarrage de l'application et l'absence de capture orpheline.
7. **Tester les autres systèmes.** Confirmer que les parcours Windows et Linux sont inchangés et que les garde-fous spécifiques macOS ne sont pas retirés par inadvertance.

### Points d'entrée conservés

- UI globale : FpsOverlayOptions et FpsBenchmarkPanel dans SettingsView.tsx.
- UI par jeu : FpsOverlayOptions et FpsBenchmarkPanel dans GameDossier.tsx.
- Fenêtre : FpsStatsOverlay.tsx, chargée par main.tsx.
- Natif : fps_overlay.rs, fps_benchmark.rs, avec intégration des raccourcis dans capture.rs et surveillance dans watcher.rs.

**Règle de portée :** conserver ces garde-fous strictement spécifiques à macOS tant qu'une implémentation macOS complète n'a pas été développée et validée.
