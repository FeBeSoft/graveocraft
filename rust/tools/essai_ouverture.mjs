// Essai de la fenêtre d'ouverture (openWith, ui/js/app.js) sans l'appli :  node tools\essai_ouverture.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../app-tauri/ui/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const i = src.indexOf('const FILE_CLOSE ='), code = src.slice(i, src.indexOf('\nfunction updateButtons()', i));
assert(i > 0, 'fenêtre de fichier absente');

/** Fausse page : `lire` joue la commande open_file ; `tic` fait passer une seconde. */
function monde(lire) {
  const els = {}, ecoute = {}, m = { log: [], vus: [], tics: null };
  const $ = id => els[id] ??= { style: {}, textContent: '', className: '', c: new Set(), get classList() { const c = this.c; return { contains: x => c.has(x), add: x => c.add(x), remove: (...x) => x.forEach(k => c.delete(k)) }; } };
  const invoke = async () => lire((path, done) => { ecoute['gc-open']({ payload: { path, done } }); m.vus.push([$('savState').textContent, $('savPct').textContent]); });
  m.openWith = new Function('$', 'invoke', 'listen', 'openWnd', 'closeWnd', 'log', 'tr', 'OPEN_FILTERS', 'SAVE_LABELS', 'setInterval', 'clearInterval', code + '\nreturn openWith;')(
    $, invoke, (n, f) => { ecoute[n] = f; }, id => $(id).c.add('open'), id => $(id).c.delete('open'), (k, t) => m.log.push([k, t]), x => x, [], {}, f => { m.tics = f; return 1; }, () => { m.tics = null; });
  m.t = id => $(id).textContent; m.ouverte = () => $('wSave').c.has('open'); m.tic = () => m.tics?.();
  return m;
}
const F = { name: 'a.bin', path: 'C:/a.bin', bytes: [1, 2, 3] };
const lu = async pas => { pas(F.path, 0); pas(F.path, 0.5); pas(F.path, 1); return F; };
const essais = {
  async 'jauge, puis fermeture seule après 5 s'() {
    const m = monde(lu); let recu; assert.equal(await m.openWith('t', (f, b) => { recu = [...b]; }), F);
    assert.deepEqual(recu, F.bytes); assert.deepEqual(m.vus, [['Ouverture…', '0%'], ['Ouverture…', '50%'], ['Ouverture…', '100%']]);
    assert.equal(m.t('savTitle'), 'Ouverture'); assert.equal(m.t('savState'), 'Fichier ouvert'); assert.equal(m.t('savClose'), 'Fermer (5 s)');
    for (let k = 4; k > 0; k--) { m.tic(); assert.equal(m.t('savClose'), `Fermer (${k} s)`); }
    m.tic(); assert(!m.ouverte()); assert.equal(m.tics, null);
  },
  async 'choix annulé : aucune fenêtre'() { const m = monde(async () => null); assert.equal(await m.openWith('t', () => assert.fail()), null); assert(!m.ouverte()); },
  async 'fichier refusé : la fenêtre reste avec le motif'() { const m = monde(lu); assert.equal(await m.openWith('t', () => 'Projet illisible'), null); assert(m.ouverte()); assert.equal(m.tics, null); assert.equal(m.t('savPath'), 'Projet illisible'); assert.equal(m.t('savClose'), 'Fermer'); },
  async 'lecture ratée ou contenu cassé : motif affiché et noté au journal'() {
    for (const m of [monde(async () => { throw 'C:/a.bin : accès refusé'; }), monde(lu)]) { assert.equal(await m.openWith('t', () => { throw new Error('ligne 3'); }), null); assert(m.ouverte()); assert.equal(m.t('savState'), "Échec de l'ouverture"); assert.equal(m.log[0][0], 'err'); assert.equal(m.log[0][1], m.t('savPath')); }
  },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { await f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
