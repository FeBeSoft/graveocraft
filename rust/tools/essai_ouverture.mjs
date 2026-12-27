// Essai de la fenêtre d'ouverture et d'enregistrement (openWith, saveOut, ui/js/app.js) sans l'appli :  node tools\essai_ouverture.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../app-tauri/ui/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const i = src.indexOf('const FILE_CLOSE ='), code = src.slice(i, src.indexOf('\nfunction updateButtons()', i));
assert(i > 0, 'fenêtre de fichier absente');

/** Fausse page : `lire` joue la commande demandée ; `avance` fait passer le temps (ms). */
function monde(lire) {
  const els = {}, ecoute = {}, mins = new Map(), m = { log: [], jauge: [] }; let n = 0;
  const $ = id => els[id] ??= { style: {}, textContent: '', className: '', c: new Set(), get classList() { const c = this.c; return { contains: x => c.has(x), add: x => c.add(x), toggle: (x, v) => { v ? c.add(x) : c.delete(x); }, remove: (...x) => x.forEach(k => c.delete(k)) }; } };
  const S = m.S = { settings: { openDir: '' } }; m.sauve = 0;
  const invoke = async (cmd, args) => (m.args = args, lire)((path, done) => ecoute[cmd === 'open_file' ? 'gc-open' : 'gc-save']({ payload: { path, done } }), m);
  m.fermer = () => $('wSave').c.delete('open');
  const f = new Function('$', 'invoke', 'listen', 'openWnd', 'closeWnd', 'log', 'tr', 'OPEN_FILTERS', 'SAVE_LABELS', 'setInterval', 'clearInterval', 'stepSpans', 'S', 'saveSettings', code + '\nreturn { openWith, saveOut };')(
    $, invoke, (k, g) => { ecoute[k] = g; }, id => $(id).c.add('open'), id => $(id).c.delete('open'), (k, t) => m.log.push([k, t]), x => x, [], {}, (g, ms) => { mins.set(++n, { g, ms, reste: ms }); return n; }, k => mins.delete(k), l => l.map(([s, t]) => `<span>${{ done: '✓', fail: '✕', now: '●' }[s] || '○'} ${t}</span>`).join(''), S, () => m.sauve++);
  Object.assign(m, f); m.t = id => $(id).textContent; m.ouverte = () => $('wSave').c.has('open'); m.minuteries = () => mins.size; m.attente = () => $('wSave').c.has('prep'); m.coches = () => ($('savSteps').innerHTML || '').replace(/<[^>]+>/g, '');
  m.avance = duree => { for (let t = 0; t < duree; t += 20) { for (const [k, x] of [...mins]) if (mins.has(k) && (x.reste -= 20) <= 0) { x.reste = x.ms; x.g(); } if (m.ouverte()) m.jauge.push(parseInt(m.t('savPct'))); } };
  return m;
}
const F = { name: 'a.bin', path: 'C:/a.bin', bytes: [1, 2, 3] };
const lu = async pas => { pas(F.path, 0); pas(F.path, 0.5); pas(F.path, 1); return F; };
/** La jauge a avancé par petits pas de 0 à 100, puis la fenêtre s'est fermée seule après 5 s. */
function finit(m, titre, fin) {
  assert(m.ouverte()); assert.equal(m.t('savTitle'), titre); assert.equal(m.t('savPct'), '0%'); assert.notEqual(m.t('savState'), fin);
  assert(!m.attente()); assert.match(m.coches(), /● (Lecture|Écriture)/);
  m.avance(300); assert(m.jauge.at(-1) > 30 && m.jauge.at(-1) < 70, 'à mi-temps : ' + m.jauge.at(-1)); assert.notEqual(m.t('savState'), fin);
  m.avance(400); assert.equal(m.t('savPct'), '100%'); assert(!/[●○]/.test(m.coches())); assert.equal(m.t('savState'), fin); assert.equal(m.t('savClose'), 'Fermer (5 s)');
  assert(m.jauge.every((v, k) => !k || (v >= m.jauge[k - 1] && v - m.jauge[k - 1] <= 5)), 'la jauge saute');
  m.avance(4000); assert(m.ouverte()); assert.equal(m.t('savClose'), 'Fermer (1 s)'); m.avance(1100); assert(!m.ouverte()); assert.equal(m.minuteries(), 0);
}
const essais = {
  async 'ouverture : la jauge avance, puis fermeture seule après 5 s'() {
    const m = monde(lu); let recu; assert.equal(await m.openWith('t', (f, b) => { recu = [...b]; }), F); assert.deepEqual(recu, F.bytes); finit(m, 'Ouverture', 'Fichier ouvert');
  },
  async 'enregistrement : pareil, avec ou sans choix du fichier'() {
    for (const [cmd, args] of [['save_file', { name: 'a', bytes: [1] }], ['write_file', { path: F.path, bytes: [1] }]]) { const m = monde(async pas => { await lu(pas); return F.path; }); assert.equal(await m.saveOut(cmd, args), F.path); finit(m, 'Enregistrement', 'Fichier enregistré'); }
  },
  async 'travail lent : fenêtre dès le début, jauge jamais en avance'() {
    const m = monde(async (pas, m) => { pas(F.path, 0); assert(m.ouverte()); m.avance(3000); assert.equal(m.t('savPct'), '0%'); pas(F.path, 0.5); m.avance(3000); assert.equal(m.t('savPct'), '50%'); pas(F.path, 1); return F; });
    await m.openWith('t', () => {}); m.avance(1000); assert.equal(m.t('savState'), 'Fichier ouvert');
  },
  async 'pendant le choix du fichier : jauge animée, pas de 0 %, étape en cours'() {
    for (const f of [m => m.openWith('t', () => {}), m => m.saveOut('save_file', { bytes: [1] })]) {
      let vu; const m = monde(async (pas, m) => { vu = [m.ouverte(), m.t('savState'), m.t('savPct'), m.attente(), m.coches().startsWith('● Choix')]; await lu(pas); return F; }); await f(m); assert.deepEqual(vu, [true, 'Choix du fichier…', '', true, true]);
    }
  },
  async 'dernier dossier repris à l’ouverture suivante, gardé si on annule'() {
    const F2 = { name: 'b.bin', path: 'D:\\roms\\msx\\b.bin', bytes: [1] }; let rep = F2; const m = monde(async () => rep);
    await m.openWith('t', () => {}); assert.equal(m.args.dir, null); assert.equal(m.S.settings.openDir, 'D:\\roms\\msx\\'); assert.equal(m.sauve, 1);
    rep = null; await m.openWith('t', () => {}); assert.equal(m.args.dir, 'D:\\roms\\msx\\'); assert.equal(m.S.settings.openDir, 'D:\\roms\\msx\\'); assert.equal(m.sauve, 1);
  },
  async 'choix annulé : aucune fenêtre'() { const m = monde(async () => null); assert.equal(await m.openWith('t', () => assert.fail()), null); assert.equal(await m.saveOut('save_file', { bytes: [] }), null); m.avance(2000); assert(!m.ouverte()); },
  async 'fermée pendant la jauge : elle ne revient pas'() { const m = monde(lu); await m.openWith('t', () => {}); m.avance(200); m.fermer(); m.avance(3000); assert(!m.ouverte()); assert.equal(m.minuteries(), 0); },
  async 'fichier refusé : la fenêtre reste avec le motif'() { const m = monde(lu); assert.equal(await m.openWith('t', () => 'Projet illisible'), null); m.avance(9000); assert(m.ouverte()); assert.equal(m.t('savPath'), 'Projet illisible'); assert.equal(m.t('savClose'), 'Fermer'); },
  async 'lecture ratée ou contenu cassé : motif affiché et noté au journal'() {
    for (const m of [monde(async () => { throw 'C:/a.bin : accès refusé'; }), monde(lu)]) { assert.equal(await m.openWith('t', () => { throw new Error('ligne 3'); }), null); m.avance(9000); assert(m.ouverte()); assert.equal(m.t('savState'), "Échec de l'ouverture"); assert.equal(m.log[0][0], 'err'); assert.equal(m.log[0][1], m.t('savPath')); }
  },
  async 'deux fichiers de suite : la seconde fenêtre repart de zéro'() { const m = monde(lu); await m.openWith('t', () => {}); m.avance(500); await m.openWith('t', () => {}); m.jauge = []; finit(m, 'Ouverture', 'Fichier ouvert'); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { await f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
