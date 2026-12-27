// Essai de runProgram (ui/js/app.js) avec une puce simulée, sans programmateur :  node tools\essai_ecriture.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const window = {};
new Function('window', readFileSync(new URL('../app-tauri/ui/js/hexfile.js', import.meta.url), 'utf8'))(window);
const src = readFileSync(new URL('../app-tauri/ui/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const i = src.indexOf('async function runProgram('), k0 = src.indexOf('function contactWarn('), k1 = src.indexOf('function blankResult('),
  code = src.slice(i, src.indexOf('\n/* =====', i)) + '\n' + src.slice(k0, src.indexOf('\n}', k0) + 2) + '\n' + src.slice(k1, src.indexOf('\n}', k1) + 2);
assert(i > 0 && k0 > 0 && k1 > 0);

const N = 1024;
function monde({ verify = true, onlyDiff = true } = {}) {
  const m = { puce: new Uint8Array(N).fill(0xff), panne: false, ecrits: 0, lectures: 0 };
  const S = m.S = { size: N, buf: new Uint8Array(N).map((_, k) => k * 7), chip: { key: 'x', name: 'X' }, lastRead: null, cmp: null };
  const job = { steps: [] }, A = () => ({ verify, onlyDiff, wait: 10 }), rien = () => {};
  const stepUpdate = (k, s) => { assert(job.steps[k], 'étape ' + k + ' absente'); job.steps[k][0] = s; };
  const run = async (l, steps, fn) => { job.steps = steps; job.contact = ''; try { await fn(); return true; } catch { return false; } };
  const call = async (req, data) => { const l = req.op === 'erase' ? null : req.addrs.length ? req.addrs : [...Array(N).keys()];
    if (!l) { m.puce.fill(0xff); if (m.rate) m.puce[7] = 0; return; }
    for (const [k, a] of l.entries()) { if (m.panne && k > 3) throw new Error('panne'); m.puce[a] = data[a]; m.ecrits++; } };
  const readChip = async () => { m.lectures++; if (m.contact && m.lectures >= m.contact) job.contact = 'pas de contact sur la broche 7 (ZIF 13)'; return m.puce.slice(); };
  const finishCompare = (b, _, k) => { S.lastRead = b.slice(); S.cmp = { diffs: [...b.keys()].filter(a => b[a] !== S.buf[a]) }; stepUpdate(k, S.cmp.diffs.length ? 'fail' : 'done'); };
  m.prog = new Function('S', 'A', 'job', 'stepUpdate', 'run', 'call', 'readChip', 'finishCompare', 'leaveEdit', 'jobSet', 'jobAction', 'jobProgress', 'log', 'record', 'elapsed', 'esc', 'confirmOp', 'cFollow', 'GCFile', 'closeWnd', 'openWnd', 'h4', code + '\nreturn runProgram;')(
    S, A, job, stepUpdate, run, call, readChip, finishCompare, async () => true, rien, rien, rien, rien, rien, () => '', x => x, async () => true, true, window.GCFile, rien, rien, String);
  m.job = job; m.pareil = () => m.puce.every((v, a) => v === S.buf[a]);
  return m;
}
const essais = {
  async 'première puce, jamais lue : tout est écrit'() { const m = monde(); assert(await m.prog()); assert(m.pareil()); assert.equal(m.ecrits, N); },
  async 'même puce, trois octets changés : trois écritures'() { const m = monde(); await m.prog(); m.ecrits = 0; for (const a of [1, 500, 1000]) m.S.buf[a] ^= 1; assert(await m.prog()); assert(m.pareil()); assert.equal(m.ecrits, 3); },
  async 'puce remplacée par une vierge : elle est bien écrite'() { for (const verify of [true, false]) { const m = monde({ verify }); await m.prog(); m.puce.fill(0xff); assert(await m.prog()); assert(m.pareil()); } },
  async 'puce remplacée puis tampon modifié : complète aussi'() { const m = monde({ verify: false }); await m.prog(); m.puce.fill(0); m.S.buf[9] ^= 1; assert(await m.prog()); assert(m.pareil()); },
  async 'rien à écrire : aucune écriture, réussite'() { const m = monde(); await m.prog(); m.ecrits = 0; assert(await m.prog()); assert.equal(m.ecrits, 0); assert(m.job.steps.every(s => s[0] === 'done')); },
  async 'écriture ratée : la lecture est oubliée, la suivante est complète'() { const m = monde({ verify: false }); await m.prog(); m.puce.fill(0xff); m.panne = true; assert.equal(await m.prog(), false); assert.equal(m.S.lastRead, null); m.panne = false; assert(await m.prog()); assert(m.pareil()); },
  async 'contact manquant à la relecture : rien n’est écrit, même si tout semble identique'() { const m = monde(); await m.prog(); m.ecrits = 0; m.contact = 1; assert.equal(await m.prog(), false); assert.equal(m.ecrits, 0); m.S.buf[3] ^= 1; assert.equal(await m.prog(), false); assert.equal(m.ecrits, 0); },
  async 'contact perdu à la vérification : pas une réussite'() { const m = monde(); m.contact = 1; assert.equal(await m.prog(), false); assert.equal(m.ecrits, N); },
  async 'effacement : la puce est vidée, le tampon et son fichier restent'() { for (const verify of [true, false]) { const m = monde({ verify }), av = m.S.buf.slice(); Object.assign(m.S, { bufName: 'rom.bin', bufPath: 'C:/rom.bin', modified: true });
    await m.prog(); assert(await m.prog({ erase: true })); assert(m.puce.every(v => v === 0xff)); assert.deepEqual(m.S.buf, av); assert.deepEqual([m.S.bufName, m.S.bufPath, m.S.modified, m.S.cmp], ['rom.bin', 'C:/rom.bin', true, null]);
    assert(await m.prog()); assert(m.pareil()); } },
  async 'effacement incomplet : c’est un échec, le tampon reste'() { const m = monde(), av = m.S.buf.slice(); m.rate = true; assert.equal(await m.prog({ erase: true }), false); assert.deepEqual(m.S.buf, av); },
  async 'effacement puis série complète'() { const m = monde(); assert(await m.prog({ erase: true })); assert(m.puce.every(v => v === 0xff)); m.S.buf.fill(5); m.lectures = 0; assert(await m.prog({ full: true })); assert(m.pareil()); assert.equal(m.lectures, 1); },
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { await f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
