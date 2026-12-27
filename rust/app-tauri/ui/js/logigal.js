/* GraveoCraft - fenêtre des équations GAL (langage LogiGAL).
   L'analyse, la réduction, la simulation et le .jed sont faits par la bibliothèque Rust `logigal` (crates/logigal),
   à travers src-tauri/src/equations.rs. Ici : l'éditeur, la liste des GAL, le brochage et l'autocomplétion.
   window.GC_APP vient de app.js. */
(function () {
const G = window.GC_APP, { invoke, esc, tr, log } = G, $ = i => document.getElementById('lg-' + i);
const nb = (n, m) => `${n} ${m}${n > 1 ? 's' : ''}`, cle = s => s.toLowerCase();
const MOT = { vert: 'Programmable', orange: 'Possible, pas encore', rouge: 'Pas avec le TOP853' }, CB = { vert: 'ok', orange: 'orange', rouge: 'err' };
const ORDRE = ['16V8', '20V8', '22V10', '18V10', '20RA10', '20XV10', '24V10', '26CV12', '6001'];
/** Mots du langage : français, anglais. */
const TETES = [['puce', 'chip'], ['broche', 'pin'], ['groupe', 'group'], ['variable', 'let'], ['table', 'table'], ['essai', 'test']];
const OPS = new Set(['et', 'ou', 'oux', 'non', 'dans', 'and', 'or', 'xor', 'not', 'in']), CMDES = new Set(['valide', 'horloge', 'raz', 'rau', 'enable', 'clock', 'reset', 'preset']);
const CLE_TEXTE = 'gc-logigal';
/** Le journal est caché par cette fenêtre : une erreur s'affiche aussi dans un message. */
const refus = e => { log('err', e); return G.dialog({ title: 'LogiGAL', message: esc(tr(String(e?.message || e))), buttons: [['Fermer', null]] }); };

let F = {}, REFS = [], R = null, noms = new Map(), sorties = new Map(), vue = 'code', foc = -1, coul = '', pret = false;
let fic = { path: null, nom: '' }, propre = '';   // fichier ouvert, et son contenu enregistré
const reg = () => (G.reglages().logigal ??= { favs: ['ATF16V8B', 'GAL20V8B'], tri: 'puce' });
const texte = () => $('src').value, modifie = () => texte() !== propre;
/** Le texte est-il écrit avec les mots anglais ? Vide : la langue de l'interface. */
const anglais = () => { const m = /^[ \t]*(puce|broche|chip|pin)\b/im.exec(texte()); return m ? /chip|pin/i.test(m[1]) : window.GC_I18N.code !== 'fr'; };
const mot = (fr, en) => anglais() ? en : fr;

/* ---------- analyse : une demande à la fois, toujours sur le dernier texte ---------- */
let enCours = false, encore = false, frappe = false;   // frappe : les propositions attendent la fin de l'analyse
async function maj() {
  if (enCours) { encore = true; return; }
  enCours = true;
  try {
    do { encore = false; R = await invoke('logigal_analyse', { texte: texte() }); } while (encore);
    noms = new Map(); sorties = new Map(R.sorties.map(o => [o.s, o]));
    R.signaux.forEach((s, i) => noms.set(cle(s.nom), { genre: 'broche', i, ...s }));
    R.groupes.forEach(g => noms.set(cle(g.nom), { genre: 'groupe', ...g })); R.variables.forEach(v => noms.set(cle(v), { genre: 'variable', nom: v }));
    dessine(); pied(); if (frappe && !acI) propose(false); frappe = false;
  } catch (e) { log('err', 'LogiGAL : ' + e); } finally { enCours = false; }
}
async function geste(nom, args = {}) { R.vue = await invoke('logigal_geste', { nom, signal: 0, valeur: false, ...args }); brochage(); }
const P = () => F[R.puce.f], termesDe = b => (P().termes.find(t => t[0] === b) || [])[1], reservee = b => (P().pris.find(p => p[0] === b) || [])[1];
const oe = () => P().nom === '20RA10' || R.mode === 'registre' ? P().oe : 0;
/** Verte si le pilote du programmateur sait vraiment l'écrire. */
const puceTop = nom => G.puces().find(c => c.name.toUpperCase() === nom && c.ops.includes('write'));
const etatDe = x => puceTop(x.nom) ? 'vert' : x.etat === 'vert' ? 'orange' : x.etat;

/* ---------- texte coloré, avec les fautes soulignées ---------- */
function colore() {
  const parL = {}; if (R) R.diag.forEach(d => (parL[d.l] ??= []).push(d));
  const mots = /(#.*|\/\/.*)|(0x[\da-f]+|\$[\da-f]+|0b[01]+|\b\d+\b)|([\p{L}_][\p{L}\p{N}_]*)|(->|=>|:=|[=()&|!^\/])/giu, lignes = texte().split('\n');
  $('col').innerHTML = lignes.map((t, l) => {
    const cl = Array(t.length + 1).fill(''), fa = Array(t.length + 1).fill('');
    for (const m of t.matchAll(mots)) {
      const k = m[3] && cle(m[3]), tete = k && !t.slice(0, m.index).trim() && !/^\s*(:?=|\.|,)/.test(t.slice(m.index + k.length));
      const s = k && noms.get(k), c = m[1] ? 'cm' : m[2] ? 'nb' : m[4] ? 'o' : OPS.has(k) ? 'o' : tete && (TETES.some(x => x.includes(k)) || k === 'autres' || k === 'others') || t[m.index - 1] === '.' && CMDES.has(k) || k === 'horloge' || k === 'clock' && !s ? 'k' : s?.sortie ? 'so' : '';
      if (c) cl.fill(c, m.index, m.index + m[0].length);
    }
    (parL[l] || []).forEach(d => fa.fill(d.grave === 'avis' ? 'avis' : 'err', d.c, Math.max(d.c + d.n, d.c + 1)));
    let h = '', i = 0; const T = t + ' ';
    while (i < T.length) { let j = i + 1; while (j < T.length && cl[j] === cl[i] && fa[j] === fa[i]) j++; let x = esc(T.slice(i, j)); if (cl[i]) x = `<span class="${cl[i]}">${x}</span>`; if (fa[i]) x = `<u class="${fa[i]}">${x}</u>`; h += x; i = j; }
    return h;
  }).join('\n');
  $('num').innerHTML = lignes.map((_, l) => { const d = parL[l]; return `<div class="${d ? (d.some(x => x.grave === 'erreur') ? 'e' : 'a') : ''}${l === foc ? ' f' : ''}">${l + 1}</div>`; }).join('');
}
function va(l, c = 0) {
  vue = 'code'; dessine(); const t = $('src'), p = t.value.split('\n').slice(0, l).reduce((s, x) => s + x.length + 1, 0) + c;
  foc = l; t.focus({ preventScroll: true }); t.setSelectionRange(p, p); $('ed').scrollTop = Math.max(0, l * 21 - $('ed').clientHeight / 2); colore();
}

/* ---------- liste des GAL ---------- */
function liste() {
  const q = $('cherche').value.trim().toLowerCase().split(/\s+/), favs = reg().favs, tri = reg().tri;
  const ok = REFS.filter(x => (!coul || etatDe(x) === coul) && q.every(m => `${x.nom} ${x.marque} ${x.f}`.toLowerCase().includes(m)));
  $('filtre').innerHTML = ['', 'vert', 'orange', 'rouge'].map(k => `<button data-c="${k}" aria-pressed="${coul === k}" title="${k ? MOT[k] : 'Toutes les GAL'}">${k ? `<i class="dot ${k}"></i>${REFS.filter(x => etatDe(x) === k).length}` : 'tout'}</button>`).join('');
  $('tri').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.g === tri));
  const ligne = (x, droite) => `<div class="lp${x.nom === R?.puce.nom ? ' on' : ''}"><button class="puce" data-p="${x.nom}" title="${MOT[etatDe(x)]}"><i class="dot ${etatDe(x)}"></i>${x.nom}<span class="pk">${droite}</span></button><button class="et" data-e="${x.nom}" aria-pressed="${favs.includes(x.nom)}" title="${favs.includes(x.nom) ? 'Retirer des favoris' : 'Mettre en favori'}"><svg class="ico"><use href="#i-star"/></svg></button></div>`;
  const bloc = (t, sous, l, d) => l.length ? `<div class="fam">${t}<span>${sous}</span></div>${l.map(x => ligne(x, d(x))).join('')}` : '';
  $('liste').innerHTML = bloc('Favoris', '', ok.filter(x => favs.includes(x.nom)), x => x.marque)
    + (tri === 'puce' ? ORDRE.map(f => bloc(f, `DIP-${F[f].n}, ${F[f].termes.length} sorties`, ok.filter(x => x.f === f), x => x.marque)).join('')
      : [...new Set(REFS.flatMap(x => x.marque.split(', ')))].sort().map(m => { const l = ok.filter(x => x.marque.split(', ').includes(m)); return bloc(m, nb(l.length, 'puce'), l, x => 'DIP-' + F[x.f].n); }).join('')) || '<div class="vide">Aucune GAL à ce nom.</div>';
}

/* ---------- écran ---------- */
const ESSAIS_RATES = n => n > 1 ? `${n} essais ratés` : '1 essai raté';
function dessine() {
  const av = R.diag.length - R.erreurs, bons = R.essais.filter(x => x.bon).length, faux = R.essais.length - bons, e = etatDe(R.puce); pret = !R.erreurs && R.sorties.length > 0;
  $('nom').textContent = R.puce.nom; $('couleur').className = 'badge ' + CB[e]; $('couleur').innerHTML = `<i class="dot ${e}"></i>${MOT[e]}`;
  $('etat').className = 'badge ' + (R.erreurs ? 'err' : faux ? 'warn' : pret ? 'ok' : ''); $('etat').textContent = R.erreurs ? nb(R.erreurs, 'erreur') : faux ? ESSAIS_RATES(faux) : pret ? 'Équations bonnes' : 'Vide';
  $('mode').textContent = R.mode === 'unique' || !R.sorties.length ? nb(R.sorties.length, 'sortie') : `${nb(R.sorties.length, 'sortie')}, mode ${R.mode} choisi tout seul`;
  $('jed').disabled = !pret || !P().jed; $('envoi').disabled = !pret || e !== 'vert' || G.occupe(); $('horl').disabled = !R.horloge || R.erreurs > 0; $('zero').disabled = R.erreurs > 0;
  $('jed').title = P().jed ? 'Fabriquer le fichier des fusibles' : `Le .jed de la ${P().nom} n'est pas encore pris en charge.`;
  $('envoi').title = e === 'vert' ? 'Mettre le .jed dans le tampon et passer à la programmation' : 'GravéoCraft ne programme pas encore cette puce. Le .jed peut quand même être créé.';
  liste();
  $('bas').innerHTML = [['code', 'Code', ''], ['diag', 'Erreurs et avis', R.erreurs ? `<span class="n err">${R.erreurs}</span>` : av ? `<span class="n warn">${av}</span>` : '<span class="n ok">0</span>'], ['termes', 'Termes', ''], ['essais', 'Essais', R.essais.length ? `<span class="n ${faux ? 'err' : 'ok'}">${bons}/${R.essais.length}</span>` : ''], ['langage', 'LogiGAL', '']]
    .map(([k, t, n]) => `<button role="tab" data-v="${k}" aria-selected="${vue === k}">${t}${n}</button>`).join('');
  $('ed').hidden = vue !== 'code'; $('vue').hidden = vue === 'code'; if (vue !== 'code') fermeAc();
  $('vue').innerHTML = { code: () => '', diag: vDiag, termes: vTermes, essais: vEssais, langage: vLangage }[vue](); colore(); brochage();
}
const vDiag = () => R.diag.length ? R.diag.map(d => `<button class="d" data-l="${d.l}" data-c="${d.c}"><span class="dot ${d.grave === 'erreur' ? 'err' : 'warn'}"></span><span class="li">ligne ${d.l + 1}</span><span>${esc(d.msg)}</span>${d.aide ? `<small>${esc(d.aide)}</small>` : ''}</button>`).join('') : '<div class="vide">Rien à signaler. Les fautes apparaîtront ici et seront soulignées dans le code.</div>';
const produit = t => t.length ? t.map(([i, k]) => `${k ? '' : `<em>${mot('non', 'not')}</em> `}${esc(R.signaux[i].nom)}`).join(` <em>${mot('et', 'and')}</em> `) : '1';
function vTermes() {
  if (!R.sorties.length) return '<div class="vide">Aucune équation pour le moment.</div>';
  return R.sorties.map(o => {
    const n = o.termes.length, cases = Math.min(16, Math.max(o.max, n)), plein = o.max > 16 ? Math.ceil(n * 16 / o.max) : n, ecrits = o.ecrits > 9999 ? '9999+' : o.ecrits;
    const somme = o.rate ? '' : n ? o.termes.map(produit).join(`</li><li><em>${mot('ou', 'or')}</em> `) : '0';
    const plus = [['valide', 'enable'], ['horloge', 'clock'], ['raz', 'reset'], ['rau', 'preset']].filter(([k]) => o[k]).map(([k, en]) => `<li><em>.${mot(k, en)}</em> ${produit(o[k])}</li>`).join('');
    return `<div class="tm"><div><b data-notr>${esc(o.nom)}</b><small>broche ${o.b}</small>${o.reg ? `<small>${o.depart ? 'mémoire, à 1 au départ' : 'mémoire, à 0 au départ'}</small>` : ''}</div><div><div class="cases">${Array.from({ length: cases }, (_, i) => `<i class="${i < plein ? (i < o.max ? 'p' : 't') : ''}"></i>`).join('')}</div><small>${o.rate ? 'à corriger' : o.ecrits > n ? `${n} sur ${o.max}, ${ecrits} avant réduction` : `${n} sur ${o.max}, déjà au plus court`}</small></div><ol data-notr><li>${o.inverse && !o.rate ? `<em>${mot('non', 'not')} (</em>${somme}<em>)</em>` : somme}</li>${plus}</ol></div>`;
  }).join('');
}
function vEssais() {
  if (R.erreurs) return '<div class="vide">Les essais tourneront quand les erreurs seront corrigées.</div>';
  if (!R.essais.length) return `<div class="vide">Ajoute une ligne comme <span class="mono">${mot('essai A=1 B=0 -> S=1', 'test A=1 B=0 -> S=1')}</span> : elle sera rejouée à chaque frappe.</div>`;
  const src = texte().split('\n'), so = R.sorties;
  return `<table><thead><tr><th>Essai</th>${so.map(o => `<th data-notr>${esc(o.nom)}</th>`).join('')}<th>Résultat</th></tr></thead><tbody>${R.essais.map(r => `<tr data-l="${r.l}"><td data-notr>${esc(src[r.l]?.replace(/^\s*(essai|test)\s*/i, '').replace(/(#|\/\/).*/, '').split(/->|=>/)[0].trim() || '')}</td>${so.map(o => { const v = r.vue.z[o.s] ? 'Z' : +r.vue.v[o.s], f = r.faux.find(x => x[0] === o.s); return `<td class="${f ? 'x' : v === 1 ? 'u' : 'z'}">${v}${f ? ` (attendu ${f[1]})` : ''}</td>`; }).join('')}<td><span class="verdict${r.bon ? ' ok' : ''}">${r.bon ? 'bon' : r.vue.stable ? 'raté' : 'instable'}</span></td></tr>`).join('')}</tbody></table><p class="vide">1 veut dire « actif », même sur une broche marquée d'une barre. Z : sortie coupée.</p>`;
}
const LANGAGE = [
  ['puce ATF16V8B', 'chip ATF16V8B', 'La puce visée. Un clic dans la liste met cette ligne à jour.'],
  ['broche 1..5 = A15..A11', 'pin 1..5 = A15..A11', 'Donne des noms aux broches, une par une ou par plage.'],
  ['broche 19 = /ROM_CS', 'pin 19 = /ROM_CS', 'La barre dit « actif à 0 ». Ensuite on écrit ROM_CS sans y penser.'],
  ['S = A et (B ou non C)', 'S = A and (B or not C)', 'Une sortie. On peut aussi écrire & | et !.'],
  ['S = A oux B', 'S = A xor B', 'Ou exclusif, ou bien ^.'],
  ['Q := non Q', 'Q := not Q', "Sortie à mémoire : elle change au front d'horloge."],
  ['groupe adresse = A15..A11', 'group address = A15..A11', 'Réunit des broches. A15 garde son poids, 0x8000.'],
  ['adresse dans 0x8000..0x9FFF', 'address in 0x8000..0x9FFF', "Vrai si l'adresse tombe dans la plage. Pour une seule valeur : adresse = 0x8000."],
  ['variable accès = RD ou WR', 'let access = RD or WR', "Un nom pour un bout d'équation qui revient souvent."],
  ['table D3..D0 -> SA, SB\n  0      -> 10\n  1..5   -> 01\n  autres -> --', 'table D3..D0 -> SA, SB\n  0      -> 10\n  1..5   -> 01\n  others -> --', 'Table de vérité. Le tiret laisse le choix à la réduction.'],
  ['D7..D0.valide = LECTURE', 'D7..D0.enable = READ', "Sorties trois états : coupées tant que l'équation est fausse."],
  ['Q3..Q0.raz = RESET\nQ3..Q0.rau = SET', 'Q3..Q0.reset = CLEAR\nQ3..Q0.preset = SET', 'Remise à 0 et à 1 des mémoires, sur 22V10 et 20RA10. Une seule de chaque pour toute une 22V10.'],
  ['Q0.horloge = H', 'Q0.clock = CLK', 'Horloge propre à chaque sortie, sur 20RA10.'],
  ['essai A=1 B=0 -> S=1', 'test A=1 B=0 -> S=1', 'Une vérification rejouée à chaque frappe. Les entrées non citées sont à 0.'],
  ['essai COMPTE horloge -> valeur=1', 'test COUNT clock -> value=1', "Même chose avec un front d'horloge. Les mémoires gardent leur état d'un essai au suivant."],
  ['essai -> D0=Z', 'test -> D0=Z', 'Vérifie que la sortie est coupée.'],
  ['# remarque', '# remark', 'Tout ce qui suit est ignoré. Accents permis partout, majuscules ou minuscules sans importance.'],
];
const vLangage = () => `<div class="lg">${LANGAGE.map(([fr, en, t]) => `<div><code data-notr>${esc(mot(fr, en))}</code><span>${t}</span></div>`).join('')}<div><code>Ctrl Espace</code><span>Montre les propositions. Entrée ou Tab pour prendre, Échap pour fermer.</span></div><div><code data-notr>${esc(mot('chip pin and or xor not in group let test', 'puce broche et ou oux non dans groupe variable essai'))}</code><span>Le langage existe en français et en anglais, et les deux se mélangent.</span></div></div>`;

/* ---------- brochage et simulation ---------- */
const hexa = (g, v) => '0x' + g.sig.reduce((s, i, k) => s + (v[i] ? g.poids[k] : 0), 0).toString(16).toUpperCase().padStart(Math.ceil(Math.log2(Math.max(...g.poids) * 2) / 4), '0');
function brochage() {
  const p = P(), m = p.n / 2, V = R.vue, parB = new Map(R.signaux.map((s, i) => [s.b, i])), HORL = 'data-h="1" title="Donner un front d\'horloge"';
  const une = (b, c, li) => {
    const i = parB.get(b), s = R.signaux[i], no = `<span class="no">${b}</span>`, pa = '<span class="pa"></span>';
    const mets = (cls, nm, lv, tag = 'div', plus = '', nt = '') => { const l = `<span class="nm"${nt}>${nm}</span>`, v = lv === null ? '' : `<span class="lv" data-notr>${lv}</span>`; return `<${tag} class="br ${c} ${cls}" style="grid-row:${li}" ${plus}>${c === 'g' ? l + v + pa + no : no + pa + v + l}</${tag}>`; };
    if (b === p.vcc) return mets('al', '+5 V', null); if (b === p.gnd) return mets('ma', 'masse', null);
    if (!s) return b === R.horloge ? mets('libre', 'horloge', '↑', 'button', HORL) : mets('libre', b === oe() ? '/validation' : reservee(b) || 'libre', null);
    const nm = (s.bas ? '/' : '') + esc(s.nom), N = ' data-notr', v = V.v[i], z = V.z[i], niv = R.erreurs ? '-' : +(v !== s.bas);
    if (b === R.horloge) return mets('', nm, '↑', 'button', HORL, N);
    if (s.sortie && !z) return mets('s' + (v && !R.erreurs ? ' on' : ''), nm, niv, 'div', `title="Sortie, broche ${b}"`, N);
    if (reservee(b) && b !== oe()) return mets('', nm, null, 'div', '', N);
    return mets((v ? 'on ' : '') + (z ? 's hz' : ''), nm, z ? 'Z' : niv, 'button', `data-b="${i}" aria-pressed="${v}" title="${z ? `Sortie coupée, broche ${b}` : `Changer le niveau de la broche ${b}`}"`, N);
  };
  let h = ''; for (let i = 1; i <= m; i++) h += une(i, 'g', i) + une(p.n + 1 - i, 'r', i);
  const g = R.groupes.filter(x => x.sig.every(i => !R.signaux[i].sortie)), sg = R.groupes.filter(x => x.sig.every(i => R.signaux[i].sortie)), lib = p.termes.map(t => t[0]).filter(b => !parB.has(b)), zif = p.zif;
  $('insp').innerHTML = `<h2>Brochage et simulation<span>vu de dessus</span></h2><div class="dip${p.n > 24 ? ' p28' : ''}">${h}<div class="boitier" data-notr><b>${R.puce.nom.match(/^\D*/)[0]}</b><small>${R.puce.nom.replace(/^\D*/, '')}</small></div></div>
  <div class="lgd"><span><i></i>signal actif</span><span>le chiffre est le niveau sur la broche</span></div>
  ${R.erreurs ? '' : `<div class="note">${!V.stable ? 'Ce montage oscille : une sortie se relit elle-même sans se stabiliser.' : R.horloge ? "Clique sur une entrée pour la changer, sur ↑ pour donner un front d'horloge." : 'Clique sur une entrée pour la changer, les sorties suivent.'}</div>`}
  ${g.length + sg.length && !R.erreurs ? `<div class="grp" data-notr>${g.map(x => `<label>${esc(x.nom)}<input data-g="${esc(cle(x.nom))}" value="${hexa(x, V.v)}" spellcheck="false"></label>`).join('')}${sg.map(x => `<label>${esc(x.nom)}<input value="${x.sig.some(i => V.z[i]) ? 'Z' : hexa(x, V.v)}" disabled></label>`).join('')}</div>` : ''}
  ${lib.length ? `<div class="lgd">${lib.length > 1 ? `Broches libres : ${lib.join(', ')}. Laissées en haute impédance, rien ne sort dessus.` : `Broche libre : ${lib[0]}. Laissée en haute impédance, rien ne sort dessus.`}</div>` : ''}
  ${zif ? `<div class="lgd">Sur le ZIF : broche 1 en face du ${zif}, encoche vers le levier.</div>` : ''}${etatDe(R.puce) === 'rouge' ? '<div class="lgd">Le TOP853 ne connaît pas cette puce. Son .jed servira avec un autre programmateur.</div>' : ''}${p.partage ? '<div class="lgd">Les 64 termes sont partagés entre toutes les sorties.</div>' : ''}`;
}
/** Bas de fenêtre : la faute de la ligne où se trouve le curseur, sinon le bilan. */
function pied() {
  const t = $('src'), l = t.value.slice(0, t.selectionStart).split('\n').length - 1, d = document.activeElement === t && R.diag.find(x => x.l === l);
  const n = R.sorties.length, k = R.sorties.reduce((a, o) => a + o.termes.length, 0);
  $('jl').innerHTML = d ? `<span>Ligne ${l + 1} :</span> <span>${esc(d.msg)}</span> <span>${esc(d.aide)}</span>` : R.erreurs ? `${nb(R.erreurs, 'erreur')} à corriger` : `${nb(n, 'équation')}, ${nb(k, 'terme')} après réduction`;
  $('fic').textContent = (fic.nom || '') + (modifie() ? ' *' : '');
}

/* ---------- autocomplétion ---------- */
let acL = [], acI = 0, acD = 0, acQ = 0, insere = false, lc = 0;
const plat = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const fermeAc = () => { $('ac').hidden = true; };
/** Propositions selon l'endroit : [mot à écrire, explication]. */
function choix(av) {
  const debut = /^\s*$/.test(av), brut = (/^\s*(\p{L}+)/u.exec(av) || [])[1]?.toLowerCase(), tete = TETES.find(x => x.includes(brut))?.[0], tous = [...noms.values()], sort = s => termesDe(s.b) !== undefined;
  const sig = s => [s.nom, s.genre === 'broche' ? s.sortie || sort(s) && !s.vu ? `sortie, broche ${s.b}` : `entrée, broche ${s.b}` : s.genre === 'groupe' ? `groupe de ${s.sig.length} broches` : 'variable'];
  if (/[\p{L}\p{N}_]\.$/u.test(av)) return [[mot('valide', 'enable') + ' = ', 'sortie coupée quand c\'est faux'], ...(termesDe(R.signaux.find(s => s.sortie)?.b) && P().nom === '20RA10' ? [[mot('horloge', 'clock') + ' = ', 'horloge de cette sortie']] : []), ...(/^(16V8|20V8)$/.test(P().nom) ? [] : [[mot('raz', 'reset') + ' = ', 'remise à 0'], [mot('rau', 'preset') + ' = ', 'remise à 1']])];
  if (debut) return [...tous.filter(s => s.genre === 'broche' && sort(s) && !s.sortie && !s.vu).map(s => [s.nom + ' = ', `équation de la broche ${s.b}`]),
    [mot('broche ', 'pin '), 'nommer une ou plusieurs broches'], [mot('groupe ', 'group '), "réunir des broches, comme un bus d'adresses"], [mot('variable ', 'let '), "nommer un bout d'équation"], ['table ', 'table de vérité'], [mot('essai ', 'test '), 'vérifier un résultat'], [mot('autres -> ', 'others -> '), "le reste d'une table"], ...(/^[ \t]*(puce|chip)\b/im.test(texte()) ? [] : [[mot('puce ', 'chip '), 'choisir la GAL']])];
  if (tete === 'puce') return /^\s*\S+\s+$/.test(av) ? REFS.map(x => [x.nom, MOT[etatDe(x)]]) : [];
  if (tete === 'broche') { if (/=/.test(av)) return []; const l = []; for (let b = 1; b <= P().n; b++) if (!R.signaux.some(s => s.b === b) && b !== P().vcc && b !== P().gnd) l.push([String(b), b === P().clk ? 'libre, horloge ou entrée' : termesDe(b) ? 'libre, entrée ou sortie' : 'libre, entrée']); return l; }
  if ((tete === 'variable' || tete === 'groupe') && !/=/.test(av)) return [];
  if (tete === 'groupe' || tete === 'table') return tous.filter(s => s.genre !== 'variable').map(sig);
  if (tete === 'essai') { const ap = /->|=>/.test(av); return [...tous.filter(s => s.genre === 'groupe' || s.genre === 'broche' && s.sortie === ap).map(sig), ...(ap ? [] : [...(P().clk ? [[mot('horloge', 'clock'), "donner un front d'horloge"]] : []), ['-> ', 'puis le résultat attendu']])]; }
  if (!/=/.test(av)) return [];
  const fini = /[\p{L}\p{N}_)]\s+$/u.test(av) && !/(^|[^\p{L}\p{N}_])(et|ou|oux|non|and|or|xor|not)\s+$/iu.test(av), der = (/([\p{L}_][\p{L}\p{N}_]*)\s+$/u.exec(av) || [])[1], gr = der && noms.get(cle(der))?.genre === 'groupe';
  if (fini) return gr ? [[mot('dans ', 'in '), 'tombe dans une plage, 0x8000..0x9FFF'], ['= ', 'vaut exactement']] : [[mot('et ', 'and '), 'les deux'], [mot('ou ', 'or '), "l'un ou l'autre"], [mot('oux ', 'xor '), "l'un des deux seulement"]];
  return [...tous.filter(s => !(s.genre === 'broche' && brut === cle(s.nom) && !/:=/.test(av))).map(sig), [mot('non ', 'not '), "l'inverse"]];
}
function propose(force) {
  const t = $('src'), p = t.selectionStart; if (p !== t.selectionEnd || !R) return fermeAc();
  const lig = t.value.slice(t.value.lastIndexOf('\n', p - 1) + 1, p); if (/#|\/\//.test(lig)) return fermeAc();
  const m = /[\p{L}\p{N}_]*$/u.exec(lig)[0], av = lig.slice(0, lig.length - m.length), q = plat(m);
  if (/^\d/.test(m) && !/^\s*(broche|puce|pin|chip)\b/i.test(av)) return fermeAc(); if (!force && !m && !/[\p{L}\p{N}_]\.$/u.test(av)) return fermeAc();
  const l = choix(av).map(x => [...x, plat(x[0])]).filter(x => x[2].includes(q) && x[2].trim() !== q); l.sort((a, b) => b[2].startsWith(q) - a[2].startsWith(q)); if (!l.length) return fermeAc();
  acL = l.slice(0, 40); acI = 0; acD = p - m.length; montreAc(q.length);
}
function montreAc(q = acQ) {
  acQ = q; const t = $('src'), a = $('ac');
  if (!lc) { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(t).font; lc = c.measureText('0'.repeat(50)).width / 50; }
  const m = plat(t.value.slice(acD, acD + q));
  a.innerHTML = acL.map(([w, d, n], i) => { const k = q ? n.indexOf(m) : 0; return `<div role="option" data-i="${i}" aria-selected="${i === acI}"><b data-notr>${esc(w.slice(0, k))}<u>${esc(w.slice(k, k + q))}</u>${esc(w.slice(k + q))}</b><span>${esc(d)}</span></div>`; }).join('');
  const av = t.value.slice(0, acD), li = av.split('\n').length - 1, co = acD - av.lastIndexOf('\n') - 1, b = t.getBoundingClientRect(); a.hidden = false;
  const h = a.offsetHeight, y = b.top + 8 + (li + 1) * 21 + 2; a.style.left = Math.max(6, Math.min(b.left + co * lc, innerWidth - 348)) + 'px'; a.style.top = (y + h > innerHeight - 30 ? y - h - 25 : y) + 'px'; a.children[acI].scrollIntoView({ block: 'nearest' });
}
/** Insère comme une frappe, pour que « Annuler » marche. */
function insert(t, w) { let ok = false; try { ok = document.execCommand('insertText', false, w); } catch (e) { /* repli ci-dessous */ } if (!ok) { t.setRangeText(w, t.selectionStart, t.selectionEnd, 'end'); change(); } }
function prendAc(i) {
  frappe = false;
  const t = $('src'), w = acL[i][0]; t.setSelectionRange(acD, t.selectionStart); insere = true; insert(t, w); insere = false; fermeAc();
  if (/^(puce|broche|essai|chip|pin|test) $/.test(w)) propose(true);
}

/* ---------- texte et fichiers ---------- */
let gt; const garde = () => { clearTimeout(gt); gt = setTimeout(() => { try { localStorage.setItem(CLE_TEXTE, JSON.stringify({ t: texte(), fic, propre })); } catch (e) { /* stockage plein ou absent : rien de grave */ } }, 300); };
function change() { colore(); maj(); garde(); }
function ecrit(t) { const x = $('src'); if (vue !== 'code') { vue = 'code'; if (R) dessine(); } x.focus({ preventScroll: true }); x.select(); if (t) insert(x, t); else document.execCommand('delete'); if (x.value !== t) { x.value = t; change(); } x.setSelectionRange(0, 0); foc = -1; $('ed').scrollTop = 0; }
const quitte = async () => !modifie() || !texte().trim() || (await G.dialog({ title: 'Équations modifiées', message: 'Les derniers changements ne sont pas enregistrés dans un fichier.', buttons: [['Annuler', null], ['Continuer sans enregistrer', true]] })) === true;
function charge(t, f = { path: null, nom: '' }) { fic = f; propre = t; ecrit(t); garde(); }
async function neuf() {
  if (!await quitte()) return; const s = R ? P().termes.at(-1)[0] : 19, p = R?.puce.nom || 'ATF16V8B';
  charge(anglais() ? `chip ${p}\n\npin 2, 3 = A, B\npin ${s} = S\n\nS = A and B\n` : `puce ${p}\n\nbroche 2, 3 = A, B\nbroche ${s} = S\n\nS = A et B\n`);
}
const FUSIBLES = ['Fusibles JEDEC', ['jed']], FILTRES = [['Équations LogiGAL', ['lgl', 'txt']], FUSIBLES, ['Tous les fichiers', ['*']]];
/** Équations retrouvées dans des fusibles. Rend le motif en cas de refus. */
async function relit(jed, nom) {
  let t; try { t = await invoke('logigal_relit', { jed, langue: window.GC_I18N.code }); } catch (e) { return tr(String(e)); }
  // jamais enregistrées : le premier Enregistrer demandera où
  charge(t, { path: null, nom: nom.replace(/\.[^.]+$/, '') + '.lgl' }); propre = ''; garde(); pied(); log('ok', `Équations retrouvées dans ${nom}`);
}
async function relitTampon() {
  const g = G.jedTampon(); if (!g || !await quitte()) return;
  const mal = await relit(g.jed, g.nom); if (mal) return refus(mal);
}
/** Texte d'un .lgl venu du disque, ou .jed à relire. Rend le motif en cas de refus. */
function recoit(f, octets) {
  if (/\.jed$/i.test(f.name)) return relit(new TextDecoder().decode(octets), f.name);
  const t = new TextDecoder().decode(octets).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').normalize('NFC');
  if (octets.length > 200000 || t.includes('\0')) return tr("Ce n'est pas un texte LogiGAL.");
  charge(t, { path: f.path, nom: f.name }); log('info', `Équations ${f.name} ouvertes`);
}
async function ouvreFic() { if (await quitte()) await G.openWith('Ouvrir des équations LogiGAL', recoit, FILTRES); }
async function ouvreJed() { if (await quitte()) await G.openWith('Relire un fichier .jed', recoit, [FUSIBLES]); }
const base = () => (fic.nom.replace(/\.[^.]+$/, '') || R.puce.nom).replace(/[^\p{L}\p{N}_.-]+/gu, '_');
const octets = t => Array.from(new TextEncoder().encode(t));
async function sauve(sous) {
  const t = texte(), bytes = octets(t);
  const p = await G.saveOut(fic.path && !sous ? 'write_file' : 'save_file', fic.path && !sous ? { path: fic.path, bytes } : { name: base() + '.lgl', bytes, kind: 'lgl' }).catch(async e => { await refus(e); return null; });
  if (p) { fic = { path: p, nom: p.split(/[\\/]/).pop() }; propre = t; garde(); pied(); log('ok', 'Équations enregistrées : ' + p); }
}
/** Le .jed du texte affiché. */
const jed = async () => { await maj(); while (enCours) await new Promise(r => setTimeout(r, 20)); return invoke('logigal_jed'); };
async function creeJed() {
  let t; try { t = await jed(); } catch (e) { return refus(e); }
  const p = await G.saveOut('save_file', { name: base() + '.jed', bytes: octets(t), kind: 'jed' }).catch(refus); if (p) log('ok', `Fusibles de la ${R.puce.nom} enregistrés : ${p}`);
}
async function versPuce() {
  let t; try { t = await jed(); } catch (e) { return refus(e); }
  const c = puceTop(R.puce.nom); if (!c || G.occupe() || !await G.quitteTampon()) return;
  G.pickChip(c); const mal = await G.loadIntoBuffer(base() + '.jed', null, new TextEncoder().encode(t)); if (mal) return refus(mal); window.GC_ATELIERS.va('programmation');
}

/* ---------- ouverture et fermeture ---------- */
const appli = document.getElementById('programmation'), gal = document.getElementById('gal');
let prete = null;
async function prepare() {
  const l = await invoke('logigal_puces'); F = Object.fromEntries(l.familles.map(f => [f.nom, f])); REFS = l.references;
  let g = null; try { g = JSON.parse(localStorage.getItem(CLE_TEXTE)); } catch (e) { /* premier lancement */ }
  if (typeof g?.t === 'string') { $('src').value = g.t; fic = g.fic || fic; propre = g.propre ?? g.t; }
  else { propre = (await exemples())[0][1]; $('src').value = propre; }
  await maj();
}
const exemples = () => invoke('logigal_exemples', { langue: window.GC_I18N.code });
async function ouvre() {
  try { await (prete ??= prepare()); } catch (e) { prete = null; return log('err', 'LogiGAL : ' + e); }
  appli.hidden = true; gal.hidden = false; API.actif = true; dessine(); pied(); if (vue === 'code') $('src').focus({ preventScroll: true });
}
function ferme() { fermeAc(); $('menu').hidden = true; gal.hidden = true; appli.hidden = false; API.actif = false; G.retour(); }
const aide = () => { vue = 'langage'; dessine(); $('vue').scrollTop = 0; };
/** Clavier quand la fenêtre est ouverte. Rend vrai si la touche est prise. */
function touche(e) {
  const k = e.key.toLowerCase(), c = e.ctrlKey && !e.altKey;
  if (e.key === 'F1') aide();
  else if (c && k === 'e') window.GC_ATELIERS.va('programmation'); else if (c && k === 'o') ouvreFic(); else if (c && k === 's') sauve(e.shiftKey);
  else if (e.key === 'Escape') { $('menu').hidden = true; return; }
  else if (/^F([2-9]|10)$/.test(e.key) || c && /^[fgkbip]$/.test(k)) { /* touches de la programmation, sans effet ici */ }
  else return;
  e.preventDefault();
}

$('neuf').onclick = neuf; $('ouvre').onclick = ouvreFic; $('sauve').onclick = () => sauve(false); $('sous').onclick = () => sauve(true); $('jed').onclick = creeJed; $('envoi').onclick = versPuce;
/** Menu sous un bouton du ruban. `html` : des boutons data-x ; `prend` reçoit celui qui est choisi. */
let menuDe = null;
function menu(bouton, html, prend) {
  const m = $('menu'), b = bouton.getBoundingClientRect(); if (!m.hidden && menuDe === bouton) { m.hidden = true; return; }
  menuDe = bouton; m.innerHTML = html; m.style.left = Math.min(b.left, innerWidth - 240) + 'px'; m.style.top = b.bottom + 4 + 'px'; m.hidden = false; m.querySelector('button:not(:disabled)').focus();
  m.onclick = ev => { const x = ev.target.closest('[data-x]'); if (!x) return; m.hidden = true; prend(+x.dataset.x); };
}
$('ex').onclick = async e => {
  const b = e.currentTarget, l = await exemples();
  menu(b, l.map(([n], i) => `<button data-x="${i}" data-notr>${esc(n)}</button>`).join(''), async i => { if (await quitte()) charge(l[i][1]); });
};
$('relit').onclick = e => {
  const g = G.jedTampon();
  menu(e.currentTarget, `<button data-x="0">Un fichier .jed...</button><button data-x="1"${g ? '' : ' disabled'}>${g ? `Le tampon (${esc(g.nom)})` : 'Le tampon : pas de GAL dedans'}</button>`, i => i ? relitTampon() : ouvreJed());
};
addEventListener('pointerdown', e => { if (!e.target.closest('#lg-menu,#lg-ex,#lg-relit')) $('menu').hidden = true; });
for (const [i, c] of [['annule', 'undo'], ['refait', 'redo']]) { $(i).onpointerdown = e => e.preventDefault(); $(i).onclick = () => { if (vue !== 'code') { vue = 'code'; dessine(); } $('src').focus({ preventScroll: true }); document.execCommand(c); }; }
$('horl').onclick = () => geste('horloge'); $('zero').onclick = () => geste('repos');
$('src').oninput = e => {
  const t = $('src'); if (t.value !== t.value.normalize('NFC') && !e.isComposing) { const p = t.value.slice(0, t.selectionStart).normalize('NFC').length; t.value = t.value.normalize('NFC'); t.setSelectionRange(p, p); }
  foc = -1; change(); if (e.inputType === 'insertText' && !e.isComposing && !insere || e.inputType === 'deleteContentBackward' && !$('ac').hidden) { propose(false); frappe = true; } else { frappe = false; fermeAc(); }
};
$('src').onblur = () => { frappe = false; setTimeout(fermeAc, 120); }; $('src').onclick = () => { frappe = false; fermeAc(); pied(); }; $('src').onkeyup = e => { if (/^(Arrow|Home|End|Page)/.test(e.key) && $('ac').hidden) pied(); }; $('ed').onscroll = fermeAc;
$('src').onkeydown = e => {
  if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); propose(true); return; }
  if (!$('ac').hidden) {
    const n = acL.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); acI = (acI + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; montreAc(); return; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); prendAc(acI); return; }
    if (e.key === 'Escape') { e.stopPropagation(); frappe = false; fermeAc(); return; }
    if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) fermeAc();
  }
  if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); insere = true; insert(e.target, '  '); insere = false; }
};
$('bas').onclick = e => { const b = e.target.closest('[data-v]'); if (b) { vue = b.dataset.v; dessine(); $('vue').scrollTop = 0; if (vue === 'code') $('src').focus({ preventScroll: true }); else $('bas').querySelector('[aria-selected=true]').focus(); } };
$('vue').onclick = e => { const b = e.target.closest('[data-l]'); if (b) va(+b.dataset.l, +(b.dataset.c || 0)); };
$('ac').onpointerdown = e => { const d = e.target.closest('[data-i]'); if (d) { e.preventDefault(); prendAc(+d.dataset.i); } };
$('tri').onclick = e => { const b = e.target.closest('[data-g]'); if (b) { reg().tri = b.dataset.g; G.saveSettings(); liste(); $('liste').scrollTop = 0; } };
$('cherche').oninput = liste; $('filtre').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { coul = b.dataset.c; liste(); } };
$('liste').onclick = e => {
  const f = e.target.closest('[data-e]'), l = $('liste'), y = l.scrollTop, h = l.scrollHeight;
  if (f) { const n = f.dataset.e, a = reg().favs, i = a.indexOf(n); if (i < 0) a.push(n); else a.splice(i, 1); G.saveSettings(); liste(); l.scrollTop = y ? y + l.scrollHeight - h : 0; return; }
  const b = e.target.closest('[data-p]'); if (!b) return;
  const t = texte(), re = /^([ \t]*(?:puce|chip)\b)[^#\n]*/im, m = re.exec(t), n = b.dataset.p, x = $('src'), av = vue; vue = 'code'; $('ed').hidden = false; x.focus({ preventScroll: true });
  if (m) { x.setSelectionRange(m.index, m.index + m[0].length); insert(x, `${m[1]} ${n}${/\s*$/.exec(m[0])[0]}`); } else { x.setSelectionRange(0, 0); insert(x, `${mot('puce', 'chip')} ${n}\n`); }
  vue = av; l.scrollTop = y;
};
$('insp').onclick = e => {
  const b = e.target.closest('[data-b],[data-h]'); if (!b || R.erreurs) return; const q = b.dataset.h ? '[data-h]' : `[data-b="${b.dataset.b}"]`;
  (b.dataset.h ? geste('horloge') : geste('niveau', { signal: +b.dataset.b, valeur: !R.vue.v[b.dataset.b] })).then(() => $('insp').querySelector(q)?.focus());
};
$('insp').onchange = async e => {
  const g = noms.get(e.target.dataset.g || ''); if (!g) return; const s = e.target.value.trim().replace(/^\$/, '0x'), v = Number(s);
  if (s && Number.isInteger(v) && v >= 0) for (const [k, i] of g.sig.entries()) await geste('niveau', { signal: i, valeur: Math.floor(v / g.poids[k]) % 2 === 1 }); else brochage();
};

const API = window.GC_LOGIGAL = { actif: false, ouvre, ferme, touche, aide, async recoit(f, o) { await (prete ??= prepare()); if (!await quitte()) return; const mal = recoit(f, o); if (!mal) await window.GC_ATELIERS.va('gal'); return mal; } };
})();
