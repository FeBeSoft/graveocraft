// Essai des traductions (ui/js/i18n.js), sans l'application :  node tools/essai_langues.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const UI = new URL('../app-tauri/ui/', import.meta.url), src = readFileSync(new URL('js/i18n.js', UI), 'utf8');

/** Charge i18n.js comme la page, avec la langue `code` et les fichiers ajoutés `plus`. */
async function langue(code, plus = {}) {
  const window = { GC_ABOUT: { license: 'fr' }, __TAURI__: { core: { invoke: async c => { assert.equal(c, 'languages'); return plus; } } } };
  const document = { title: '', documentElement: {}, body: { nodeType: 0 } };
  class MutationObserver { observe() {} }
  const fetch = async f => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(f, UI), 'utf8')) });
  new Function('window', 'document', 'localStorage', 'fetch', 'MutationObserver', 'console', src)(window, document, { getItem: () => code }, fetch, MutationObserver, { warn: (...a) => { throw new Error(a.join(' ')); } });
  await window.GC_I18N.ready; return window;
}
const CAS = [
  ['→ 0E 11 00 00 07 07 … (128 o)   (demande version + 63 lectures de remplissage)', '→ 0E 11 00 00 07 07 … (128 B)   (version request + 63 padding reads)'],
  ['→ 0E 15 24 00   (VCC)', '→ 0E 15 24 00   (VCC)'],
  ['→ 0E 14 00 00   (VPP coupé)', '→ 0E 14 00 00   (VPP off)'],
  ['→ 09 1A 00 00 … (64 o)', '→ 09 1A 00 00 … (64 B)'],
  ["Programmation : pas de contact sur la broche 5, 6 : opération arrêtée, nettoie les broches et replace la puce", 'Programming: no contact on pin 5, 6: operation stopped, clean the pins and reseat the chip'],
  ["Effacement : impulsion envoyée, mais la relecture a échoué, recommence (pas de contact sur la broche 16 (ZIF 25) : opération arrêtée, nettoie les broches et replace la puce)", 'Erasing: pulse sent, but reading back failed, try again (no contact on pin 16 (ZIF 25): operation stopped, clean the pins and reseat the chip)'],
  ["Programmation : la puce n'est pas vierge (0x0000 contient 12, FF demandé) : efface-la aux UV. Rien n'a été écrit", 'Programming: the chip is not blank (0x0000 holds 12, FF requested): erase it with UV light. Nothing was written'],
  ["Connexion : aucun programmateur détecté : vérifie qu'il est branché", 'Connection: no programmer detected: check that it is plugged in'],
  ['Vérification OK : identique octet pour octet (somme 16 bits 081D)', 'Verification OK: identical byte for byte (16-bit sum 081D)'],
  ['66,2 s · identique octet pour octet · somme 16 bits 081D', '66,2 s · identical byte for byte · 16-bit sum 081D'],
  ['Fichier a.bin chargé : 512 octets, complété par FF - somme 16 bits 081D', 'File a.bin loaded: 512 bytes, padded with FF - 16-bit sum 081D'],
  ['Fichier a.bin chargé : 512 octets, tronqué à 256 - somme 16 bits 081D', 'File a.bin loaded: 512 bytes, truncated to 256 - 16-bit sum 081D'],
  ['Image a.gci chargée : SST SST39SF010, 131072 octets, enregistrée le 26/12/2026 18:15:00 avec TOP853 - CRC32 incorrect : fichier abîmé ?', 'Image a.gci loaded: SST SST39SF010, 131072 bytes, saved on 26/12/2026 18:15:00 with TOP853 - wrong CRC32: damaged file?'],
  ['Projet enregistré : C:\\a.gcp (données du tampon incluses, pas de fichier source)', 'Project saved: C:\\a.gcp (buffer data included, no source file)'],
  ['Annulé : remplissage du tampon avec FF', 'Undone: buffer fill with FF'], ['Rien à rétablir', 'Nothing to redo'],
  ['Reprogrammer les 3 octets différents', 'Reprogram the 3 differing bytes'], ["Reprogrammer l'octet différent", 'Reprogram the differing byte'],
  ['Copier la sélection (12 o) en hexadécimal', 'Copy the selection (12 B) as hexadecimal'], ["Copier l'octet 0x0010 en hexadécimal", 'Copy byte 0x0010 as hexadecimal'],
  ['Aucun pilote trouvé : place gc_driver_<modèle>.dll dans drivers\\<modèle>\\ à côté de GraveoCraft.exe.', 'No driver found: put gc_driver_<modèle>.dll in drivers\\<modèle>\\ next to GraveoCraft.exe.'],
  ['v0.1.0 bêta 20261227', 'v0.1.0 beta 20261227'], ['Port COM5 ouvert', 'Port COM5 opened'], ['128 blocs de 1024 octets écrits et relus', '128 blocks of 1024 bytes written and read back'],
  ['Tampon enregistré : C:\\Users\\a\\b.gci', 'Buffer saved: C:\\Users\\a\\b.gci'], ['SST39SF010', 'SST39SF010'],
  ['pas de contact sur la broche 7 (ZIF 13) : nettoie les broches, replace la puce et recommence', 'no contact on pin 7 (ZIF 13): clean the pins, reseat the chip and try again'],
  ['Lecture non fiable : pas de contact sur la broche 7 (ZIF 13)', 'Unreliable read: no contact on pin 7 (ZIF 13)'],
  ['0,9 s · première à 0x0010 · lu 00, attendu FF · pas de contact sur la broche 7 (ZIF 13)', '0,9 s · first at 0x0010 · read 00, expected FF · no contact on pin 7 (ZIF 13)'],
];
const essais = {
  async 'anglais : textes assemblés par le code'() { const w = await langue('en'); for (const [fr, en] of CAS) assert.equal(w.GC_I18N.t(fr), en); },
  async 'français : rien ne change'() { const w = await langue('fr'); for (const [fr] of CAS) assert.equal(w.GC_I18N.t(fr), fr); assert.deepEqual(w.GC_I18N.langs, [['fr', 'Français'], ['en', 'English']]); },
  async 'langue ajoutée : elle passe avant, l\'anglais complète'() { const w = await langue('de', { de: { name: 'Deutsch', strings: { Lire: 'Lesen' }, patterns: { 'Port {0} ouvert': 'Port {0} offen' } } }), t = w.GC_I18N.t;
    assert.deepEqual(w.GC_I18N.langs.at(-1), ['de', 'Deutsch']); assert.equal(t('Lire'), 'Lesen'); assert.equal(t('Port COM5 ouvert'), 'Port COM5 offen'); assert.equal(t('Vérifier'), 'Verify'); assert.equal(w.GC_ABOUT.license, 'GPL-3.0 or later'); assert(w.GC_I18N.help.options); },
  async 'langue choisie puis supprimée du disque : anglais'() { const w = await langue('de'); assert.equal(w.GC_I18N.t('Lire'), 'Read'); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { await f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
