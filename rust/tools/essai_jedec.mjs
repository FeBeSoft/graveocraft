// Essai des fichiers JEDEC des GAL (ui/js/hexfile.js), sans l'appli :  node tools/essai_jedec.mjs [fichier.jed]
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const window = {};
new Function('window', readFileSync(new URL('../app-tauri/ui/js/hexfile.js', import.meta.url), 'utf8'))(window);
const G = window.GCFile, enc = t => new TextEncoder().encode(t);
const puce = (size, der) => { const d = Uint8Array.from({ length: size }, (_, i) => (i * 37 + 11) & 255); d[size - 1] = der; return d; };
const essais = {
  'écrire puis relire rend les mêmes fusibles (16V8 et 20V8)'() {
    for (const [size, fusibles, broches] of [[275, 2194, 20], [339, 2706, 24]]) {
      const d = puce(size, 2), t = G.toJed(d, 'ESSAI');
      assert(t.includes(`QP${broches}*`) && t.includes(`QF${fusibles}*`));
      assert.deepEqual(G.loadImage('a.JED', enc(t), size).data, d);
      const n = [...t.matchAll(/^L\d+ ([01]+)\*/gm)].reduce((s, m) => s + m[1].length, 0); assert.equal(n, fusibles);
      const fin = t.indexOf('\x03'), somme = [...t.slice(0, fin + 1)].reduce((s, c) => s + c.charCodeAt(0), 0) & 0xffff;
      assert(t.startsWith('\x02') && t.slice(fin + 1) === somme.toString(16).toUpperCase().padStart(4, '0'));
    }
  },
  'fusible 0 dans le bit 0, valeur par défaut F, champs inconnus ignorés'() {
    const d = G.loadImage('a.jed', enc('fait par X*\nGAL16V8*\nF1*\nL0000 0100*\nL2192 01*\n'), 275).data;
    assert.equal(d[0], 0xf2); assert.equal(d[1], 255); assert.equal(d[274], 2);
  },
  'somme de TopWin6, qui oublie la dernière ligne incomplète : acceptée'() {
    const d = puce(275, 1), t = G.toJed(d, 'X').replace(/C[0-9A-F]{4}\*/, 'C' + G.checksum(d.slice(0, 272)).toString(16).toUpperCase().padStart(4, '0') + '*');
    assert.deepEqual(G.loadImage('a.jed', enc(t), 275).data, d);
  },
  'GAL vierge et bits en trop du dernier octet'() {
    assert.deepEqual([G.blank(275)[0], G.blank(275)[274], G.blank(339)[338], G.blank(2048)[2047]], [255, 3, 3, 255]);
    assert.equal(G.loadImage('a.bin', new Uint8Array(275).fill(255), 275).data[274], 3);
  },
  'fichier d’une autre puce, abîmé ou sans fusible : refusé'() {
    const t = G.toJed(puce(339, 1), 'X');
    assert.throws(() => G.loadImage('a.jed', enc(t), 275)); assert.throws(() => G.loadImage('a.jed', enc(t.replace(/L0000 ./, m => m.slice(0, -1) + (m.at(-1) ^ 1))), 339));
    assert.throws(() => G.loadImage('a.jed', enc('bonjour'), 275)); assert.throws(() => G.loadImage('a.jed', enc(t), 2048));
  },
};
for (const [n, f] of Object.entries(essais)) { f(); console.log('ok   ' + n); }
for (const f of process.argv.slice(2)) {
  const b = readFileSync(f), size = [275, 339].find(s => { try { return G.loadImage(f, b, s); } catch { return false; } });
  assert(size, f + ' illisible'); const d = G.loadImage(f, b, size).data; assert.deepEqual(G.loadImage('b.jed', enc(G.toJed(d, 'X')), size).data, d);
  console.log('ok   ' + f.split(/[\\/]/).pop(), size, G.checksum(d).toString(16).toUpperCase());
}
