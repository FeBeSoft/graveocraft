# Organisation du code

L'interface est séparée des programmateurs : chaque modèle est une DLL.

## Dossier de développement

```text
GraveoCraft\
├─ README.md                      ce fichier
├─ library\                       bibliothèque commune des composants (brochages, fiches, boîtiers, datasheets)
├─ rust\                          code source (workspace Cargo)
│  ├─ crates\gc-plugin-api\       contrat entre GraveoCraft et les DLL (ABI v3)
│  ├─ crates\gc-host\             chargement des DLL, emplacements des dossiers
│  ├─ crates\logigal\             langage LogiGAL : lecture, réduction, simulation, fichier .jed des GAL
│  ├─ crates\galette\             pose des fusibles des GAL (Simon Frankau, MIT)
│  ├─ top853-core\                protocole du TOP853 (relevé sur TopWin6)
│  ├─ drivers\top853\             DLL du TOP853 : devices.csv, photo.png, fiche, réglages, routines
│  ├─ app-tauri\src-tauri\        application (Rust, Tauri 2)
│  ├─ app-tauri\ui\               interface (HTML, CSS, JavaScript)
│  └─ tools\dist.ps1              assemble une version prête à copier dans dist\
├─ docs\                          documentation
└─ images\                        visuels du README
```

## Version installée (`dist\GraveoCraft`, assemblée par `tools\dist.ps1`)

```text
GraveoCraft\
├─ GraveoCraft.exe
├─ drivers\top853\gc_driver_top853.dll    un dossier par programmateur
└─ library\                               données communes
%APPDATA%\GraveoCraft\                    settings.json (réglages, favoris, récents), library\ perso, logs\
Documents\GraveoCraft\                    lectures (.bin / .hex / .gci avec leur fiche)
```

## Ce qui vient du logiciel, ce qui vient de la DLL

| Logiciel | DLL du programmateur |
|---|---|
| Interface, tampon, fichiers, comparaison, journal, options générales | Liste des puces (`devices.csv`) : boîtier, taille, algorithme, statut |
| Navigation dans les puces, favoris, récents | Placement de chaque puce dans **son** ZIF |
| Dessin du ZIF et couleurs des broches (d'après `library\pinouts.json`) | Routines : identifier, lire, écrire, effacer |
| Vue Datasheet (d'après `library\chips.json`) | Connexion : USB, port, protocole |
| Fenêtre de la fiche programmateur | Contenu de la fiche et photo |
| Fenêtre des options | Description de la page de réglages du programmateur |

Ajouter un programmateur = déposer `drivers\<modèle>\gc_driver_<modèle>.dll`.

## Les ateliers

Un atelier est une `<div class="app">` de `ui/index.html` avec son ruban, et un objet JavaScript `{ actif, ouvre(), ferme(), touche() }`. `ui/js/ateliers.js` place le sélecteur au début de chaque ruban et y déplace le bloc de droite (programmateur, aide, thème, options), qui n'existe qu'une fois.

| Atelier | Conteneur | Code |
|---|---|---|
| Programmation | `#programmation` | `app.js`, qui prête ses outils aux autres par `window.GC_APP` |
| Mémoire | `#memoire` | `memoire.js` (écran), `memoire-calculs.js` (calculs), `src-tauri/src/lectures.rs` (fichiers) |
| GAL | `#gal` | `logigal.js`, `src-tauri/src/equations.rs` |

Une lecture rangée est une image `.gci` ordinaire avec un champ de plus, `fiche` : nom, machine, repere, puce, date, avec. Les notes restent dans `notes`. Ranger ou enregistrer depuis l'atelier Mémoire ne remplace jamais un autre fichier, et retirer une lecture l'envoie à la corbeille.

## Compiler et lancer

```powershell
cd rust
cargo build                                   # application + DLL dans target\debug
.\target\debug\graveocraft.exe                # trouve la DLL à côté de l'exe et library\ en remontant
.\tools\dist.ps1                              # version optimisée assemblée dans ..\dist\GraveoCraft
```

Les versions s'affichent en clair : `v0.1.1 bêta 20261227` pour l'appli (version Cargo, puis `STAGE` dans `src-tauri/src/main.rs`, à mettre à jour à chaque publication), `v0.1.1` pour un pilote.

`node rust/tools/essai_ecriture.mjs` rejoue l'écriture différentielle sur une puce simulée, sans programmateur. `node rust/tools/essai_memoire.mjs` contrôle les calculs de l'atelier Mémoire.
