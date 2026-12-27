// Essai du contact manquant pendant une lecture (ui/js/app.js), sans programmateur :  node tools/essai_contact.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const window = {};
new Function('window', readFileSync(new URL('../app-tauri/ui/js/hexfile.js', import.meta.url), 'utf8'))(window);
const src = readFileSync(new URL('../app-tauri/ui/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const bout = (a, b) => { const i = src.indexOf(a); assert(i > 0, a + ' absent'); return src.slice(i, src.indexOf(b, i)); };
const code = bout('function driverLog(', "\nlisten('gc-log'") + '\n' + bout('function contactWarn(', '\nasync function readChip(').replace(/\/\*\*[^]*$/, '') + '\n' + bout('function finishCompare(', '\n/* =====') + '\n' + bout('const cmdRead =', '\n/** Écrit le tampon');
const ALERTE = 'Attention, pas de contact sur la broche 7 (ZIF 13) : la lecture peut être fausse';

function monde(puce, buf = puce, alerte = ALERTE) {
  const m = { vu: null, act: null, journal: [] }, S = m.S = { size: puce.length, buf: buf.slice(), chip: { name: 'X' }, cmp: null }, rien = () => {};
  const job = m.job = { steps: [] };
  const log = (k, t) => m.journal.push([k, t]);
  const run = async (l, steps, fn) => { job.steps = steps; job.contact = ''; await fn(); return true; };
  const f = new Function('S', 'job', 'log', 'run', 'readChip', 'jobSet', 'jobAction', 'stepUpdate', 'record', 'findAll', 'elapsed', 'sumStr', 'h2', 'h4', 'diffList', 'tr', 'A', 'openWnd', '$', 'renderCmp', 'GCFile', 'PAGE', 'let cFollow, cPage, di;' + code + '\nreturn { driverLog, cmdRead, cmdBlank, cmdVerify };')(
    S, job, log, run, async () => { if (alerte) f.driverLog('err', alerte); return puce.slice(); }, (...a) => { m.vu = a; }, (...a) => { m.act = a; }, (i, s) => { job.steps[i][0] = s; },
    rien, rien, () => '1 s', () => 'somme', String, String, (a, b) => [...a.keys()].filter(i => a[i] !== b[i]), x => x, () => ({}), rien, () => ({ classList: { contains: () => false } }), rien, window.GCFile, 512);
  return Object.assign(m, f);
}
const plein = new Uint8Array(64).fill(5), ff = new Uint8Array(64).fill(255);
const averti = (m, titre) => { assert.equal(m.vu[0], 'warn'); assert.equal(m.vu[1], titre); assert.match(m.vu[2], /broche 7 \(ZIF 13\)/); assert.equal(m.act[0], 'Journal');
  assert(!m.journal.some(l => l[0] === 'ok'), 'aucune ligne verte'); assert.equal(m.journal.at(-1)[0], 'warn'); assert.equal(m.job.steps.at(-1)[0], 'warn'); };
const essais = {
  async 'lecture : avertissement, et le tampon reste rempli'() { const m = monde(plein, ff); await m.cmdRead(); averti(m, 'Lecture non fiable'); assert.deepEqual(m.S.buf, plein); },
  async 'contrôle vierge : jamais « Puce vierge »'() { const m = monde(ff); await m.cmdBlank(); averti(m, 'Contrôle non fiable'); },
  async 'contrôle vierge, puce pleine : non fiable aussi'() { const m = monde(plein); await m.cmdBlank(); averti(m, 'Contrôle non fiable'); },
  async 'vérification identique : jamais « Vérification OK »'() { const m = monde(plein); await m.cmdVerify(); averti(m, 'Vérification non fiable'); },
  async 'vérification avec divergences : elles restent, avec la broche en cause'() { const m = monde(plein, ff); await m.cmdVerify(); assert.equal(m.vu[0], 'bad'); assert.match(m.vu[2], /broche 7 \(ZIF 13\)/); },
  async 'bons contacts : rien ne change'() { for (const [op, t] of [['cmdRead', 'Lecture terminée'], ['cmdVerify', 'Vérification OK'], ['cmdBlank', 'Puce vierge']]) { const m = monde(ff, ff, ''); await m[op](); assert.equal(m.vu[0], 'ok', op); assert.equal(m.vu[1], t); } },
  async 'le texte guetté est bien celui du pilote'() { const rs = readFileSync(new URL('../top853-core/src/session.rs', import.meta.url), 'utf8'); assert(rs.includes('"Attention, {text} : la lecture peut être fausse"')); assert(rs.includes('"pas de contact sur la broche {list}"')); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { await f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
