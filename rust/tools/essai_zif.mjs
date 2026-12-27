// Essai du dessin du support ZIF, levier en bas ou en haut, sans l'appli :  node tools\essai_zif.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../app-tauri/ui/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const i = src.indexOf('const PITCH ='), code = src.slice(i, src.indexOf('/** Placement prouvé', i));
const { zifCols, icTop, chipPin, PITCH, ZIF_TOP, ZIF_END } = new Function(code + '\nreturn { zifCols, icTop, chipPin, PITCH, ZIF_TOP, ZIF_END };')();
const essais = {
  'levier en haut : 1 en haut à gauche, 40 en face'() { const [g, d] = zifCols(true); assert.deepEqual([g[0], g[19], d[0], d[19]], [1, 20, 40, 21]); },
  'levier en bas : demi-tour exact, 1 en bas à droite, 40 en face'() {
    const [g, d] = zifCols(false), [g2, d2] = zifCols(true);
    assert.deepEqual([g[0], g[19], d[0], d[19]], [21, 40, 20, 1]); assert.deepEqual(g, [...d2].reverse()); assert.deepEqual(d, [...g2].reverse());
  },
  'le boîtier couvre juste les broches occupées, dans les deux sens'() {
    for (const top of [true, false]) for (const [pins, p1] of [[8, 17], [20, 11], [24, 9], [28, 7], [32, 5], [40, 1]]) {
      const [g, d] = zifCols(top), l = c => c.flatMap((z, r) => chipPin(z, pins, p1) ? [r] : []);
      assert.deepEqual(l(g), l(d)); assert.equal(l(g).length, pins / 2);
      assert.equal(icTop(pins, p1, top), (top ? ZIF_TOP : ZIF_END) + l(g)[0] * PITCH - 4, `DIP-${pins}, levier en ${top ? 'haut' : 'bas'}`);
    }
  },
  'levier en bas par défaut, réglable'() { assert.match(src, /app: \{[^\n]*leverTop: false/); assert.match(src, /tog\('leverTop'/); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
