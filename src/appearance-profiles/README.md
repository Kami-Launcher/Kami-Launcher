# Profils d’apparence intégrés

Les palettes proposées dans « Palettes d’origine » sont chargées automatiquement depuis les fichiers `*.glprofile.json` de ce dossier au démarrage de Vite / à la compilation.

## Ajouter une palette

1. Dans le Studio, exporte un profil avec le bouton de téléchargement.
2. Dépose le fichier `.glprofile.json` obtenu dans ce dossier.
3. Donne-lui un nom de fichier explicite, par exemple `midnight.glprofile.json`.
4. Relance le serveur de développement ou reconstruis l’application.

Le fichier doit conserver l’enveloppe exportée par le launcher :

```json
{
  "format": "game-launcher-appearance-profile",
  "version": 1,
  "profile": {
    "id": "midnight",
    "name": "Midnight",
    "...": "tous les réglages du profil"
  }
}
```

Le plus simple est de partir d'un export complet : toutes les propriétés de couleur, opacités, police et graphiques doivent être présentes. L'identifiant `profile.id` doit être unique parmi les profils intégrés. Le fichier est embarqué dans l'application à la compilation ; le déposer dans le dépôt ne modifie pas une application déjà compilée.

Pour modifier une palette existante, édite directement son fichier correspondant (par exemple `mono.glprofile.json`). Les quatre palettes historiques sont conservées dans ce dossier.
