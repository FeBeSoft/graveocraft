// Essai du rapport PDF d'une GAL (ui/js/rapport-gal.js), sans programmateur :  node tools/essai_rapport_gal.mjs [dossier où garder les PDF]
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const window = {};
new Function('window', readFileSync(new URL('../app-tauri/ui/js/rapport-gal.js', import.meta.url), 'utf8'))(window);
const R = window.GCRapportGal;

/** GAL inventée : `e` entrées à partir de la broche 2, `s` sorties à partir de la 12. */
function gal(e, s, plus = {}) {
  const signaux = [...Array(e).keys()].map(i => ({ nom: `E${i + 2}`, b: i + 2, bas: false, vu: true })).concat([...Array(s).keys()].map(i => ({ nom: `S${i + 12}`, b: i + 12, bas: i % 2 === 0, vu: false })));
  const lignes = [...Array(2 ** e).keys()].map(k => [k.toString(2).padStart(e, '0'), [...Array(s).keys()].map(i => k >> i % e & 1).join('')]);
  return { puce: 'ATF16V8B', fichier: 'essai (1).lgl', app: 'v0.1.1 bêta', date: '27/12/2026 19:30:00', somme: '6812', mode: 'simple', boitier: { n: 20, vcc: 20, gnd: 10 }, signaux, horloge: 0, oe: 0,
    sorties: signaux.slice(e).map((x, i) => ({ s: e + i, b: x.b, reg: false })), texte: 'puce ATF16V8B\n\n# équations \\ essai (à vérifier)\nS12 = E2 et non E3\n    ou E4\n',
    tables: [{ entrees: [...Array(e).keys()], sorties: [...Array(s).keys()].map(i => e + i), lignes, total: lignes.length, groupee: false, trop: false }],
    analyse: { date: '27/12/2026 19:29:00', mesures: '17 120', duree: '2,6', programmateur: 'TOP853, top853 ver6.00', etats: 0, possibles: 0, somme: '6812' }, ...plus };
}
const lit = o => Buffer.from(o).toString('latin1');
/** Structure du fichier : chaque adresse de la table des renvois tombe sur son objet, et les longueurs sont justes. */
function controle(o) {
  const t = lit(o), x = +/startxref\n(\d+)\n%%EOF\n$/.exec(t)[1]; assert(t.startsWith('%PDF-1.4') && t.slice(x).startsWith('xref'));
  const de = [...t.slice(x).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => +m[1]); de.forEach((p, i) => assert(t.slice(p).startsWith(`${i + 1} 0 obj\n`), `objet ${i + 1}`));
  for (const m of t.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) assert(t.slice(m.index + m[0].length + +m[1]).startsWith('\nendstream'));
  return { t, pages: [...t.matchAll(/\/Type \/Page /g)].length };
}
const dit = (t, s) => t.includes(`(${s.replace(/[\\()]/g, '\\$&')}) Tj`);
const essais = {
  'une petite GAL : fichier bien formé, accents et parenthèses à leur place'() {
    const { t } = controle(R.rapport(gal(4, 7)));
    for (const s of ["Rapport d'analyse d'une GAL", 'Table de vérité', 'essai (1).lgl', '# équations \\ essai (à vérifier)', '/S12', '    ou E4', 'entrée', 'masse', "identiques à celles de l'analyse"]) assert(dit(t, s), s);
  },
  'table longue : toutes les lignes, en-tête répété sur chaque page'() {
    const { t, pages } = controle(R.rapport(gal(8, 8))); assert(pages >= 5); assert(dit(t, 'FF') && dit(t, '80'));
    assert.equal([...t.matchAll(/\(Hexa\) Tj/g)].length, t.split('(Hexa) Tj').length - 1); assert(t.split('(Hexa) Tj').length - 1 >= 4);
  },
  'équations changées après l\'analyse, ou écrites à la main'() {
    assert(dit(lit(R.rapport(gal(2, 1, { somme: '1234' }))), "modifiées depuis l'analyse"));
    const t = lit(R.rapport(gal(2, 1, { analyse: null }))); assert(dit(t, "Rapport sur les équations d'une GAL") && !t.includes('Ce que vaut'));
  },
  'noms longs, lettres inconnues du PDF, ligne sans espace : rien ne plante'() {
    const d = gal(8, 8); d.signaux.forEach(s => { s.nom = 'SÉLECTION_MÉMOIRE_' + s.b; }); d.signaux[0].nom = 'Ω_œuvre'; d.texte = 'X'.repeat(900) + '\n' + '# Ω\n'.repeat(200);
    const { t } = controle(R.rapport(d)); assert(dit(t, '# ?')); assert(t.includes('?_\x9cuvre'));
  },
  'traduction : tous les textes passent par elle'() { const vus = []; R.rapport(gal(2, 2), s => { vus.push(s); return s.toUpperCase(); }); assert(vus.includes('Brochage') && vus.includes('Table de vérité')); },
  'nom de fichier'() { assert.equal(R.fichier('ATF16V8B', new Date(2026, 11, 27, 19, 5)), 'rapport_ATF16V8B_20261227_1905.pdf'); },
};
let faux = 0;
for (const [n, f] of Object.entries(essais)) { try { f(); console.log('ok  ', n); } catch (e) { faux++; console.log('RATÉ', n, '\n    ', e.message); } }
if (process.argv[2]) { writeFileSync(process.argv[2] + '/gal-4.pdf', R.rapport(gal(4, 7))); writeFileSync(process.argv[2] + '/gal-8.pdf', R.rapport(gal(8, 8))); }
process.exit(faux ? 1 : 0);
