// Contrôle des calculs de l'atelier Mémoire (ui/js/memoire-calculs.js), sans l'appli :  node tools/essai_memoire.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
(0, eval)(readFileSync(new URL('../app-tauri/ui/js/memoire-calculs.js', import.meta.url), 'utf8'));
const M = globalThis.GCMemoire, titres = (a, b) => M.diagnostic(a, b, M.comparer(a, b)).map(d => d.t).join(' | ');

/** ROM d'essai : octets tirés au hasard (toujours les mêmes), un texte et une fin vierge. */
function rom(taille, graine) {
  let x = graine; const d = new Uint8Array(taille).fill(0xff);
  for (let i = 0; i < taille * 0.9; i++) { x = Math.imul(x, 1103515245) + 12345 >>> 0; d[i] = x >>> 16; }
  d.set(new TextEncoder().encode('COPYRIGHT ATELIER MEMOIRE'), 0x100); return d;
}
const a = rom(32768, 1), change = (d, ...l) => { const o = d.slice(); for (const [i, f] of l) o[i] = f(o[i]); return o; };

const essais = {
  'comparer : octets, zones et tailles'() {
    const b = change(a, [10, v => v ^ 1], [20, v => v ^ 1], [5000, v => v ^ 0x81]), r = M.comparer(a, b);
    assert.deepEqual(r.diffs, [10, 20, 5000]); assert.deepEqual(r.zones, [{ debut: 10, fin: 20, nb: 2 }, { debut: 5000, fin: 5000, nb: 1 }]);
    assert.equal(M.comparer(a, a).diffs.length, 0); assert.equal(titres(a, a), '');
    const c = M.comparer(a, a.slice(0, 100)); assert.deepEqual([c.n, c.reste, c.diffs.length], [100, 32668, 0]);
    assert.deepEqual(M.comparer(a, new Uint8Array(0)).n, 0);
  },
  'diagnostic : bit, adresse, ordre, version'() {
    assert.match(titres(a, change(a, ...[3, 900, 7000, 20000].map(i => [i, v => v ^ 0x20]))), /Toujours le bit D5/);
    const colle0 = a.map((_, i) => a[i & ~512]), colle1 = a.map((_, i) => a[i | 16384]);
    assert.match(titres(a, colle0), /A9 bloquée à 0/); assert.match(titres(a, colle1), /A14 bloquée à 1/); assert.match(titres(colle0, a), /A9 bloquée à 0/);
    assert.match(M.diagnostic(colle0, a, M.comparer(colle0, a))[0].d, /La lecture A répète/);
    assert.match(titres(a, M.permuter(a)), /permutés/); assert.match(titres(a, rom(32768, 7)), /sans rapport/);
    assert.match(titres(a, change(a, ...Array.from({ length: 40 }, (_, k) => [4000 + k, v => v ^ (k + 1)]))), /zone bien délimitée/);
  },
  'séparer puis recombiner rend le fichier'() {
    for (const n of [2, 4]) assert.deepEqual(M.recombiner(M.decouper(a, n)), a);
    assert.deepEqual(M.decouper(Uint8Array.of(0, 1, 2, 3, 4), 2).map(p => [...p]), [[0, 2, 4], [1, 3]]);
    const [p, i] = M.decouper(a, 2); assert.deepEqual(M.recombiner([i, p]), M.permuter(a)); assert.equal(M.passage(a), 0x100); assert.equal(M.passage(new Uint8Array(64)), -1);
  },
  'grosse puce : emplacements, répétition, adresses hautes'() {
    const p = rom(16384, 3), r = M.regrouper(262144, 65536, [a, null, p], true); assert.deepEqual(r.err, []);
    assert.deepEqual(r.image.slice(32768, 65536), a); for (let k = 0; k < 4; k++) assert.deepEqual(r.image.slice(131072 + k * 16384, 131072 + (k + 1) * 16384), p);
    assert(r.image.slice(65536, 131072).every(v => v === 255)); assert(M.regrouper(262144, 65536, [a], false).image.slice(32768).every(v => v === 255));
    assert.deepEqual(M.regrouper(262144, 16384, [p, a], true).err, [1]);
    assert.deepEqual(M.lignes(524288, 65536, 5), [{ ligne: 'A16', niveau: 1 }, { ligne: 'A17', niveau: 0 }, { ligne: 'A18', niveau: 1 }]);
  },
};
for (const [nom, f] of Object.entries(essais)) { f(); console.log('ok  ' + nom); }
