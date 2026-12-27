// Essai du tampon avec un seul ascenseur (calculs), sans l'appli :  node tools\essai_ascenseur.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../app-tauri/ui/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const i = src.indexOf('const LIGNE_H =');
assert.ok(i > 0, 'LIGNE_H introuvable dans app.js');
const { LIGNE_H, hautLigne, ligneHaut, lignesVues, montre } = new Function(src.slice(i, src.indexOf('/** Un seul ascenseur choisi', i)) + '\nreturn { LIGNE_H, hautLigne, ligneHaut, lignesVues, montre };')();
const essais = {
  'aller-retour entre une ligne et sa position'() { for (const n of [0, 1, 32, 4095, 32767]) assert.equal(ligneHaut(hautLigne(n)), n); },
  'les lignes dessinées couvrent la vue, sans sortir du tampon'() {
    for (const [total, h] of [[8, 600], [4096, 600], [32768, 1400]]) for (const p of [0, .3, 1]) {
      const max = Math.max(0, 33 + total * LIGNE_H + 18 - h), top = p * max, [a, b] = lignesVues(top, h, total);
      assert.ok(a >= 0 && b <= total && a < b);
      assert.ok(a === 0 || 33 + a * LIGNE_H <= top); assert.ok(b === total || 33 + b * LIGNE_H >= top + h);
      assert.ok(b - a < h / LIGNE_H + 24, 'trop de lignes dessinées');
    }
  },
  'une ligne déjà visible ne fait pas défiler'() { assert.equal(montre(hautLigne(100), 600, 110), hautLigne(100)); },
  'une ligne juste au-dessus ou en dessous défile au plus près'() {
    assert.equal(montre(hautLigne(100), 600, 99), hautLigne(99));
    const t = montre(hautLigne(100), 600, 127); assert.ok(t > hautLigne(100) && t < hautLigne(104)); assert.ok(33 + 128 * LIGNE_H <= t + 600);
  },
  'une ligne lointaine arrive au milieu'() { const t = montre(0, 600, 2000), y = 33 + 2000 * LIGNE_H - t; assert.ok(y > 200 && y < 400); },
  'deux ascenseurs par défaut, un seul au choix'() { assert.match(src, /app: \{[^\n]*oneScroll: false/); assert.match(src, /tog\('oneScroll'/); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
