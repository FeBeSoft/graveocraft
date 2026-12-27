// Essai du rapport de programmation (ui/js/rapport.js), sans programmateur :  node tools/essai_rapport.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const window = {};
new Function('window', readFileSync(new URL('../app-tauri/ui/js/rapport.js', import.meta.url), 'utf8'))(window);
const R = window.GCRapport;

const base = () => ({
  chip: { key: 'SST_SST39SF010', name: 'SST39SF010', maker: 'SST', package: 'DIP32', size: 131072, algo: 'PSST', status: 'famille', pin1: 5 },
  app: 'v0.1.0 bêta 20261227', driver: 'TOP853 v0.1.0', firmware: 'top853 ver6.00', os: 'Windows NT 10.0', date: '27/12/2026 10:00:00',
  op: 'Programmation', ok: true, detail: '66,2 s · identique octet pour octet · somme 16 bits 081D',
  log: [['18:18:29.784', 'info', 'Programmation de 130560 octet(s)…'], ['18:18:30.033', 'tx', '→ 0A 1D 86'], ['18:18:31.000', 'info', 'Fichier C:\\Users\\jean\\rom.bin chargé'],
    ['18:18:31.500', 'info', 'Fichier //serveur/partage/rom.bin chargé'], ['18:19:35.953', 'ok', 'Vérification OK : identique octet pour octet (somme 16 bits 081D)']],
  marquage: 'SST39SF010A 70-4C-PHE', remarque: '',
});
const essais = {
  'proposé pour une puce non testée, réussie ou ratée'() { assert(R.proposer({ option: true, status: 'famille', deja: false })); },
  'pas proposé : option décochée, puce validée, série, abandon, déjà proposé'() {
    for (const x of [{ option: false }, { status: 'validee' }, { serie: true }, { annule: true }, { deja: true }]) assert.equal(R.proposer({ option: true, status: 'famille', deja: false, ...x }), false, JSON.stringify(x)); },
  'déjà envoyé ou ignoré : plus proposé, sauf une réussite après un échec envoyé'() {
    const p = (suivi, ok) => R.proposer({ option: true, status: 'famille', ok, suivi });
    assert(p([], true)); assert(p([], false)); assert(p(['-'], true));
    for (const [s, ok] of [[['-'], false], [['+'], true], [['+'], false], [['-', '+'], true], [['ignore'], true], [['ignore'], false]]) assert.equal(p(s, ok), false, s + ' ' + ok);
  },
  'le rapport dit la puce, le résultat, les versions et le journal'() { const t = R.texte(base());
    for (const x of ['SST_SST39SF010', 'SST39SF010A 70-4C-PHE', 'DIP32', 'PSST', '081D', 'Réussie', 'v0.1.0 bêta 20261227', 'top853 ver6.00', 'Vérification OK', '18:19:35']) assert(t.includes(x), x); },
  'ni trames, ni chemins de fichiers'() { const t = R.texte(base()); for (const x of ['0A 1D 86', 'jean', 'serveur']) assert(!t.includes(x), x); },
  'une remarque vide ne laisse pas de ligne'() { assert(!R.texte(base()).includes('Remarque')); assert(R.texte({ ...base(), remarque: 'ok' }).includes('Remarque : ok')); },
  'nom ou pseudo : seulement s’il est saisi, aussi dans l’e-mail et l’envoi direct'() {
    assert(!R.texte({ ...base(), nom: '  ' }).includes('remerciements'));
    const d = { ...base(), nom: ' Zed80 ' }, l = 'À citer dans les remerciements : Zed80';
    assert(R.texte(d).includes(l + '\r\n')); assert(R.envoi(d).texte.includes(l)); assert(decodeURIComponent(R.mail('a@b.fr', d)).includes(l));
  },
  'un échec est écrit comme un échec'() { const t = R.texte({ ...base(), ok: false }); assert(t.includes('Échec')); assert(!t.includes('Réussie')); },
  'traduit ligne par ligne'() { const t = R.texte(base(), s => ({ Puce: 'Chip', Réussie: 'Successful' }[s] || s), ': '); assert(t.includes('Chip: SST39SF010')); assert(t.includes('Successful')); },
  'nom de fichier sans caractère interdit'() { assert.equal(R.nom({ ...base(), chip: { name: 'Am27C256-12.75V / x' } }, new Date(2026, 11, 27, 9, 5)), 'rapport_Am27C256-12.75V_x_20261227_0905.txt'); },
  'e-mail : adresse, objet, corps court'() { const long = { ...base(), remarque: 'é'.repeat(3000) }, u = R.mail('graveocraft@fe-be.fr', long);
    assert(u.startsWith('mailto:graveocraft@fe-be.fr?subject=')); assert(u.length < 2000, u.length); assert(!/[\s"'&]/.test(u.replace('&body=', '')));
    assert(decodeURIComponent(u).includes('SST39SF010')); decodeURIComponent(u); },
  'envoi direct : le texte affiché, la puce et le résultat, rien d\'autre'() { const e = R.envoi({ ...base(), ok: false });
    assert.deepEqual(Object.keys(e), ['v', 'puce', 'ok', 'texte']); assert.equal(e.puce, 'SST_SST39SF010'); assert.equal(e.ok, false); assert.equal(e.texte, R.texte({ ...base(), ok: false })); },
};
essais['RGPD : la déclaration commune est complétée pour GravéoCraft'] = () => {
  const lis = f => readFileSync(new URL('../app-tauri/' + f, import.meta.url), 'utf8'), w = {}; new Function('window', lis('ui/js/about.js'))(w);
  const [avant, apres] = w.GC_ABOUT.rgpdSauf; assert.equal(lis('src-tauri/assets/rgpd.txt').split(avant).length, 2, 'phrase commune introuvable'); assert(apres.includes("sauf si vous l'envoyez vous-même"));
  assert(lis('ui/lang/en.json').includes('to any third party, unless you send it yourself.'));
};
let rates = 0;
for (const [nom, f] of Object.entries(essais)) try { f(); console.log('ok   ' + nom); } catch (e) { rates++; console.log('RATE ' + nom + ' : ' + e.message); }
process.exitCode = rates ? 1 : 0;
