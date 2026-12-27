/* Contrôle des traductions : node tools/langues.mjs [code] (en par défaut), depuis le dossier rust.
   Relève les textes français de l'interface (HTML, JS) et des messages Rust, puis liste ceux
   qui n'ont pas de traduction dans ui/lang/<code>.json. Code de sortie 1 s'il en manque.
   --inutiles : liste aussi les traductions dont le texte n'existe plus dans les sources.
   Un texte à ne pas traduire se met dans tools/langues-ignorer.txt, un par ligne. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = dirname(fileURLToPath(import.meta.url)), RUST = join(ICI, '..'), UI = join(RUST, 'app-tauri/ui');
const args = process.argv.slice(2), code = args.find(a => !a.startsWith('--')) || 'en';
const lire = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const TROU = '\u0001';

/* ---------- chaînes d'un source JavaScript ---------- */
/** Rend les chaînes de `s` ; dans un gabarit, chaque ${…} devient un trou, et son contenu est relevé à part. */
function chainesJs(s, out = []) {
  let i = 0, prec = '';
  const chaine = q => { let t = ''; i++; while (i < s.length && s[i] !== q) { if (s[i] === '\\') { t += echap(s[i + 1], s, i); i += s[i + 1] === 'u' ? 6 : 2; } else t += s[i++]; } i++; return t; };
  const gabarit = () => { let t = ''; i++;
    while (i < s.length && s[i] !== '`') {
      if (s[i] === '\\') { t += echap(s[i + 1], s, i); i += s[i + 1] === 'u' ? 6 : 2; }
      else if (s[i] === '$' && s[i + 1] === '{') { i += 2; const touche = s.startsWith('kb(', i); corps('}'); i++; t += touche ? '<kbd>' : TROU; }   // kb() rend une touche <kbd>, qui coupe le texte
      else t += s[i++];
    }
    i++; return t; };
  const corps = fin => { let prof = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === fin && prof === 0) return;
      if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
      if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i) + 2; continue; }
      if (c === '/' && !/[\w)\]$]/.test(prec)) { let cl = false; i++; while (s[i] !== '/' || cl) { if (s[i] === '\\') i++; else if (s[i] === '[') cl = true; else if (s[i] === ']') cl = false; i++; } i++; prec = 'x'; continue; }
      if (c === "'" || c === '"') { const cle = chaine(c); if (!/^\s*:/.test(s.slice(i, i + 5)) || prec === '?') out.push(cle); prec = 'x'; continue; }
      if (c === '`') { out.push(gabarit()); prec = 'x'; continue; }
      if (c === '{') prof++; if (c === '}') prof--;
      if (!/\s/.test(c)) prec = c;
      i++;
    } };
  corps(null); return out;
}
const echap = (c, s, i) => c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '' : c === 'u' ? String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16)) : c === '\n' ? '' : c;

/* ---------- textes visibles d'un morceau de HTML ---------- */
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0' };
const decode = t => t.replace(/&(\w+);/g, (m, k) => ENTITES[k] ?? m);
function textesHtml(h) {
  const out = [];
  h = h.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|kbd)\b[\s\S]*?<\/\1>/g, '<x>');
  for (const m of h.matchAll(/\b(?:title|placeholder|aria-label)="([^"]*)"/g)) out.push(decode(m[1]));
  for (const t of h.split(/<[^>]*>/)) out.push(decode(t));
  return out;
}

/* ---------- messages des sources Rust ---------- */
function chainesRust(s) {
  s = s.split(/#\[cfg\(test\)\]\s*mod tests/)[0];
  const out = []; let i = 0;
  while (i < s.length) {
    if (s.startsWith('//', i)) { i = (s.indexOf('\n', i) + 1) || s.length; continue; }
    if (s.startsWith('/*', i)) { i = s.indexOf('*/', i) + 2; continue; }
    if (s[i] === '#' && s[i + 1] === '[') { i = s.indexOf(']', i) + 1; continue; }
    const car = /^'(?:\\.[^']*|[^'\\])'/s.exec(s.slice(i, i + 12)); if (car) { i += car[0].length; continue; }   // 'x', pas une durée de vie
    const brut = /^b?r(#*)"/.exec(s.slice(i, i + 8)); if (brut && !/\w/.test(s[i - 1] || '')) { i = s.indexOf('"' + brut[1], i + brut[0].length) + 1 + brut[1].length; continue; }
    if (s[i] !== '"') { i++; continue; }
    const octets = s[i - 1] === 'b'; let t = ''; i++;
    while (s[i] !== '"') { if (s[i] === '\\') { t += s.slice(i, i + 2); i += 2; } else t += s[i++]; }
    i++;
    if (!octets) out.push(t.replace(/\\\n\s*/g, '').replace(/\\n/g, '\n').replace(/\\(.)/g, '$1').replace(/\{\{|\}\}/g, '').replace(/\{[^{}]*\}/g, TROU));
  }
  return out;
}

/* ---------- dictionnaire ---------- */
const dico = JSON.parse(lire(join(UI, 'lang', code + '.json')));
const regex = k => new RegExp('^' + k.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&').replace(/\\\{\d+\\\}/g, '(.+?)') + '$', 's');
const modeles = Object.keys(dico.patterns || {}).map(k => [k, regex(k)]);
const ignorer = new Set(existsSync(join(ICI, 'langues-ignorer.txt')) ? lire(join(ICI, 'langues-ignorer.txt')).split('\n').filter(l => l && !l.startsWith('# ')) : []);
const vus = new Set();
const montre = t => { let n = 0; return t.replaceAll(TROU, () => `{${n++}}`); };
/** Un trou collé à un mot est une marque de pluriel : `octet${…}` se lit « octet » ou « octets ». */
function traduit(t) {
  const mot = new RegExp('(?<=[a-zé]{2})' + TROU + '(?![\\wÀ-ÿ])', 'g');
  if (mot.test(t)) return ['', 's'].every(s => traduit(t.replace(mot, s)));
  if (t in dico.strings) { vus.add(t); return true; }
  // une chaîne assemblée avec « + » : le modèle porte la valeur qui la précède ou la suit
  const e = t.replaceAll(TROU, '\u0002'), bords = [e, e + ' \u0002', '\u0002 ' + e, '\u0002 ' + e + ' \u0002'];
  let ok = false; for (const [k, re] of modeles) if (!/^(\{0\} · \{1\}|\W \{0\})$/.test(k) && bords.some(x => re.test(x))) { vus.add(k); ok = true; }
  return ok;
}
/** Un texte à traduire contient au moins un mot de trois lettres et ressemble à de la langue, pas à du code. */
function langue(t) {
  if (!/[A-Za-zÀ-ÿ]{3}/.test(t.replaceAll(TROU, ' '))) return false;
  if (/[À-ÿ…«»]/.test(t)) return true;
  if (/^[\w$.#:/\\@*,=;()[\]|+-]+$/.test(t.replaceAll(TROU, '')) && !/^[A-Z][a-z]{3,}$/.test(t)) return false;
  return /^[A-Z][a-z]{3,}$/.test(t) || /[A-Za-z]{2,}[ ,:]+\S*[a-z]{2,}/.test(t);
}

const manque = new Map();
function voir(source, liste) { for (const brut of liste) { const t = brut.trim(); if (!langue(t) || ignorer.has(montre(t).replaceAll('\n', '\\n')) || traduit(t)) continue; if (!manque.has(t)) manque.set(t, source); } }
voir('index.html', textesHtml(lire(join(UI, 'index.html')).split('<body>')[1]));
// aide F1 : pages entières, comparées par identifiant
const appJs = lire(join(UI, 'js/app.js')), hd = appJs.indexOf('\nconst HELP = {'), hf = appJs.indexOf('\n};', hd);
const pages = [...appJs.slice(hd, hf).matchAll(/^ {2}(\w+): \[/gm)].map(m => m[1]), aide = pages.filter(p => !dico.help?.[p]);
for (const p of aide) manque.set(`page d'aide « ${p} »`, 'app.js');
const sources = { 'app.js': appJs.slice(0, hd) + appJs.slice(hf + 3), 'hexfile.js': lire(join(UI, 'js/hexfile.js')), 'rapport.js': lire(join(UI, 'js/rapport.js')), 'logigal.js': lire(join(UI, 'js/logigal.js')), 'rapport-gal.js': lire(join(UI, 'js/rapport-gal.js')), 'memoire.js': lire(join(UI, 'js/memoire.js')), 'memoire-calculs.js': lire(join(UI, 'js/memoire-calculs.js')), 'ateliers.js': lire(join(UI, 'js/ateliers.js')), 'pasapas.js': lire(join(UI, 'js/pasapas.js')) };
for (const f of Object.keys(sources)) voir(f, chainesJs(sources[f]).flatMap(c => /[<>]/.test(c) ? textesHtml(c) : [c]));
for (const d of ['top853-core/src', 'drivers/top853/src', 'crates/gc-host/src', 'crates/gc-plugin-api/src', 'crates/logigal/src', 'app-tauri/src-tauri/src'])
  for (const f of readdirSync(join(RUST, d)).filter(f => f.endsWith('.rs') && f !== 'sim.rs')) voir(d.split('/src')[0].split('/').pop() + '/' + f, chainesRust(lire(join(RUST, d, f))));

// bibliothèque commune : notes des brochages, fiches, modèles de structure
const biblio = (o, cles, out = []) => { if (Array.isArray(o)) o.forEach(v => biblio(v, cles, out)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) typeof v === 'string' ? cles.includes(k) && out.push(v) : biblio(v, cles, out); return out; };
for (const [f, cles] of [['pinouts.json', ['note']], ['chips.json', ['description']], ['templates.json', ['name', 'desc', 'label']]])
  if (existsSync(join(RUST, '../library', f))) voir('library/' + f, biblio(JSON.parse(lire(join(RUST, '../library', f))), cles).filter(t => /[À-ÿ«]/.test(t)));

for (const [t, f] of manque) console.log(`${f} : ${JSON.stringify(montre(t))}`);
if (args.includes('--inutiles')) for (const k of [...Object.keys(dico.strings), ...Object.keys(dico.patterns || {})]) if (!vus.has(k)) console.log(`plus utilisé : ${JSON.stringify(k)}`);
console.log(manque.size ? `${manque.size} texte(s) sans traduction (${code})` : `Tout est traduit (${code}) : ${Object.keys(dico.strings).length} textes, ${modeles.length} modèles`);
process.exit(manque.size ? 1 : 0);
