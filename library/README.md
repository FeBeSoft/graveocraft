# Bibliothèque commune de GraveoCraft

Données sur les **composants**, partagées par tous les programmateurs. Une 24C65 a le même brochage
sur le TOP853 et sur le T48. Ce qui dépend du programmateur (liste des puces gérées, placement dans
son ZIF, algorithmes, réglages) est dans sa DLL, dans `drivers\<modèle>\`.

| Fichier / dossier | Contenu |
|---|---|
| `pinouts.json` | Fonction de chaque broche (A0, VCC, SDA…). La première entrée dont l'expression `match` correspond au nom de la puce l'emporte. Sert aux couleurs des broches du ZIF et à la vue Datasheet. |
| `chips.json` | Fiches : description, équivalences, lien de datasheet, image de brochage facultative. |
| `packages.json` | Boîtiers (nombre de broches, largeur) pour le dessin dans le ZIF. |
| `pinouts\` | Images de brochage (PNG/SVG), citées par `chips.json`. |
| `datasheets\` | Datasheets PDF locales : `<titre>.pdf`, par exemple `24XX65.pdf`. |

## Bibliothèque personnelle

`%APPDATA%\GraveoCraft\library\` a la même structure et passe **avant** celle-ci : on peut y ajouter
un brochage, une fiche ou une datasheet sans toucher au dossier d'installation.

## Couleurs des broches

| Fonction | Couleur | Noms reconnus |
|---|---|---|
| Adresse | blanc | `A0`, `A1`… |
| Alimentation | rouge | `VCC`, `VDD`, `VPP` |
| Masse | bleu | `GND`, `VSS` |
| Bus / données | vert | `SDA`, `SCL`, `SK`, `SCK`, `DI`, `DO`, `SI`, `SO`, `O0`, `D0`, `DQ0`, `I/O0`, `IO0`, `P1.0`… |
| Non connectée | jaune | `NC` |
| Contrôle | violet | tout le reste (`/CE`, `/OE`, `/WE`, `WP`, `ORG`…) |
