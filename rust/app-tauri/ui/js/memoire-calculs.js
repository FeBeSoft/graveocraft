/* GravéoCraft - atelier Mémoire : les calculs, sans interface. Contrôle : node tools/essai_memoire.mjs */
(function (g) {
'use strict';
/** Octets différents sur la partie commune, et zones (écarts séparés de moins de 16 octets réunis). */
function comparer(a, b) {
  const n = Math.min(a.length, b.length), diffs = [], zones = [];
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) {
    diffs.push(i);
    const z = zones[zones.length - 1];
    if (z && i - z.fin < 16) { z.fin = i; z.nb++; } else zones.push({ debut: i, fin: i, nb: 1 });
  }
  return { n, diffs, zones, reste: Math.abs(a.length - b.length) };
}
/** Pistes sur l'origine des écarts. Ce sont des indices, jamais des certitudes. */
function diagnostic(a, b, r) {
  const out = [], { n, diffs, zones } = r;
  if (r.reste) out.push({ t: 'Tailles différentes', d: `${r.reste.toLocaleString('fr-FR')} octet(s) de plus d'un côté : seule la partie commune est comparée.` });
  if (!diffs.length) return out;
  let masque = 0, monte = 0, descend = 0;
  for (const i of diffs) { const x = a[i] ^ b[i]; masque |= x; if (x & b[i]) monte++; if (x & a[i]) descend++; }
  for (const [x, y, fautive, bonne] of [[a, b, 'B', 'A'], [b, a, 'A', 'B']]) for (let k = 0; (1 << k) < n; k++) for (const v of [0, 1]) {
    const m = 1 << k; let ok = true;
    for (let i = 0; i < n && ok; i++) { const j = v ? i | m : i & ~m; if (j >= n || y[i] !== x[j]) ok = false; }
    if (ok) { out.push({ t: `Ligne d'adresse A${k} bloquée à ${v}`, d: `La lecture ${fautive} répète la moitié des données de ${bonne}. Vérifie la broche A${k} et le placement de la puce.` }); return out; }
  }
  if (n % 2 === 0) { let ok = true; for (let i = 0; i < n && ok; i++) if (b[i] !== a[i ^ 1]) ok = false; if (ok) { out.push({ t: 'Octets permutés deux à deux', d: 'Même contenu, ordre 16 bits inversé. « Permuter » dans Pair / impair les remet d\'accord.' }); return out; } }
  if ((masque & (masque - 1)) === 0) { const k = Math.log2(masque); out.push({ t: `Toujours le bit D${k}`, d: `Tous les écarts tombent sur la même ligne de données. Nettoie la broche D${k} et relis la puce.` }); }
  if (diffs.length / n > .5) out.push({ t: 'Contenus sans rapport', d: 'Plus de la moitié des octets changent : sans doute deux ROM différentes, ou des octets dans un autre ordre.' });
  else if (diffs.length >= 3 && !descend) out.push({ t: 'Des 0 sont devenus des 1', d: 'C\'est le sens de l\'effacement : une EPROM fatiguée ou mal lue donne ce résultat.' });
  else if (diffs.length / zones.length >= 6) out.push({ t: zones.length > 1 ? `${zones.length} zones bien délimitées` : 'Une zone bien délimitée', d: 'Les écarts se suivent : plutôt une autre version du programme qu\'une erreur de lecture.' });
  if (!out.some(x => x.t !== 'Tailles différentes')) out.push({ t: 'Écarts dispersés', d: 'Relis la même puce une deuxième fois : si les écarts changent de place, c\'est le contact ou la puce.' });
  return out;
}
/** Un octet sur n vers chaque fichier : n = 2 (16 bits) ou 4 (32 bits). */
const decouper = (d, n) => Array.from({ length: n }, (_, k) => { const o = new Uint8Array(Math.ceil((d.length - k) / n)); for (let i = 0; i < o.length; i++) o[i] = d[i * n + k]; return o; });
function recombiner(parts) { const n = parts.length, l = Math.max(...parts.map(p => p.length)), o = new Uint8Array(l * n).fill(255); parts.forEach((p, k) => { for (let i = 0; i < p.length; i++) o[i * n + k] = p[i]; }); return o; }
const permuter = d => { const o = d.slice(); for (let i = 0; i + 1 < o.length; i += 2) { o[i] = d[i + 1]; o[i + 1] = d[i]; } return o; };
/** Début (pair) du plus long passage de texte, ou -1 : montré dans les deux ordres, l'œil tranche. */
function passage(d) {
  let run = 0, let_ = 0, best = 7, pos = -1;
  for (let i = 0; i <= d.length; i++) {
    const c = d[i], l = c >= 65 && c <= 90 || c >= 97 && c <= 122;
    if (l || c === 32 || c === 46) { run++; if (l) let_++; } else { if (let_ > best) { best = let_; pos = i - run; } run = let_ = 0; }
  }
  return pos < 0 ? -1 : pos & ~1;
}
const pow2 = n => { let p = 1; while (p < n) p *= 2; return p; };
/** Image d'une grosse puce faite d'emplacements égaux ; roms[k] = Uint8Array ou null. */
function regrouper(taille, place, roms, repeter) {
  const o = new Uint8Array(taille).fill(255), err = [];
  roms.forEach((r, k) => {
    if (!r) return;
    if (r.length > place) return err.push(k);
    if (!repeter) return o.set(r, k * place);
    const pas = pow2(r.length);   // une ROM de taille non ronde garde ses FF entre deux copies
    for (let x = 0; x < place; x += pas) o.set(r, k * place + x);
  });
  return { image: o, err };
}
/** Niveaux des lignes d'adresse hautes qui choisissent l'emplacement k. */
function lignes(taille, place, k) { const o = []; for (let b = Math.log2(place), i = 0; (1 << b) < taille; b++, i++) o.push({ ligne: 'A' + b, niveau: k >> i & 1 }); return o; }

g.GCMemoire = { comparer, diagnostic, decouper, recombiner, permuter, passage, pow2, regrouper, lignes };
})(typeof window === 'undefined' ? globalThis : window);
