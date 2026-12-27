/* GravéoCraft : textes propres au logiciel pour la page « À propos ».
   La bio, la photo, les liens FeBe et la déclaration RGPD viennent de js/commun.js,
   fabriqué à la compilation par src-tauri/build.rs. */
window.GC_ABOUT = {
  nom: 'GravéoCraft',
  author: 'Emmanuel Firre',
  copyright: '© 2026 Emmanuel Firre',
  license: 'GPL-3.0 ou ultérieure',
  site: 'https://graveocraft.fe-be.fr/',
  contact: 'graveocraft@fe-be.fr',
  contactFebe: 'contact@fe-be.fr',
  github: 'https://github.com/FeBeSoft/graveocraft',
  // vérification des mises à jour : vide tant que le site n'a pas de version.json, rien n'est alors vérifié ni proposé dans les options
  updateUrl: '',

  accroche: 'Un programmateur universel libre pour Windows 11, à commencer par le TOP853',

  presentation: `GravéoCraft lit, programme et vérifie les puces placées dans un programmateur universel. Il redonne vie au TOP853, dont le logiciel d'origine ne fonctionne plus sous Windows 11.

L'interface est séparée des programmateurs : chaque modèle est un pilote à part (une DLL), qui apporte sa liste de puces et ses routines.

GravéoCraft programme des EEPROM série (24Cxx, 93C66), des EPROM, des mémoires Flash et EEPROM parallèles et l'AT89C2051, et il teste des SRAM. Dans la liste, « Validée » désigne une puce essayée sur le matériel, « Même famille » une puce prise en charge mais pas encore essayée, et « À venir » une puce pas encore programmable.

Avant d'écrire dans une puce, prenez l'habitude de la lire et d'enregistrer son contenu.`,

  origine: "GravéoCraft est né de là : redonner vie à un programmateur TOP853 sous Windows 11, quand TopWin6 ne pouvait plus charger son pilote.",

  rights: `Ce programme est un logiciel libre : vous pouvez le redistribuer et/ou le modifier selon les termes de la Licence publique générale GNU (GPL) publiée par la Free Software Foundation, version 3 de la licence ou (à votre choix) toute version ultérieure.

Ce programme est distribué dans l'espoir qu'il sera utile, mais SANS AUCUNE GARANTIE, sans même la garantie implicite de QUALITÉ MARCHANDE ou d'ADÉQUATION À UN USAGE PARTICULIER. Le texte complet de la licence est dans le fichier LICENSE fourni avec le programme.

En pratique, la GPL-3 impose à toute personne qui redistribue GravéoCraft, modifié ou non :
- de conserver les mentions de droits d'auteur (donc le nom de l'auteur) et la licence ;
- de fournir le code source, y compris de ses modifications, sous la même licence ;
- d'indiquer clairement qu'une version a été modifiée.

Marques : TOP853 et TopWin6 appartiennent à leurs propriétaires respectifs. GravéoCraft n'est ni affilié à Topwin ni approuvé par lui ; le protocole du TOP853 a été relevé par observation des échanges USB, à des fins d'interopérabilité.

Composants tiers (licences compatibles avec la GPL-3) :
- Tauri, serde, serde_json, ureq, rfd, base64 : MIT ou Apache-2.0
- serialport : MPL-2.0
- libloading : ISC
- galette (pose des fusibles des GAL) : MIT, © 2019 Simon Frankau
- polices Inter et JetBrains Mono : SIL Open Font License 1.1 (fichier LICENCE-polices-OFL.txt)`,

  // GravéoCraft peut envoyer un rapport : phrase de la déclaration commune à compléter, ici seulement
  rgpdSauf: ["Rien n'est transmis à FeBe ni à un tiers.", "Rien n'est transmis à FeBe ni à un tiers, sauf si vous l'envoyez vous-même."],

  // paragraphe propre à GravéoCraft, affiché après la déclaration commune
  rgpd: `GravéoCraft en particulier : il dialogue avec le programmateur uniquement par l'USB de votre ordinateur. Les contenus des puces, les projets et les réglages restent sur votre ordinateur.

Une seule fonction transmet quelque chose à FeBe, et seulement avec votre accord : le rapport de programmation. Après une puce pas encore testée, GravéoCraft le propose (puce, résultat, versions du logiciel, du programmateur et de Windows, lignes du journal, et le marquage ou la remarque que vous avez saisis). Vous pouvez y ajouter un nom ou un pseudo, si vous voulez être cité dans les remerciements de GravéoCraft, qui sont publics. Il ne sert qu'à cela, et il suffit d'écrire à graveocraft@fe-be.fr pour le faire retirer. Il s'affiche en entier, sans le contenu de la puce ni vos dossiers. Rien n'est envoyé automatiquement. Si vous cliquez sur Envoyer, ce rapport est transmis à FeBe par le site graveocraft.fe-be.fr, qui l'envoie par e-mail à l'auteur. Votre adresse IP n'est pas dans cet e-mail : le site en garde seulement une empreinte, renouvelée chaque jour, pour limiter les envois abusifs, et l'hébergeur (IONOS) la note dans ses journaux, comme pour toute visite. Vous pouvez aussi envoyer le rapport vous-même par e-mail. Votre adresse e-mail sert alors seulement à vous répondre. GravéoCraft retient, sur votre ordinateur, les puces dont le rapport a été envoyé et celles que vous avez choisi d'ignorer, pour ne plus le proposer. La proposition se désactive et cette liste s'efface dans Options > Opérations > Rapport.

GravéoCraft ne vérifie pas les mises à jour : cette version ne se connecte jamais à internet sans un clic de votre part.

La recherche d'une datasheet en ligne et les liens ne s'ouvrent que sur votre clic, dans votre navigateur.`,

  // titre, bibliothèque de Cargo.lock (pour la version) ou '', rôle, adresse
  sources: [
    ['TopWin6 et device853.lst', '', "Liste des puces et captures USB du protocole (logiciel d'origine du TOP853)", 'http://www.primrosebank.net/computers/maint/tools/top853.htm'],
    ['Manuel TopWin6', '', "Notice d'utilisation (PDF)", 'http://www.primrosebank.net/computers/maint/tools/documents/TopWin6Manual_e.pdf'],
    ['Manuel TOP2005 / TopWin', '', 'Notice de la gamme TOP (PDF)', 'https://www.mantech.co.za/Datasheets/Products/TOP2005.pdf'],
    ['Toprammer', '', 'Pilote libre des programmateurs TOP2049 (Michael Büsch)', 'https://bues.ch/h/toprammer'],
    ['minipro', '', 'Pilote libre des programmateurs TL866 / T48', 'https://gitlab.com/DavidGriffith/minipro'],
    ['IMSProg', '', 'Logiciel libre de programmation de mémoires série', 'https://github.com/bigbigmdm/IMSProg'],
    ['Microchip 24XX65', '', "Datasheet de l'EEPROM I²C 24C65", 'https://www.microchip.com/en-us/product/24LC65'],
    ['Tauri', 'tauri', "Cadre de l'application de bureau", 'https://tauri.app/'],
    ['serialport-rs', 'serialport', 'Accès au port COM du TOP853', 'https://github.com/serialport/serialport-rs'],
    ['libloading', 'libloading', 'Chargement des pilotes (DLL)', 'https://github.com/nagisa/rust_libloading'],
    ['galette', '', 'Pose des fusibles des GAL (Simon Frankau)', 'https://github.com/simon-frankau/galette'],
    ['Inter', '', "Police de l'interface", 'https://rsms.me/inter/'],
    ['JetBrains Mono', '', 'Police du tampon hexadécimal', 'https://www.jetbrains.com/lp/mono/'],
    ['Rust', '', 'Langage du moteur et des pilotes', 'https://www.rust-lang.org/'],
  ],

  thanks: `Merci à Michael Büsch, l'auteur de Toprammer, qui a ouvert la voie pour la famille TOP, et aux auteurs de minipro et d'IMSProg pour leurs idées d'interface et d'architecture.

Merci aux équipes de Rust, de Tauri et de serialport, à Simon Frankau pour galette, à la communauté RC2014 et aux passionnés d'informatique rétro qui documentent encore ces composants, ainsi qu'à primrosebank.net, qui conserve la documentation du TOP853 et de TopWin6.

Et merci à vous d'utiliser GravéoCraft : vos retours (onglet Contact) aident à valider de nouvelles puces.`,

  maj: "Rien n'est vérifié automatiquement. Les nouvelles versions seront annoncées sur le site et sur GitHub. Pour mettre à jour, fermez GravéoCraft et remplacez son dossier par le nouveau ; vos réglages sont conservés.",

  texteContact: "Une question, un problème, une puce essayée avec succès ? Écrivez-nous en joignant les informations de version et les dernières lignes du journal. Après la programmation d'une puce non testée, GravéoCraft vous propose un rapport tout prêt.",
};
