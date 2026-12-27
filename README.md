<p align="center">
  <img src="images/icone.png" alt="GravéoCraft" width="128">
</p>

<h1 align="center">GravéoCraft</h1>

<p align="center">
  <b>Logiciel libre pour programmateurs universels (EPROM, EEPROM, Flash, microcontrôleurs).</b><br>
  <i>Free software for universal device programmers (EPROM, EEPROM, Flash, microcontrollers).</i>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/statut-b%C3%AAta-orange" alt="Statut : bêta">
  <img src="https://img.shields.io/badge/Rust-Tauri-blue" alt="Rust / Tauri">
  <img src="https://img.shields.io/badge/licence-GPL--3.0-green" alt="GPL-3.0">
</p>

<p align="center">
  <img src="images/banniere.jpg" alt="GravéoCraft" width="800">
</p>

## Présentation / Overview

GravéoCraft redonne vie aux programmateurs universels dont le logiciel d'origine ne fonctionne plus sous Windows 11, en commençant par le **TOP853 USB** (remplaçant de TopWin6).

L'interface est indépendante du matériel : chaque programmateur est géré par sa propre bibliothèque (circuits supportés et routines), ce qui permettra d'ajouter d'autres modèles (T48, PICkit 2, PICkit 3...).

*GravéoCraft brings universal programmers back to life on Windows 11, starting with the TOP853 USB. The interface is hardware-independent: each programmer has its own driver library, so more models (T48, PICkit 2, PICkit 3...) can be added.*

<p align="center">
  <img src="images/capture.jpg" alt="Capture de GravéoCraft" width="800"><br>
  <sub>La 0.2.0 bêta / The 0.2.0 beta</sub>
</p>

## Trois ateliers / Three workspaces

- **Programmation** : lire, effacer, écrire et vérifier une puce avec le TOP853, seul ou guidé par le mode « Pas à pas ».
- **Mémoire** : comparer deux lectures, séparer ou recombiner des octets pairs et impairs, mettre plusieurs ROM dans une puce, ranger ses lectures avec une fiche. Aucun programmateur n'est nécessaire.
- **GAL** : décrire une GAL en [LogiGAL](https://graveocraft.fe-be.fr/logigal/), la simuler, créer le fichier .jed ou relire un .jed existant. « Analyser » retrouve les équations d'une ATF16V8B sans mémoire en mesurant ses broches.

*Programming: read, erase, write and verify a chip with the TOP853, on your own or step by step. Memory: compare dumps, split or merge even and odd bytes, put several ROMs in one chip, file your dumps; no programmer needed. GAL: describe a GAL in [LogiGAL](https://graveocraft.fe-be.fr/logigal/), simulate it, create the .jed file or read an existing one back; Analyse recovers the equations of a combinational ATF16V8B by measuring its pins.*

## Télécharger / Download

La bêta **0.2.0** du 28/12/2026 est dans les [Releases](https://github.com/FeBeSoft/graveocraft/releases) : un zip pour Windows 11 (64 bits), sans installation. Dézippez tout le dossier et lancez `GraveoCraft.exe`. L'exe est signé (certificat Certum au nom d'Emmanuel FIRRE), mais Windows peut encore afficher un avertissement au premier lancement, le temps que le logiciel soit connu.

*Beta for Windows 11 64-bit, no installer, signed. Windows may still show a warning on first launch. Interface in French and English.*

## Puces prises en charge / Supported chips

Avec le **TOP853**, 118 références sont prises en charge, dont 17 essayées sur de vraies puces :

| Famille / Family | Essayées / Tested |
| --- | --- |
| EEPROM série / Serial EEPROM | 24C65, AT24C64, 24LC16, 24LC256, AT93C66 (512x8) |
| EPROM (UV) | M27C256B (Am27C256-12.75V), M27C512 |
| Flash | SST39SF010A, SST39SF040 |
| EEPROM parallèle / Parallel EEPROM | CAT28C64, W27C512 |
| Microcontrôleur / Microcontroller | AT89C2051 |
| PLD / GAL | ATF16V8B, GAL20V8B |
| SRAM (test) | 62256, 628128, 628512 |

Les autres suivent la même méthode mais n'ont pas encore été validées. Les GAL ATF16V8B et GAL20V8B se lisent, s'effacent et se programment à partir d'un fichier JEDEC (.jed), sans toucher à leur fusible de protection. Le reste de la liste est marqué « À venir ».

*118 part numbers are supported with the TOP853, 17 of them tested on real chips (table above). The others use the same method but have not been validated yet. The ATF16V8B and GAL20V8B GALs can be read, erased and programmed from a JEDEC (.jed) file; their security fuse is never touched. The rest of the list is marked as coming later.*

La [liste complète par familles](https://graveocraft.fe-be.fr/#puces) est sur le site. Si vous essayez une autre puce, le logiciel vous propose un rapport à nous envoyer.

## Et la suite / What's next

Seul le TOP853 est géré aujourd'hui. Le XGecu T48 et les PICkit 2 et 3 sont prévus ensuite. Un programmateur maison est aussi à l'étude : matériel ouvert, base RP2350B, avec des adaptateurs à fabriquer soi-même, par exemple pour lire des cartouches de consoles rétro. Rien de tout cela n'est encore codé ni construit, et il n'y a pas de date.

Vous avez un autre programmateur dans un tiroir ? Dites-nous lequel dans les [Discussions](https://github.com/FeBeSoft/graveocraft/discussions) ou les [Issues](https://github.com/FeBeSoft/graveocraft/issues). Un essai sur une puce, une idée, une traduction ou un bout de code nous aident aussi.

*Only the TOP853 is supported today. The XGecu T48 and PICkit 2 and 3 are planned next. A home-made programmer is also being studied: open hardware, based on an RP2350B, with adapters you build yourself, for example to read retro console cartridges. None of this is coded or built yet, and there is no date. If you own another programmer, tell us which one in the [Discussions](https://github.com/FeBeSoft/graveocraft/discussions) or [Issues](https://github.com/FeBeSoft/graveocraft/issues). Chip tests, ideas, translations and code are welcome too.*

## Compiler / Build

Il faut [Rust](https://rustup.rs) et, sous Windows, les outils C++ de Visual Studio.

```powershell
cd rust
.\tools\dist.ps1     # assemble GraveoCraft.exe, le pilote et la bibliothèque dans ..\dist
```

L'[organisation du code](docs/organisation-du-code.md) explique aussi comment un programmateur s'ajoute sous forme de DLL.

## Liens / Links

- Site : [graveocraft.fe-be.fr](https://graveocraft.fe-be.fr)
- Contact : graveocraft@fe-be.fr
- Soutien / Support : [Patreon FeBeSoft](https://www.patreon.com/c/FeBeSoft) (le logiciel est et restera gratuit / the software is and will remain free)

## Licence / License

GravéoCraft est sous GPL-3.0 ou ultérieure (fichier [LICENSE](LICENSE)). Les polices Inter et JetBrains Mono sont sous SIL Open Font License 1.1.

TOP853 et TopWin6 appartiennent à leurs propriétaires. GravéoCraft est un projet indépendant ; le protocole a été relevé en observant les échanges USB, à des fins d'interopérabilité.

## Remerciements / Credits

Merci à tous ceux dont le travail a rendu GravéoCraft possible / Thanks to everyone whose work made GravéoCraft possible:

- [Toprammer](https://github.com/mbuesch/toprammer) (Michael Büsch), qui a ouvert la voie pour la famille TOP
- [minipro](https://gitlab.com/DavidGriffith/minipro) et [IMSProg](https://github.com/bigbigmdm/IMSProg), pour leurs idées d'interface et d'architecture
- les équipes de Rust, de [Tauri](https://github.com/tauri-apps/tauri) et de [serialport-rs](https://github.com/serialport/serialport-rs)
- la communauté RC2014 et les passionnés d'informatique rétro
- primrosebank.net, qui conserve la documentation du TOP853 et de TopWin6

---

<p align="center">Un projet <a href="https://fe-be.fr">FeBe</a> - logiciels libres pour makers</p>
