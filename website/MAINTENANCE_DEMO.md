# Maintenir et mettre à jour la démo Web de Kami Launcher

> Document de référence pour synchroniser la démo Web avec les évolutions du launcher desktop.
> Base de référence : branche `master` du dépôt. La démo charge le frontend partagé et doit garder son pont Web synchronisé.

## 1. Le principe à retenir

La démo Web n'est pas une seconde interface à maintenir séparément. Elle charge le véritable frontend du launcher depuis le dossier racine `src/` :

- `src/App.tsx` orchestre l'application desktop et la navigation ;
- `src/components/` contient les écrans et composants réutilisés ;
- `src/lib/tauri.ts` définit les fonctions utilisées par le frontend pour appeler les fonctionnalités natives ;
- `src/types/` définit les structures de données partagées.

Le projet du site, dans `website/`, fournit une entrée Web et remplace les modules Tauri par des adaptations compatibles navigateur.

**Conséquence :** lorsqu'un écran ou un composant visuel est modifié dans le frontend partagé, la démo récupère normalement cette évolution dès que les mêmes changements sont présents dans la branche source courante et que le site est recompilé. Il ne faut pas recopier le composant dans `website/` ni créer une deuxième version de l'écran.

La partie qui demande un entretien spécifique est surtout l'environnement Web simulé.

## 2. Les couches et leurs responsabilités

| Emplacement | Rôle | À modifier quand… |
| --- | --- | --- |
| `src/App.tsx` | Navigation, état général, chargement des données, assemblage des écrans | Une page, un flux ou une navigation change |
| `src/components/` | Interface du launcher : bibliothèque, paramètres, captures, etc. | L'interface desktop évolue |
| `src/lib/tauri.ts` | Contrat frontend des commandes Tauri | Une commande, ses arguments ou son type de retour évolue |
| `src/types/` | Types des jeux, paramètres, captures, statistiques… | La forme d'une donnée change |
| `src-tauri/` | Implémentation native Rust/Tauri | Une fonctionnalité système est ajoutée ou modifiée |
| `website/src/main.tsx` | Détecte le mode démo et monte le vrai launcher | Le mode de démarrage Web change |
| `website/vite.config.ts` | Alias des modules Tauri vers leurs substituts Web | Un nouveau module Tauri est importé |
| `website/src/web/tauri-core.ts` | Simulation des commandes natives et données de démo | Une commande native est ajoutée ou change |
| `website/src/web/tauri-event.ts` | Adaptation des événements Tauri en événements navigateur | Une fonctionnalité dépend d'événements asynchrones |
| `website/src/web/tauri-dialog.ts`, `tauri-window.ts`, `tauri-webview-window.ts`, `tauri-opener.ts`, `tauri-dpi.ts` | Adaptations Web des API Tauri correspondantes | Le frontend utilise davantage d'API système |
| `website/src/data/demoGames.ts` | Catalogue fictif utilisé dans la démo | Les exemples ou les données du catalogue doivent évoluer |
| `website/api/demo.ts` | API serveur IGDB / SteamGridDB | Une intégration externe change |
| `website/src/web.css` | Cadre et adaptations visuelles propres à la démo | Le bandeau ou le viewport Web change |

Attention à ne pas confondre les deux fichiers nommés `App.tsx` :

- `src/App.tsx` : application Kami Launcher réutilisée par la démo ;
- `website/src/App.tsx` : site vitrine, pas l'interface du launcher.

## 3. Procédure lors d'une nouvelle version desktop

### Étape A — Synchroniser la branche

La démo ne récupère pas automatiquement les commits d'une autre branche. Il faut d'abord intégrer dans `KamiWebsite` les changements desktop dont elle a besoin.

1. Récupérer la dernière version desktop.
2. Fusionner ou rebaser les commits nécessaires dans `KamiWebsite`.
3. Résoudre les conflits en conservant ensemble les changements frontend, types et commandes natives qui vont de pair.
4. Ne pas copier uniquement `src/App.tsx) : les composants, hooks, styles, types, ressources et fonctions API qu'il importe peuvent également avoir changé.

Quand la version desktop modifie uniquement un composant partagé, il n'y a généralement aucune adaptation visuelle spécifique à faire dans `website/`.

### Étape B — Vérifier les changements d'interface

Pour chaque évolution desktop, vérifier :

- que les composants nécessaires sont bien présents dans `src/components/` ;
- que les styles importés par le launcher fonctionnent dans le bundle Web ;
- que les ressources (images, polices, icônes) ont des chemins compatibles avec la base URL du site ;
- que les interactions ne dépendent pas exclusivement d'une fenêtre native, d'un raccourci global, d'un chemin disque ou d'un processus système ;
- que les états de chargement, erreurs et données absentes restent compréhensibles dans la démo.

Ne pas ajouter une copie de ces composants sous `website/src/components/` pour contourner un problème Web. Adapter plutôt la couche Web ou le point d'intégration partagé, afin de garder une seule interface.

### Étape C — Mettre à jour le contrat des commandes

Lorsqu'une évolution desktop ajoute ou modifie une commande :

1. Vérifier son nom, ses arguments et son type de retour dans `src/lib/tauri.ts`.
2. Vérifier son implémentation réelle côté Rust/Tauri, dans `src-tauri/`.
3. Ajouter ou adapter le cas correspondant dans `website/src/web/tauri-core.ts`.
4. Retourner une structure conforme au type attendu par le frontend.
5. Gérer explicitement les erreurs ou l'indisponibilité Web.

Exemple de structure à adapter (les noms et données sont illustratifs) :

```ts
case "get_new_feature_status": {
  result = {
    enabled: false,
    available: false,
    mode: "web-preview",
  };
  break;
}

case "set_new_feature_enabled": {
  const enabled = Boolean(args.enabled);

  // Modifier l'état de démonstration ou les préférences Web.
  result = patchSettings({
    // Ajouter ici le champ réellement défini dans AppSettings.
  });

  break;
}
```

Ne pas laisser une nouvelle commande tomber par hasard dans le `default` de `invoke()`. Le fallback actuel renvoie selon le nom de commande `null`, un objet générique de statut, les paramètres courants ou `undefined`. Cela peut masquer un oubli et donner une interface qui semble fonctionner sans réaliser l'action attendue.

Vérifier également la cohérence des noms d'arguments. Exemple de piège déjà présent : `api.installSteamGame(appid)` appelle `install_steam_game` avec `{ appid }), tandis que le cas Web partagé avec `launch_game` lit `args.id`. Les deux contrats ne sont pas interchangeables.

### Étape D — Choisir le bon comportement de démonstration

Toutes les fonctions natives ne doivent pas être reproduites dans le navigateur. Pour chaque commande, décider explicitement de son comportement :

- **Simulation interactive :** l'action modifie un état fictif et visible dans l'interface (favoris, paramètres, jeux en cours, etc.).
- **Donnée fixe :** l'action retourne un résultat de démonstration cohérent (informations système, diagnostics, stockage, statut).
- **Fonction externe réelle :** l'action passe par une API serveur autorisée, comme IGDB ou SteamGridDB.
- **Indisponible sur le Web :** l'action affiche un message explicite ou désactive le contrôle.

Ne jamais présenter une simulation comme une opération réellement effectuée sur l'ordinateur du visiteur. Une commande de lancement Web ne doit pas prétendre avoir lancé un processus Windows ; une capture simulée ne doit pas être présentée comme un fichier vidéo réellement créé.

## 4. Données et persistance

Le catalogue de départ est dans `website/src/data/demoGames.ts`. Il doit respecter les interfaces de `src/types/`.

Le pont Web construit le catalogue avec `getGames()` : il filtre les jeux par launcher, applique les personnalisations et favoris, puis ajoute les jeux personnalisés.

Les paramètres principaux sont stockés dans le navigateur sous :

- `kami-web-demo-settings` ;
- `kami-web-demo-plugins` pour les launchers activés.

D'autres préférences du frontend partagé utilisent aussi `src/lib/localPref.ts` et leurs propres clés `localStorage`.

Lorsqu'un nouveau réglage desktop est ajouté :

1. Ajouter le champ au type partagé, avec une valeur par défaut adaptée.
2. Ajouter cette valeur aux paramètres de démonstration dans `tauri-core.ts).
3. Vérifier la fusion des objets imbriqués dans `readSettings()` / `patchSettings()`.
4. Implémenter la commande de mise à jour dans le pont Web.
5. Vérifier qu'un rechargement de page conserve la valeur si elle est supposée persistante.

Ne pas placer les données de démonstration dans un stockage partagé entre tous les visiteurs. Le stockage doit rester local au navigateur.

Les données qui ne sont pas sauvegardées dans `localStorage` doivent être considérées comme temporaires. C'est actuellement le cas, notamment, de certaines captures et des identifiants de jeux simulés en cours d'exécution.


### Instances Prism et gestion Modrinth

L'interface de gestion d'une instance Prism est partagée avec l'application desktop et se trouve dans `src/components/GameDossier.tsx`. Elle expose notamment les onglets Mods, Resource Packs, Shader Packs, Worlds, Servers, Screenshots, Notes, Settings et Console.

Dans la démo Web, les réponses Prism sont fournies par `website/src/web/tauri-core.ts` :

- Les instances `demo-prism-better-mc` et `demo-prism-cobblemon` utilisent des données fictives : mods installés/désactivés, packs, shaders, mondes, serveurs, options et journaux.
- La recherche Modrinth utilise un petit catalogue d'exemple local. Elle n'interroge pas l'API Modrinth.
- L'ajout d'un projet, la suppression, l'activation/désactivation d'un mod, certaines mises à jour et l'édition des options/serveurs modifient les données de démonstration.
- Ces modifications sont conservées dans le navigateur sous `kami-web-demo-prism-instances`. Elles ne modifient jamais les instances Prism présentes sur l'ordinateur du visiteur.
- L'import de fichiers ou de mondes locaux, l'ouverture d'un dossier et la lecture de véritables captures/logs nécessitent l'application desktop ou un accès système absent du navigateur.

Lorsqu'un écran Prism partagé ajoute une commande `api.*Prism*` ou `api.*Modrinth*`, mettre à jour le cas correspondant dans `invoke()` avec un retour conforme aux types de `src/types/index.ts`. Ne pas se contenter du fallback générique : une recherche doit afficher des résultats cohérents, et une action doit modifier l'état fictif ou annoncer clairement qu'elle est indisponible. Ne jamais présenter les données d'exemple comme les données réelles d'un joueur.
## 5. Événements et traitements asynchrones

Le frontend partagé écoute des événements Tauri comme :

- `capture-created` ;
- `capture-notice` ;
- `playtime-updated` ;
- `thumbs-updated` ;
- `epic-metadata-updated` ;
- `replay-status-changed`.

Dans le navigateur, `website/src/web/tauri-event.ts` traduit `listen()` en écoute de `CustomEvent` nommés `kami-tauri:<nom>`. Il expose aussi `emitWebEvent()`.

Quand une nouvelle fonctionnalité desktop dépend d'un événement envoyé par Rust :

1. Ajouter ou adapter le listener dans le frontend partagé si nécessaire.
2. Déterminer ce qui déclenchera l'événement en mode Web.
3. Émettre l'événement via `emitWebEvent()` ou mettre à jour directement l'état React dans le gestionnaire de commande.
4. Vérifier que le listener est nettoyé au démontage du composant.
5. Tester qu'un événement ne crée pas de doublon dans la liste ou l'état.

Un listener Web sans producteur Web ne reproduit pas le comportement asynchrone du desktop.

## 6. API Tauri et accès au système de fichiers

Les alias Web sont déclarés dans `website/vite.config.ts`. Si le code partagé commence à importer un nouveau module Tauri, il faut vérifier qu'un substitut navigateur existe et ajouter un alias si nécessaire.

Les limites actuelles sont intentionnelles :

- `tauri-dialog.ts` renvoie `null` pour les sélecteurs de fichiers et de dossiers ;
- `tauri-window.ts` permet notamment le plein écran, mais ne peut pas minimiser ou fermer l'onglet comme une fenêtre native ;
- `tauri-webview-window.ts` fournit des réponses neutres pour les fenêtres secondaires ;
- `tauri-opener.ts` ouvre les liens dans un nouvel onglet ;
- `convertFileSrc()` ne donne pas au navigateur accès à un chemin local du PC.

Pour toute nouvelle fonctionnalité de fichier, prévoir une alternative Web : URL distante, fichier fourni par l'utilisateur via une API navigateur compatible, aperçu désactivé ou message explicatif. Ne pas supposer qu'un chemin Windows/Linux/macOS est lisible depuis une page Web.

## 7. Pages ouvertes directement depuis le site

Les liens de la vitrine construisent des URL de la forme `/demo/?page=...`.

La correspondance initiale est définie dans `src/App.tsx`, avec :

- `DEMO_PAGE_VIEW_MODES` pour l'écran principal ;
- `DEMO_PAGE_SETTINGS_TABS` pour les onglets de paramètres.

Lorsqu'une nouvelle section doit être accessible directement :

1. Ajouter la bonne valeur à ces correspondances.
2. Vérifier que le composant principal ouvre bien le bon écran et le bon onglet.
3. Ajouter ou adapter le lien de la vitrine dans `website/src/App.tsx`.
4. Tester l'URL directement dans un nouvel onglet, puis après actualisation.

Le paramètre `page` est lu au chargement du module. La navigation interne ultérieure utilise les états React du launcher ; elle ne réécrit pas automatiquement ce paramètre dans l'adresse.

Routes de démonstration à vérifier :

| URL | Écran attendu |
| --- | --- |
| `/demo/` | Accueil du launcher |
| `/demo/?page=library` | Bibliothèque |
| `/demo/?page=activity` | Activité |
| `/demo/?page=captures` | Captures |
| `/demo/?page=appearance` | Paramètres > Apparence |
| `/demo/?page=boost` | Paramètres > Boost |\n| `/demo/?page=fps` | Paramètres > Performance > Benchmark FPS |
| `/demo/?page=saves` | Paramètres > Sauvegardes |
| `/demo/?embedded=1` | Launcher sans bandeau de démo |

## 8. Intégrations externes

Les recherches IGDB et SteamGridDB utilisent le pont Web, puis `POST /api/demo`, servi par `website/api/demo.ts`.

Les secrets doivent rester côté serveur :

- `IGDB_CLIENT_ID`
- `IGDB_CLIENT_SECRET`
- `STEAMGRIDDB_API_KEY`

Ne jamais les préfixer avec `VITE_` et ne jamais les envoyer au navigateur.

La fonction serveur est destinée à un déploiement qui prend en charge les fonctions Vercel, avec `website/` comme racine du projet. Le serveur de développement Vite standard et GitHub Pages ne fournissent pas, à eux seuls, cette fonction `/api/demo). Tester les recherches sur un déploiement disposant de la configuration serveur.

## 9. Compilation et tests après synchronisation

Depuis le dossier `website/` :

```bash
npm ci
npm run build
npm run preview
```

Le script `build` exécute actuellement TypeScript puis Vite. Le plugin Vite copie le HTML compilé dans `dist/demo/index.html). La compilation doit être faite avec la base URL correspondant à la cible :

- GitHub Pages : base `/Kami-Launcher/` ;
- Vercel : `VERCEL=1`, base `/` (normalement défini par l'environnement Vercel).

Le dépôt ne définit pas, dans le `package.json` actuel, de script automatisé de test, lint ou test navigateur. Ne pas considérer une compilation réussie comme une validation fonctionnelle complète.

### Checklist manuelle obligatoire

- [ ] La page d'accueil de la démo s'ouvre.
- [ ] Le bandeau « Retour au site » fonctionne en mode normal.
- [ ] Le mode `embedded=1` masque le bandeau.
- [ ] Chaque URL `?page=...` ouvre la bonne section.
- [ ] L'actualisation d'une URL profonde fonctionne.
- [ ] La bibliothèque charge le catalogue et les images.
- [ ] Recherche, filtres, tri et favoris restent utilisables.
- [ ] Les paramètres modifiés restent enregistrés après actualisation.
- [ ] Les jeux personnalisés sont ajoutés, modifiés et supprimés sans accès au disque.
- [ ] Les pages Activité, Captures, Apparence, Boost, Benchmark FPS et Sauvegardes affichent des données clairement identifiées comme démonstration.\n- [ ] Le panneau FPS indique que PresentMon, la détection des processus, la mesure réelle et l’export CSV nécessitent l’application desktop.\n- [ ] Les préférences d’overlay FPS par jeu restent enregistrées après actualisation.
- [ ] Les commandes natives indisponibles n'affichent pas de faux succès.
- [ ] Les erreurs ou l'absence de configuration IGDB / SteamGridDB sont correctement affichées.
- [ ] Le rendu fonctionne en largeur desktop et mobile.
- [ ] Les chemins d'images et les assets fonctionnent avec les bases URL GitHub Pages et Vercel.

## 10. Pièges connus à surveiller

Ces points doivent être revérifiés lorsqu'on touche aux zones concernées :

1. **Arguments de commande :** vérifier la correspondance exacte entre les wrappers de `src/lib/tauri.ts` et les propriétés lues dans `tauri-core.ts`. Le cas `install_steam_game` attend actuellement `args.id`, alors que son wrapper transmet `appid`.
2. **Captures :** les captures simulées utilisent des chemins et noms fixes pour certaines opérations. Les opérations de suppression, renommage et épinglage doivent utiliser un identifiant unique, pas un chemin ou nom partagé.
3. **Persistance des captures :** `captureItems` est actuellement en mémoire ; les éléments créés disparaissent après rechargement.
4. **Clips :** le clip simulé a une taille nulle et aucun fichier vidéo. Le lien de partage simulé utilise une URL d'exemple ; ne pas le présenter comme un partage réel.
5. **Événements :** vérifier qu'un événement écouté dispose bien d'un producteur dans le mode Web.
6. **Plateforme simulée :** `get_platform_info` retourne actuellement une plateforme Windows et des capacités prédéfinies. Adapter ces valeurs si la démo doit refléter une autre plateforme ou montrer des fonctionnalités indisponibles.
7. **Benchmark FPS dans le navigateur :** les préférences d’enregistrement peuvent être conservées localement, mais PresentMon, l’accès aux processus, l’overlay natif et l’export CSV restent indisponibles en Web. Ne jamais simuler un benchmark comme s’il avait réellement été mesuré.\n8. **Fallback de commande :** le `default` de `invoke()` est volontairement permissif. Ajouter un cas explicite pour chaque nouvelle commande utilisée par le frontend.
9. **API de développement :** `/api/demo` n'est pas une fonction fournie par Vite seul. La tester sur l'environnement Vercel configuré.
10. **Prérendu :** `website/scripts/prerender.mjs` existe, mais le script `build` du `package.json` actuel ne l'appelle pas. Si les routes ou le SEO sont modifiés, vérifier séparément le pipeline de prérendu/déploiement.

## 11. Règle de maintenance

À chaque mise à jour desktop, se poser ces quatre questions :

1. **L'interface partagée a-t-elle changé ?** Si oui, synchroniser les fichiers du dossier racine `src/` et vérifier le rendu Web.
2. **Le contrat Tauri a-t-il changé ?** Si oui, synchroniser les types et implémenter la même signature dans `website/src/web/tauri-core.ts`.
3. **La fonctionnalité dépend-elle du système ou d'événements natifs ?** Si oui, créer une adaptation Web explicite ou indiquer clairement qu'elle n'est pas disponible.
4. **Une page ou une intégration externe a-t-elle changé ?** Si oui, mettre à jour le deep-link, les services serveur et la checklist de test.

Le but n'est pas de rendre toutes les fonctionnalités desktop artificiellement opérationnelles dans un navigateur. Le but est de conserver la même interface et les mêmes parcours, avec des données de démonstration honnêtes et des limites Web clairement gérées.
