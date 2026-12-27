// Essai de la fenêtre de progression (étape de préparation, jauge) sans l'appli :  node tools\essai_progression.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../app-tauri/ui/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const i = src.indexOf('const job = {'), code = src.slice(i, src.indexOf("\nlisten('gc-progress'", i)), j = src.indexOf('async function run('), corps = src.slice(j, src.indexOf('\nconst call =', j));
assert(i > 0 && j > 0, 'fenêtre de progression absente');
function monde() {
  const els = {}, $ = id => els[id] ??= { style: {}, textContent: '', innerHTML: '', c: new Set(), get classList() { const c = this.c; return { add: x => c.add(x), toggle: (x, v) => { v ? c.add(x) : c.delete(x); }, remove: (...x) => x.forEach(k => c.delete(k)) }; } };
  const S = { busy: false }, rien = () => {};
  const f = new Function('$', 'S', 'esc', 'log', 'openWnd', 'closeWnd', 'updateButtons', 'renderAll', 'leaveEdit', 'A', 'SER', 'setInterval', 'clearInterval', 'tr',
    code + '\n' + corps + '\nreturn { run, jobProgress, stepUpdate, jobSet, tic: jobTick, avance: f => progFn(f) };')($, S, x => x, rien, rien, rien, rien, rien, async () => true, () => ({}), {}, () => 1, rien, x => x);
  const run = f.run; let faute; f.run = async (l, s, fn) => { faute = null; const r = await run(l, s, () => fn().catch(e => { if (e instanceof assert.AssertionError) faute = e; throw e; })); if (faute) throw faute; return r; };   // run() avale les erreurs
  return Object.assign(f, { t: id => $(id).textContent, attente: () => $('wJob').c.has('prep'), coches: () => $('jobSteps').innerHTML.replace(/<span class="cur">.*?<\/span>/, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|') });
}
const essais = {
  async "avant le premier bloc : étape Préparation, jauge animée, pas de 0 %"() {
    const m = monde();
    await m.run('Programmation', [['now', 'Écriture'], ['', 'Vérification']], async () => {
      m.jobProgress('Programmation', 0, 0.75); m.tic();
      assert(m.attente()); assert.equal(m.t('jobPct'), ''); assert.equal(m.t('jobState'), 'Préparation…'); assert.equal(m.coches(), '|● Préparation|○ Écriture|○ Vérification|');
      m.avance(0); assert(m.attente());
      m.avance(0.4); assert(!m.attente()); assert.equal(m.t('jobPct'), '30 %'); assert.equal(m.t('jobState'), 'Programmation…'); assert.equal(m.coches(), '|✓ Préparation|● Écriture|○ Vérification|');
      m.stepUpdate(0, 'done'); m.stepUpdate(1, 'now'); m.jobProgress('Vérification', 0.75, 1); assert(!m.attente()); assert.equal(m.t('jobPct'), '75 %'); assert.match(m.t('jobMeta'), /préparation/);
      m.avance(0.1); assert.doesNotMatch(m.t('jobMeta'), /préparation/); m.stepUpdate(1, 'done'); m.jobSet('ok', 'OK', '', 1);
    });
    assert(!m.attente()); assert.equal(m.coches(), '|✓ Préparation|✓ Écriture|✓ Vérification|');
  },
  async 'échec pendant la préparation : la croix est sur la préparation'() {
    const m = monde(); assert.equal(await m.run('Lecture', [['now', 'Lecture']], async () => { m.jobProgress('Lecture'); throw 'pas de contact'; }), false);
    assert(!m.attente()); assert.equal(m.coches(), '|✕ Préparation|○ Lecture|');
  },
  async 'échec pendant le travail : la croix est sur le travail'() {
    const m = monde(); await m.run('Lecture', [['now', 'Lecture']], async () => { m.jobProgress('Lecture'); m.avance(0.5); throw 'coupure'; }); assert.equal(m.coches(), '|✓ Préparation|✕ Lecture|');
  },
  async 'sans avancement annoncé (identification) : tout est coché à la fin'() {
    const m = monde(); await m.run('Identification', [['now', 'Recherche']], async () => { m.jobProgress('Identification'); m.stepUpdate(0, 'done'); m.jobSet('ok', 'Puce détectée', '', 1); }); assert.equal(m.coches(), '|✓ Préparation|✓ Recherche|');
  },
  async 'une seconde opération repart de la préparation'() { const m = monde(); for (let k = 0; k < 2; k++) await m.run('Lecture', [['now', 'Lecture']], async () => { m.jobProgress('Lecture'); assert(m.attente()); m.avance(1); m.stepUpdate(0, 'done'); m.jobSet('ok', 'ok', '', 1); }); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { await f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
