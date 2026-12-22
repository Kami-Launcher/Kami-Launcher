# Plan — Universal Plugin Manager

Branche: `feature/universal-plugin-manager`  
Base: `master`  
Périmètre: étendre le gestionnaire d'intégrations de Kami à partir des intégrations disponibles dans Kuro, sans remplacer l'implémentation Prism de Kami.

## Décisions non négociables

1. **Prism reste l'implémentation Kami.** Conserver son scanner `scan_prism_games()`, son modèle d'instance, ses identifiants `mc_prism_*`, son chemin de lancement et ses tests. Ne pas importer le scanner ni le lanceur Prism de Kuro.
2. **Compatibilité des paramètres existants.** `minecraft_prism` reste activé par défaut pour les nouvelles installations et les migrations existantes. Toutes les nouvelles intégrations sont opt-in ; aucune préférence existante ne doit être écrasée.
3. **Détection sans activation.** L'état « détecté » indique qu'un programme ou ses données sont présents. L'état « activé » décide seulement si ses jeux sont ajoutés à la bibliothèque.
4. **Pas de promesse de lancement direct abusive.** Le champ `direct_launch` reste vrai uniquement si Kami démarre réellement l'instance/le jeu. S'il ouvre simplement le launcher parent, l'interface doit le dire.
5. **Respect des licences mixtes.** Le dépôt Kami contient déjà une copie identique de la licence PolyForm Noncommercial 1.0.0 et de la notice de Kuro dans `LICENSE.md`. Les portions reprises/adaptées peuvent donc être utilisées et distribuées dans le cadre non commercial prévu par cette licence, à condition de conserver le texte et les notices requis. Elles ne sont pas relicenciées MIT ; le code original de Kami reste sous `LICENSE` (MIT).


## Avancement de la branche

- [x] Branche dédiée créée depuis `master`.
- [x] Vérification : le `LICENSE.md` de Kami est identique au texte PolyForm Noncommercial 1.0.0 de Kuro, avec la notice de copyright requise.
- [x] Ajout de `src-tauri/src/plugins_extra.rs` à partir du module Kuro, avec adaptation des champs `Game` propres à Kami et notice de provenance.
- [x] Portage des scanners et lanceurs OneClient / NoRisk depuis Kuro ; le scanner et le lanceur Prism de Kami restent en place.
- [x] Extension du catalogue backend aux catégories Minecraft, Modding et Émulateurs.
- [x] Routage générique des lancements, du suivi d'exécution et de l'arrêt des jeux intégrés.
- [x] Panneau Plugins regroupé par catégorie, avec actualisation de la détection.
- [x] Extension du type TypeScript `GameSource`.
- [x] `npm ci` et `npm run build` : succès GitHub Actions sur le commit de code `5a255bcef06ba4ff5491180f66a238b61ee0d027`.
- [ ] `cargo fmt --check`, `cargo check --all-targets` et `cargo test --all-targets` : vérification CI en cours sur Windows, Linux et macOS (run [50996413625](https://github.com/LeNomade75/Kami-Launcher/actions/runs/50996413625)).
- [ ] Vérifier manuellement la détection et le lancement sur Windows, Linux et macOS.
- [ ] Vérifier les cas de lancement indirect et l'arrêt des seuls processus du jeu.

Le build frontend est validé. La compilation Rust, les tests unitaires et les essais manuels ne sont pas encore déclarés réussis tant que les résultats correspondants ne sont pas disponibles.

## État actuel de Kami

- `src-tauri/src/plugins.rs` contient déjà le catalogue, la détection, les scanners CurseForge/Modrinth et la version Kami de Prism.
- `PluginInfo` expose déjà `category`, `platforms`, `supported`, `enabled`, `detected`, `data_path`, `instance_count` et `direct_launch`.
- `get_plugins` et `set_plugin_enabled` existent déjà dans `commands.rs`.
- Le modèle persistant `enabled_plugins` et le garde-fou `plugins_initialized` existent déjà ; la migration ajoute Prism sans réinitialiser les choix.
- Le scan de bibliothèque, le lancement et le suivi des processus utilisent déjà le module plugins. Le portage doit compléter ces points sans introduire un deuxième chemin Prism.
- `src/components/PluginsPanel.tsx` n'affiche actuellement que la catégorie `minecraft` : c'est le principal blocage UI à lever pour des intégrations universelles.

## Intégrations à ajouter

Référence fonctionnelle : [Kuro — plugins.rs](https://github.com/Kurolauncher/kuro-launcher/blob/master/src-tauri/src/plugins.rs) et [Kuro — plugins_extra.rs](https://github.com/Kurolauncher/kuro-launcher/blob/master/src-tauri/src/plugins_extra.rs).

| Catégorie | Intégration | Identifiant cible | Disponibilité annoncée dans Kuro |
| --- | --- | --- | --- |
| Minecraft | OneClient | `minecraft_oneclient` | Windows, macOS, Linux |
| Minecraft | NoRisk Client | `minecraft_norisk` | Windows, macOS, Linux |
| Minecraft | Lunar / Dawn / Feather / Badlion | `minecraft_clients` | Windows |
| Minecraft | ATLauncher | `minecraft_atlauncher` | Windows, macOS, Linux |
| Minecraft | GDLauncher | `minecraft_gdlauncher` | Windows, macOS, Linux |
| Modding | Thunderstore / r2modman | `modding_thunderstore` | Windows |
| Émulateurs | RetroArch | `emulator_retroarch` | Windows, macOS, Linux |
| Émulateurs | Dolphin | `emulator_dolphin` | Windows, macOS, Linux |
| Émulateurs | PCSX2 | `emulator_pcsx2` | Windows, macOS, Linux |

Les intégrations déjà présentes dans Kami (Prism, CurseForge, Modrinth) restent en place. La matrice de plateforme devra être vérifiée sur les systèmes réellement supportés par Kami avant de déclarer une intégration prête.

## Plan d'exécution

### Étape 1 — Contrat commun et catalogue
- Étendre `PluginDef` avec une catégorie explicite (`minecraft`, `modding`, `emulators`) et ajouter les entrées manquantes.
- Centraliser les fonctions catalogue : liste, prise en charge OS, présence locale, chemin de données, nombre d'instances, état activé.
- Garder l'activation séparée de la détection. Les intégrations non détectées peuvent rester activables si elles ont un mécanisme de découverte valable, mais ne doivent pas afficher de jeux inexistants.
- Préserver les IDs existants pour ne casser ni les préférences persistées ni les IDs de jeux.

### Étape 2 — Scanners et découverte
- Porter les scanners Kuro des intégrations listées lorsque les conditions de licence le permettent ; sinon les réécrire indépendamment.
- Isoler les nouvelles intégrations dans un module dédié (par exemple `plugins_extra.rs`) appelé par `plugins.rs`.
- Conserver le scanner Prism de Kami en appelant `launchers_local::scan_prism_games()`.
- Adapter les constructions `Game` au modèle Kami, notamment le champ `cover_source_url`, et préserver ses conventions d'illustrations, de tags et d'identifiants.
- Dédupliquer les jeux par ID et éviter les doubles entrées entre un launcher et un plugin.

### Étape 3 — Lancement et suivi des processus
- Ajouter le dispatch des sources de plugins dans `launch_plugin_game`.
- Réutiliser les mécanismes de lancement direct de Kuro uniquement lorsqu'ils sont compatibles et autorisés ; autrement, ouvrir l'application parente avec un message clair.
- Étendre `plugin_game_pids` pour identifier les processus des profils moddés, clients Minecraft et émulateurs, en s'appuyant sur les chemins/arguments du processus.
- Garder cohérents `launch_game`, `get_running_games` et `stop_game` : pas de processus parent tué par erreur, et arrêt limité au jeu/instance ciblé.
- Vérifier que l'optimiseur, les statistiques et les captures reçoivent le bon jeu actif.

### Étape 4 — Interface du gestionnaire
- Faire de `PluginsPanel.tsx` une vue par catégories au lieu d'une section Minecraft codée en dur.
- Afficher pour chaque intégration : nom, catégorie, systèmes compatibles, détecté/non détecté, activé/désactivé, chemin trouvé, nombre de jeux/instances et mode de lancement.
- Conserver le switch existant et le flux `getPlugins` / `setPluginEnabled`.
- Ajouter une action de réactualisation de détection si un rescan explicite est nécessaire.
- Gérer les états chargement, erreur, système non pris en charge et absence d'installation sans masquer les autres catégories.
- Ajouter les libellés nécessaires aux langues existantes.

### Étape 5 — Tests et validation
- Tests unitaires de catalogue : IDs uniques, catégories valides, matrice OS et valeurs `direct_launch`.
- Tests de parsing/discovery par intégration avec fixtures temporaires ; aucune dépendance à un launcher installé sur la machine CI.
- Tests d'activation/désactivation : seuls les jeux des plugins activés apparaissent dans la bibliothèque.
- Tests de lancement et de suivi PID pour chaque source qui revendique le lancement direct.
- Tests de non-régression Prism : IDs, dossier d'instance configuré, temps de jeu, jaquette/icône, lancement, état activé par défaut.
- Vérifier les builds TypeScript et Rust sur Windows, Linux et macOS, puis un parcours manuel sur au moins Windows et Linux.

## Critères d'acceptation

- Le panneau affiche les trois familles (Minecraft, Modding, Émulateurs) et toutes les intégrations prévues.
- La détection et l'état d'activation sont indépendants et fiables.
- Une intégration désactivée ne contribue aucun jeu à la bibliothèque.
- Une intégration non compatible avec l'OS est indiquée comme telle et ne peut pas être activée.
- Les intégrations qui savent lancer directement une instance le font ; les autres indiquent clairement qu'elles ouvrent le launcher parent.
- Aucun doublon de jeu, aucune régression des statistiques/sessions et aucun arrêt de processus parent non ciblé.
- Prism continue d'utiliser exclusivement le scanner et le lanceur Kami.
- Les préférences existantes des utilisateurs sont conservées.

## Ordre recommandé des lots

1. Catalogue + UI par catégories, sans changer les scanners existants.
2. ATLauncher et GDLauncher (profils Minecraft et lancement Java).
3. OneClient, NoRisk et clients Minecraft.
4. Thunderstore / r2modman (profil moddé d'un jeu Steam).
5. RetroArch, Dolphin et PCSX2 (bibliothèques de ROM configurées).
6. Durcissement multi-OS, diagnostics et tests de non-régression.

Ce document est un plan de travail ; il ne signifie pas que les intégrations ont déjà été portées ou testées.
