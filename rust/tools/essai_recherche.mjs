// Essai de la recherche de puces dans la bibliothèque (ui/js/app.js), sans l'appli :  node tools/essai_recherche.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../app-tauri/ui/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const i = src.indexOf("let level = 0, curCat"), code = src.slice(i, src.indexOf('\nconst focusSearch', i));
assert(i > 0, 'bibliothèque absente');
const puce = (cat, maker, name) => ({ key: maker + '_' + name, cat, maker, name, status: 'famille', package: 'DIP8' });
const DEV = [puce('Série', 'ATMEL', 'AT24C64'), puce('Série', 'ATMEL', 'AT24C02'), puce('Série', 'MICROCHIP', '24C64'), puce('Série', 'MICROCHIP', '24LC16'),
  puce('Série', 'XICOR', 'X24C01'), puce('Flash', 'WINBOND', 'W27C512'), puce('Flash', 'ATMEL', 'AT29C256')];
function biblio() {
  const els = {}, $ = id => els[id] ??= { value: '', innerHTML: '', style: {}, classList: { toggle() {} } };
  const S = { devices: DEV, byKey: new Map(DEV.map(c => [c.key, c])), settings: { favorites: {}, recents: {} }, drv: { id: 'x' } };
  let clic; const document = { querySelector: () => ({ addEventListener: (_, f) => { clic = f; } }) };
  new Function('$', 'S', 'document', 'esc', 'stOf', 'CAT_INFO', 'saveSettings', 'pickChip', code)($, S, document, x => x, () => ['s'], {}, () => {}, () => {});
  const noms = (p, a) => [...$(p).innerHTML.matchAll(new RegExp(`data-${a}="([^"]*)"`, 'g'))].map(m => m[1]);
  return { $, cherche: q => { $('q').value = q; $('q').oninput(); }, cats: () => noms('p0', 'cat'), marques: () => noms('p1', 'maker'), puces: p => noms(p || 'p2', 'chip'),
    va: d => clic({ target: { closest: s => s === '[data-sv]' ? (d.sv ? { dataset: d } : null) : s.startsWith('[data-cat]') ? { dataset: d } : null } }) };
}
const essais = {
  'tout app.js se charge (aucun nom déclaré deux fois)'() { new Function(src); },
  'sans recherche, tout est là'() { const b = biblio(); b.cherche(''); assert.deepEqual(b.cats(), ['Série', 'Flash']); b.va({ cat: 'Série' }); assert.equal(b.marques().length, 3); b.va({ maker: 'ATMEL' }); assert.equal(b.puces().length, 2); },
  'l\'arbre ne garde que les correspondances'() { const b = biblio(); b.cherche('24C64');
    assert.deepEqual(b.cats(), ['Série']); assert.deepEqual(b.marques(), ['ATMEL', 'MICROCHIP']); b.va({ maker: 'ATMEL' }); assert.deepEqual(b.puces(), ['ATMEL_AT24C64']); },
  'tout revient quand la recherche est vidée'() { const b = biblio(); b.cherche('24C64'); b.va({ maker: 'ATMEL' }); b.cherche(''); assert.equal(b.cats().length, 2); assert.equal(b.marques().length, 3); assert.equal(b.puces().length, 2); },
  'rien trouvé : un message, aucune puce'() { const b = biblio(); b.va({ cat: 'Série' }); b.va({ maker: 'ATMEL' }); b.cherche('zzz'); assert.equal(b.cats().length, 0); assert.match(b.$('p0').innerHTML, /Aucune puce ne correspond/); assert.equal(b.$('track').style.transform, 'translateX(0%)'); },
  'le nom d\'une marque montre ses puces'() { const b = biblio(); b.cherche('winbond'); assert.deepEqual(b.cats(), ['Flash']); assert.deepEqual(b.puces(), ['WINBOND_W27C512']); },
  'la liste et l\'arbre trouvent les mêmes puces'() { const b = biblio(); b.cherche('at'); b.va({ sv: 'list' }); assert.deepEqual(b.puces('p0'), ['ATMEL_AT24C64', 'ATMEL_AT24C02', 'ATMEL_AT29C256']); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message.replace(/\s+/g, ' ')); }
process.exitCode = rates ? 1 : 0;
