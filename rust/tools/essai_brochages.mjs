// Essai des brochages et des fiches de la bibliothèque commune (library/) :  node tools/essai_brochages.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const lire = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = lire('app-tauri/ui/js/app.js'), bloc = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));
const S = { boot: { library: {} } };
const { libFind, pinoutOf } = new Function('S', bloc('const shortName =', '\nconst STATUS') + '\n' + bloc('const libFind =', '\n\n') + '\nreturn { libFind, pinoutOf };')(S);
const brochages = S.boot.library.pinouts = JSON.parse(lire('../library/pinouts.json')).pinouts, fiches = JSON.parse(lire('../library/chips.json')).chips;
const [tete, ...lignes] = lire('drivers/top853/src/devices.csv').split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split(';'));
const puces = lignes.map(l => Object.fromEntries(tete.map((k, i) => [k, l[i]]))).map(d => ({ key: d.cle, name: d.nom, pins: +d.broches, size: +d.taille, usable: d.statut !== 'a_venir' }));
const puce = cle => puces.find(c => c.key === cle), B = cle => pinoutOf(puce(cle));

const essais = {
  'expressions valides, broches complètes, alimentation et masse présentes'() {
    for (const e of [...brochages, ...fiches]) new RegExp(e.match, 'i');
    for (const p of brochages) {
      assert(p.pins.length % 2 === 0 && p.pins.length <= 40, p.label);
      assert(p.pins.some(x => /^(GND|VSS)$/.test(x)), p.label + ' sans masse'); assert(p.pins.some(x => /^(VCC|VDD)$/.test(x)), p.label + ' sans alimentation');
      const noms = p.pins.filter(x => x !== 'NC'); assert.equal(new Set(noms).size, noms.length, p.label + ' : broche en double');
    }
  },
  'chaque puce utilisable a un brochage et une fiche avec datasheet'() {
    const sans = puces.filter(c => c.usable && !pinoutOf(c)).map(c => c.key), nues = puces.filter(c => c.usable && !/^https:\/\//.test(libFind(fiches, c)?.datasheet || '')).map(c => c.key);
    assert.deepEqual(sans, [], 'sans brochage'); assert.deepEqual(nues, [], 'sans datasheet');
  },
  'mémoires parallèles : autant de lignes d\'adresse que la taille en demande'() {
    const faux = [];
    for (const c of puces) { const p = pinoutOf(c); if (!p || p.pins.length < 24 || !p.pins.includes('A10')) continue; const n = p.pins.filter(x => /^A\d+$/.test(x)).length; if (2 ** n !== c.size) faux.push(`${c.key} : ${n} lignes, ${c.size} octets`); }
    assert.deepEqual(faux, []);
  },
  'une taille après le nom ne trompe pas la recherche'() {
    assert.equal(B('Generique_24C65_8KX8').pins[6], 'NC'); assert.equal(B('G_n_rique_24C64_8KX8').pins[6], 'WP');
    assert.equal(B('STAND_62256_32Kx8').pins.length, 28);
  },
  'SRAM 512 Ko : adresses hautes aux bonnes broches'() { const p = B('STAND_628512_512Kx8').pins; assert.deepEqual([p[0], p[29], p[30], p[21], p[28], p[31]], ['A18', 'A17', 'A15', '/CE', '/WE', 'VCC']); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message.slice(0, 1500)); }
process.exitCode = rates ? 1 : 0;
