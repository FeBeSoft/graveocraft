/* GravéoCraft - atelier Mémoire : comparer deux lectures, séparer ou recombiner des octets, remplir une grosse puce, tenir ses lectures.
   Aucun programmateur n'est utile ici. Une lecture rangée est une image .gci de Documents\GraveoCraft, avec sa fiche (src/lectures.rs). */
(function () {
'use strict';
const G = window.GC_APP, M = window.GCMemoire, F = window.GCFile, { invoke, esc, tr, log } = G, $ = i => document.getElementById('me-' + i), boite = document.getElementById('memoire');
const h = (v, n = 2) => v.toString(16).toUpperCase().padStart(n, '0'), nb = n => n.toLocaleString('fr-FR'), ko = n => n >= 1024 ? `${nb(n / 1024)} Ko` : `${nb(n)} octets`;
const ico = n => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const MAXI = 16 << 20;
const PAGES = [['comparer', 'Comparer', 'compare', 'Comparer deux lectures octet par octet'], ['pair', 'Pair / impair', 'pair', 'Séparer un fichier en deux ou quatre puces, ou les recombiner'], ['grosse', 'Grosse puce', 'gros', 'Mettre plusieurs ROM dans une seule puce'], ['lectures', 'Mes lectures', 'carte', 'Les lectures rangées et leur fiche']];
const PUCES = [['27C512', 64], ['27C010 / 29F010', 128], ['27C020 / 29F002', 256], ['27C040 / SST39SF040', 512]];
const CHAMPS = ['nom', 'machine', 'repere', 'puce', 'date', 'avec'];
/** Ce que l'atelier affiche ; les emplacements contiennent des identifiants de lectures. */
const E = { page: 'comparer', cmp: [null, null], ecarts: false, z: 0, sens: 'decouper', n: 2, src: [null], parts: [null, null, null, null], ordre: 0, puce: 3, place: 64, roms: [], rep: true, act: 0, sel: null, filtre: '' };

/* ===================== les lectures ===================== */
let L = [], compte = 0;
const lec = id => L.find(l => l.id === id) || null;
const jour = t => { const x = new Date(t); return isNaN(x) ? '' : x.toLocaleDateString('sv'); };
const dfr = x => x ? x.split('-').reverse().join('/') : '';
const compteOctets = l => { l.taille = l.data.length; l.crc = h(F.crc32(l.data), 8); l.som = h(F.checksum(l.data), 4); };
const sansExt = f => f.replace(/\.[^.]+$/, '');
/** Fiche d'une image .gci ; les images d'avant l'atelier donnent au moins la puce, la date et le programmateur. */
function lisInfos(l, m, fichier) {
  const f = m.fiche || {}; l.infos = m;
  Object.assign(l, { nom: f.nom || sansExt(fichier), machine: f.machine || '', repere: f.repere || '', puce: f.puce ?? m.chip?.name ?? '', date: f.date ?? jour(m.created), avec: f.avec ?? m.programmer?.name ?? '', notes: m.notes || '' });
  return l;
}
/** Ajoute une lecture qui n'est pas encore sur le disque. */
function ajoute(r) {
  const l = { id: 'x' + ++compte, chemin: null, infos: null, nom: '', machine: '', repere: '', puce: '', date: jour(Date.now()), avec: '', notes: '', ...r };
  compteOctets(l); L.push(l); return l;
}
/** Relit le dossier : garde les lectures déjà chargées, retire celles qui n'y sont plus. */
async function relis() {
  const [bonnes, non] = await invoke('lectures_liste');
  const rangees = bonnes.map(({ chemin, fichier, infos }) => {
    const l = L.find(x => x.chemin === chemin) || { id: 'x' + ++compte, chemin, data: null };
    const b = infos.buffer || {}, crc = b.crc32 == null ? '' : h(b.crc32, 8);
    if (l.data && crc !== l.crc) l.data = null;   // changée par un autre écran
    if (!l.data) Object.assign(l, { taille: b.size || 0, crc, som: b.sum == null ? '' : h(b.sum, 4), sha: null, abime: false });
    return lisInfos(l, infos, fichier);
  });
  L = [...L.filter(l => !l.chemin), ...rangees];
  if (non.length) log('warn', `Images .gci illisibles, laissées de côté : ${non.join(', ')}`);
}
/** Lit les données d'une lecture rangée, la première fois qu'on s'en sert. */
async function charge(l) {
  if (!l || l.data) return;
  const { data } = F.parseImage(await invoke('lecture_lire', { chemin: l.chemin })), crc = l.crc;
  if (!data.length) throw new Error('image sans données');
  l.data = data; compteOctets(l); l.abime = !!crc && crc !== l.crc;
}
const image = l => F.makeImage({ app: { name: 'GraveoCraft', version: G.version() }, programmer: null, chip: null, source: null, marks: [], ...l.infos, notes: l.notes, fiche: ficheDe(l) }, l.data);
const ficheDe = l => Object.fromEntries(CHAMPS.map(c => [c, l[c]]));
/** Écrit une lecture dans le dossier. */
async function range(l) {
  const { chemin } = await invoke('lecture_ranger', { nom: l.nom, texte: image(l) });
  l.chemin = chemin; log('ok', 'Lecture rangée : ' + chemin); return l;
}
/* une modification de fiche à la fois, dans l'ordre de la frappe */
let file = Promise.resolve();
const gardeFiche = l => file = file.then(async () => {
  if (!l.chemin) return;
  const j = JSON.parse(await invoke('lecture_lire', { chemin: l.chemin })); j.notes = l.notes; j.fiche = ficheDe(l);
  await invoke('lecture_modifier', { chemin: l.chemin, texte: JSON.stringify(j, null, 2) + '\n' });
  l.infos = { ...l.infos, notes: j.notes, fiche: j.fiche }; G.ficheChangee(l.chemin, j.fiche, j.notes);
}).catch(e => rate('Fiche non enregistrée', e));

/* ===================== messages ===================== */
let tb = 0;
function bulle(t) { $('bulle').textContent = t; $('bulle').hidden = false; clearTimeout(tb); tb = setTimeout(() => { $('bulle').hidden = true; }, 6000); }
const rate = (quoi, e) => { const m = tr(String(e?.message || e)); log('err', `${quoi} : ${m}`); bulle(`${tr(quoi)} : ${m}`); };

/* ===================== emplacements ===================== */
const nbPlaces = () => PUCES[E.puce][1] / E.place;
const cases = () => ({ comparer: E.cmp, pair: E.sens === 'decouper' ? E.src : E.parts, grosse: E.roms })[E.page] || null;
const nbCases = () => ({ comparer: 2, pair: E.sens === 'decouper' ? 1 : E.n, grosse: nbPlaces() })[E.page] || 0;
const libre = () => { for (let k = 0; k < nbCases(); k++) if (!lec(cases()[k])) return k; return null; };
const pose = (k, id) => { cases()[k] = id; E.z = 0; };

/* ===================== ruban ===================== */
const bt = (act, lbl, ic, t, o = {}) => `<button class="tb${o.pri ? ' primary' : ''}" data-a="${act}" ${o.on == null ? '' : `aria-pressed="${o.on}"`} ${o.off ? 'disabled' : ''} title="${t}"><svg class="big" aria-hidden="true"><use href="#i-${ic}"/></svg><span class="lbl">${lbl}</span></button>`;
const grp = (t, b) => `<div class="tgroup"><span class="glabel">${t}</span><div class="row">${b}</div></div>`;
function ruban() {
  const p = E.page, res = resultat(), nd = D ? D.zones.length : 0, l = lec(E.sel);
  $('ruban').innerHTML = grp('Travail', PAGES.map(([i, t, c, d]) => bt('page:' + i, t, c, d, { on: p === i })).join(''))
    + grp('Fichier', bt('ouvrir', 'Ouvrir', 'open', 'Ouvrir un fichier .bin, .hex ou .gci (Ctrl O), ou le déposer dans la fenêtre')
      + `<div class="tbsplit">${bt('enreg', 'Enregistrer', 'save', 'Enregistrer en .bin dans le dossier des lectures (Ctrl S)', { off: !res })}<button class="tbarrow" data-a="sous" ${res ? '' : 'disabled'} aria-haspopup="menu" title="Enregistrer sous...">${ico('down')}</button></div>`
      + bt('tampon', 'Vers tampon', 'write', 'Mettre dans le tampon et passer à la programmation', { off: !res, pri: 1 }))
    + ({ comparer: () => grp('Comparaison', bt('inverse', 'Inverser', 'swap', 'Échanger A et B', { off: !E.cmp.some(lec) }) + bt('zprec', 'Précédent', 'prev', 'Zone précédente (Alt ↑)', { off: !nd }) + bt('zsuiv', 'Suivant', 'next', 'Zone suivante (Alt ↓)', { off: !nd }) + bt('ecarts', 'Écarts seuls', 'filtre', 'Ne montrer que les lignes qui diffèrent', { on: E.ecarts, off: !nd })),
      pair: () => grp('Sens', bt('sens:decouper', 'Séparer', 'pair', 'Un fichier complet vers deux ou quatre puces', { on: E.sens === 'decouper' }) + bt('sens:recombiner', 'Recombiner', 'file', 'Deux ou quatre puces vers un fichier complet', { on: E.sens !== 'decouper' }) + bt('permuter', 'Permuter', 'swap', 'Échanger les octets deux à deux', { off: !res })),
      grosse: () => grp('Image', bt('ranger', 'Ranger', 'carte', 'Garder l\'image dans mes lectures', { off: !res }) + bt('vider', 'Vider', 'x', 'Libérer tous les emplacements', { off: !E.roms.some(lec) })),
      lectures: () => grp('Fiche', bt('ranger-sel', 'Ranger', 'carte', 'Écrire cette lecture et sa fiche dans le dossier des lectures', { off: !l || l.chemin }) + bt('vers-cmp', 'Comparer', 'compare', 'Mettre cette lecture en A', { off: !l }) + bt('dossier', 'Dossier', 'ext', 'Ouvrir le dossier des lectures') + bt('suppr', 'Retirer', 'trash', 'Retirer la lecture : le fichier va à la corbeille', { off: !l })) })[p]();
}

/* ===================== choix d'une lecture, dans chaque emplacement ===================== */
const cherche = q => L.filter(l => !q || [l.nom, l.machine, l.repere, l.puce, l.crc, l.som, l.notes].join(' ').toLowerCase().includes(q));
const slot = (k, lettre, vide, cls = '', style = '') => { const l = lec(cases()[k]);
  return `<button class="emp${l ? ' plein' : ''}${cls}" style="${style}" data-s="${k}" aria-haspopup="listbox"><span class="l" data-notr>${lettre}</span><span>${l ? `<b data-notr>${esc(l.nom)}</b><small>${ko(l.taille)} · somme ${l.som} · CRC ${l.crc}</small>` : `<b>${vide}</b><small>Choisir une lecture</small>`}</span>${ico('down')}</button>`; };
let ouvert = null;
function choix(k) {
  ouvert = k; fermeSous(); const r = boite.querySelector(`.emp[data-s="${k}"]`), c = $('choix'); r.classList.add('act');
  c.innerHTML = `<label class="search">${ico('find')}<input id="me-q" placeholder="Machine, puce, repère, CRC" aria-label="Chercher une lecture" spellcheck="false"></label><div class="liste" id="me-liste" role="listbox"></div><div class="bas"><button class="ghost" data-a="ouvrir">${ico('open')}<span>Ouvrir un fichier</span></button>${lec(cases()[k]) ? `<button class="ghost" data-a="libere">${ico('x')}<span>Libérer</span></button>` : ''}</div>`;
  c.hidden = false; const b = r.getBoundingClientRect(), w = Math.min(Math.max(b.width, 340), 620), sous = innerHeight - b.bottom - 14, sur = b.top - 14, bas = sous > 300 || sous >= sur;
  Object.assign(c.style, { width: w + 'px', left: Math.max(8, Math.min(b.left, innerWidth - w - 8)) + 'px', maxHeight: Math.min(480, bas ? sous : sur) + 'px', top: bas ? b.bottom + 5 + 'px' : '', bottom: bas ? '' : innerHeight - b.top + 5 + 'px' });
  liste(); $('q').oninput = liste; $('q').focus({ preventScroll: true }); c.querySelector('.lec.on')?.scrollIntoView({ block: 'nearest' });
}
const fermeChoix = () => { $('choix').hidden = true; ouvert = null; boite.querySelectorAll('.emp.act').forEach(x => x.classList.remove('act')); };
function liste() {
  const g = new Map(), c = cases();
  for (const l of cherche($('q').value.trim().toLowerCase())) { const m = !l.chemin ? '1' : l.machine ? '0' + l.machine : '2'; g.has(m) || g.set(m, []); g.get(m).push(l); }
  const marque = l => { let o = ''; for (let k = 0; k < nbCases(); k++) if (c[k] === l.id) o += `<span class="mk" data-notr>${E.page === 'comparer' ? 'AB'[k] : k + 1}</span>`; return o; };
  const titre = m => m === '1' ? '<span>Pas encore rangées</span>' : m === '2' ? '<span>Sans machine</span>' : `<span data-notr>${esc(m.slice(1))}</span>`;
  $('liste').innerHTML = [...g].sort(([x], [y]) => (x[0] === '1' ? -1 : y[0] === '1' ? 1 : x.localeCompare(y, 'fr'))).map(([m, ls]) => `<div class="fam">${titre(m)}<small>${ls.length}</small></div>` + ls.map(l => `<button class="lec${c[ouvert] === l.id ? ' on' : ''}" role="option" aria-selected="${c[ouvert] === l.id}" data-l="${l.id}"><b><u data-notr>${esc(l.nom)}</u>${marque(l)}</b><small><span data-notr>${[l.repere, l.puce].filter(Boolean).map(x => esc(x) + ' · ').join('')}</span><span>${ko(l.taille)}</span><span data-notr> · ${l.som}</span></small></button>`).join('')).join('')
    || (L.length ? '<p class="rien">Aucune lecture ne correspond.</p>' : '<p class="rien">Aucune lecture pour l\'instant. Ouvre un fichier, ou range le tampon depuis l\'atelier Programmation.</p>');
}
const vide = (t, d) => `<div class="vide">${ico('mem')}<b>${t}</b><span>${d}</span></div>`;

/* ===================== comparer ===================== */
let D = null, rangs = null, bpl = 16, ascii = false;
const HL = 22;   // hauteur d'une ligne, comme dans memoire.css
function comparer() {
  const [A, B] = E.cmp.map(lec); D = A && B ? M.comparer(A.data, B.data) : null;
  $('centre').innerHTML = `<div class="emps">${slot(0, 'A', 'Première lecture')}${slot(1, 'B', 'Deuxième lecture')}</div>` + (D ? '<div class="hh mono" id="me-hh"></div><div class="zone"><div class="vs mono" id="me-vs" tabindex="0" aria-label="Contenu des deux lectures"><div></div></div><div class="plan" id="me-plan" title="Où sont les écarts : clique pour y aller"></div></div><div class="pied" id="me-pied"></div>' : vide('Il faut deux lectures', 'Choisis-les dans les menus A et B, juste au-dessus.'));
  if (!D) { $('droite').innerHTML = ''; return; }
  const large = $('centre').clientWidth; bpl = large < 740 ? 8 : 16; ascii = large > 1130; rangs = null;
  const max = Math.max(A.data.length, B.data.length), n = D.diffs.length, nz = D.zones.length;
  if (E.ecarts && nz) { const r = new Set(); for (const z of D.zones) for (let i = Math.floor(z.debut / bpl) - 1; i <= Math.floor(z.fin / bpl) + 1; i++) if (i >= 0 && i * bpl < D.n) r.add(i); rangs = [...r].sort((a, b) => a - b); }
  const t = Array.from({ length: bpl }, (_, i) => h(i)).join(' ');
  $('hh').innerHTML = `<span>${tr('Adr.')}</span><span>${t}</span><span>${t}</span>`;
  $('plan').innerHTML = D.zones.slice(0, 600).map(z => `<i style="top:${z.debut / D.n * 100}%;height:${(z.fin - z.debut) / D.n * 100}%"></i>`).join('');
  $('vs').firstChild.style.height = (rangs ? rangs.length : Math.ceil(max / bpl)) * HL + 'px';
  $('vs').onscroll = lignes; lignes(); if (nz) zone(Math.min(E.z, nz - 1), true);
  // jamais « 100 % » quand un octet change
  const pc = n ? Math.min(99.999, 100 * (1 - n / D.n)) : 100;
  $('pied').innerHTML = `<span>Partie commune : <b>${nb(D.n)}</b></span><span>Identiques : <b>${pc.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} %</b></span><span>Alt ↑ zone précédente, Alt ↓ zone suivante</span>`;
  const dg = M.diagnostic(A.data, B.data, D);
  $('droite').innerHTML = (n ? `<div class="grand err">${nb(n)}</div><p>${n > 1 ? 'octets différents' : 'octet différent'}</p>` : D.reste ? '<div class="grand">Même début</div><p>La partie commune est identique.</p>' : '<div class="grand ok">Identiques</div><p>Les deux lectures ont le même contenu.</p>')
    + [A, B].filter(l => l.abime).map(abime).join('')
    + (dg.length ? '<h3>Ce que ça évoque</h3>' + dg.map(x => `<div class="note"><b>${x.t}</b><span>${x.d}</span></div>`).join('') : '')
    + (n ? `<h3>Zones : ${nb(nz)}</h3>` + D.zones.slice(0, 200).map((z, k) => `<button class="zl${k === E.z ? ' on' : ''}" data-z="${k}"><span class="mono">${h(z.debut, 5)}${z.fin > z.debut ? ' - ' + h(z.fin, 5) : ''}</span>${z.nb === 1 ? `<small class="mono">${h(A.data[z.debut])} → ${h(B.data[z.debut])}</small>` : `<small>${nb(z.nb)} octets</small>`}</button>`).join('') + (nz > 200 ? `<p>${nb(nz - 200)} zones de plus, à parcourir avec Suivant.</p>` : '') : '');
}
const abime = l => `<div class="note mal"><b>Fichier abîmé ?</b><span data-notr>${esc(l.nom)}</span><span>Le contenu ne correspond plus à la somme notée dans le fichier.</span></div>`;
/** Dessine seulement les lignes visibles. */
function lignes() {
  const v = $('vs'); if (!v || !D) return;
  const [a, b] = E.cmp.map(i => lec(i).data), tot = rangs ? rangs.length : Math.ceil(Math.max(a.length, b.length) / bpl), z = D.zones[E.z];
  const d = Math.max(0, Math.floor(v.scrollTop / HL) - 4), f = Math.min(tot, d + Math.ceil(v.clientHeight / HL) + 10);
  const car = c => c > 31 && c < 127 ? esc(String.fromCharCode(c)) : '.';
  const cote = (x, y, o, c) => {
    let t = '', s = ''; const change = i => i < y.length && x[i] !== y[i];
    for (let i = o; i < o + bpl; i++) {
      t += (i >= x.length ? '<s>--</s>' : change(i) ? `<i class="${c}">${h(x[i])}</i>` : x[i] === 255 ? '<s>FF</s>' : h(x[i])) + ' ';
      if (ascii && i < x.length) s += change(i) ? `<i class="${c}">${car(x[i])}</i>` : car(x[i]);
    }
    return ascii ? t + ' ' + s : t;
  };
  let t = '';
  for (let k = d; k < f; k++) { const r = rangs ? rangs[k] : k, o = r * bpl; t += `<div class="hr${z && o <= z.fin && o + bpl > z.debut ? ' cur' : ''}${rangs && k && rangs[k - 1] !== r - 1 ? ' saut' : ''}"><span>${h(o, 5)}</span><span>${cote(a, b, o, 'a')}</span><span>${cote(b, a, o, 'b')}</span></div>`; }
  v.firstChild.innerHTML = `<div style="position:absolute;top:${d * HL}px;left:0;right:0">${t}</div>`;
}
/** Va à la zone d'écarts k (en boucle). */
function zone(k, doux) {
  if (!D?.zones.length) return; E.z = (k + D.zones.length) % D.zones.length;
  const r = Math.floor(D.zones[E.z].debut / bpl), i = rangs ? rangs.indexOf(r) : r, v = $('vs');
  v.scrollTop = Math.max(0, i * HL - v.clientHeight / 3); lignes();
  if (!doux) boite.querySelectorAll('.zl').forEach((e, j) => { e.classList.toggle('on', j === E.z); if (j === E.z) e.scrollIntoView({ block: 'nearest' }); });
}

/* ===================== pair / impair ===================== */
const noms = n => n === 2 ? ['pair', 'impair'] : ['octet 0', 'octet 1', 'octet 2', 'octet 3'];
const hexc = (d, o, n, f) => Array.from({ length: Math.min(n, Math.max(0, d.length - o)) }, (_, i) => `<span class="${f(o + i)}">${h(d[o + i])}</span>`).join(' ');
const asc = (d, o, n) => Array.from(d.slice(o, o + n), c => c > 31 && c < 127 ? String.fromCharCode(c) : '.').join('');
const recomb = o => { const p = E.parts.slice(0, E.n).map(i => lec(i).data); return M.recombiner(o ? p.reverse() : p); };
const sommes = d => `<p>${ko(d.length)} · somme ${h(F.checksum(d), 4)} · CRC ${h(F.crc32(d), 8)}</p>`;
function pair() {
  const n = E.n, seg = `<div class="regl"><span>Puces côte à côte</span><span class="seg">${[[2, '2 (16 bits)'], [4, '4 (32 bits)']].map(([v, t]) => `<button data-a="n:${v}" class="${v === n ? 'on' : ''}" aria-pressed="${v === n}">${t}</button>`).join('')}</span></div>`;
  if (E.sens === 'decouper') {
    const l = lec(E.src[0]);
    $('centre').innerHTML = `<div class="emps un">${slot(0, ico('file'), 'Fichier complet à séparer')}</div>${seg}<div class="pad" id="me-pad"></div>`; $('droite').innerHTML = '';
    if (!l) { $('pad').innerHTML = vide('Choisis le fichier à séparer', 'Par exemple une image 16 bits complète, à graver dans deux puces de 8 bits.'); return; }
    const p = Math.max(0, M.passage(l.data)) & ~15, out = M.decouper(l.data, n), lib = n === 2 ? ['Pair', 'Impair'] : ['Octet 0', 'Octet 1', 'Octet 2', 'Octet 3'];
    $('pad').innerHTML = `<h2>Chaque couleur part dans un fichier</h2><div class="src mono">${[0, 1, 2].map(r => p + r * 16).filter(a => a < l.data.length).map(a => `<s>${h(a, 5)}</s>  ${hexc(l.data, a, 16, i => 'p' + i % n)}  <s>${esc(asc(l.data, a, 16))}</s>`).join('\n')}</div><div class="sorties">${out.map((o, k) => `<div class="sortie"><h2 class="p${k}">${lib[k]}</h2>${sommes(o)}<div class="src mono">${hexc(o, p / n, 8, () => 'p' + k)}</div><div class="bts"><button class="ghost" data-a="rang-part:${k}">${ico('carte')}<span>Ranger</span></button><button class="ghost" data-a="tamp-part:${k}">${ico('write')}<span>Vers tampon</span></button></div></div>`).join('')}</div>`;
    $('droite').innerHTML = '<h2>Quelle puce va où ?</h2>' + (n === 2 ? '<table><thead><tr><th>Processeur</th><th>D0-D7</th><th>D8-D15</th></tr></thead><tbody><tr><td>68000</td><td class="p1">impair</td><td class="p0">pair</td></tr><tr><td>8086</td><td class="p0">pair</td><td class="p1">impair</td></tr></tbody></table><h3>Pour s\'y retrouver</h3><div class="note"><span>« Pair » veut dire adresses paires (0, 2, 4...). Sur les cartes, les étiquettes disent souvent EVEN et ODD, ou HI et LO.</span></div>'
      : '<table><thead><tr><th>Processeur</th><th>D0-D7</th><th>D24-D31</th></tr></thead><tbody><tr><td>68020</td><td class="p3">octet 3</td><td class="p0">octet 0</td></tr><tr><td>80386</td><td class="p0">octet 0</td><td class="p3">octet 3</td></tr></tbody></table>') + `<div class="bts"><button class="prim" data-a="rang-tout">${ico('carte')}<span>${n === 2 ? 'Ranger les 2 fichiers' : 'Ranger les 4 fichiers'}</span></button></div>`;
    return;
  }
  const p = E.parts.slice(0, n).map(lec), manque = p.filter(x => !x).length, attend = n === 2 ? ['Fichier pair', 'Fichier impair'] : ['Octet 0', 'Octet 1', 'Octet 2', 'Octet 3'];
  $('centre').innerHTML = `<div class="emps">${p.map((_, k) => slot(k, k + 1, attend[k])).join('')}</div>${seg}<div class="pad" id="me-pad"></div>`; $('droite').innerHTML = '';
  if (manque) { $('pad').innerHTML = vide('Il manque des fichiers', 'Choisis-les dans les menus, juste au-dessus.'); return; }
  const vues = [0, 1].map(recomb), v = vues[E.ordre], pos = M.passage(v), suite = [...Array(n).keys()].map(k => k + 1), debut = Math.max(0, pos) & ~15;
  $('pad').innerHTML = `<h2>Dans quel ordre le texte se lit-il ?</h2><div class="sorties haut">${vues.map((x, o) => `<button class="sortie ordre" data-a="ordre:${o}" aria-pressed="${E.ordre === o}"><h2 data-notr>${(o ? suite.slice().reverse() : suite).join(' + ')}</h2>${pos < 0 ? '<span class="txt">Pas de texte dans ce fichier</span>' : `<span class="txt mono">${esc(asc(x, pos, 48))}</span>`}</button>`).join('')}</div><div class="sortie res"><h2>Fichier recombiné</h2>${sommes(v)}<div class="src mono">${[0, 1, 2].map(r => debut + r * 16).filter(a => a < v.length).map(a => `<s>${h(a, 5)}</s>  ${hexc(v, a, 16, i => 'p' + (E.ordre ? n - 1 - i % n : i % n))}`).join('\n')}</div></div>`;
  $('droite').innerHTML = (new Set(p.map(x => x.data.length)).size > 1 ? '<h2>Tailles inégales</h2><div class="note mal"><span>Les fichiers n\'ont pas la même longueur. Les trous sont remplis par FF, vérifie que ce sont les bons.</span></div>'
    : '<h2>Prêt à graver</h2><div class="note"><span>Si aucun ordre ne donne un texte lisible, les fichiers ne vont sans doute pas ensemble.</span></div>') + `<div class="bts"><button class="prim" data-a="ranger">${ico('carte')}<span>Ranger le résultat</span></button></div>`;
}

/* ===================== grosse puce ===================== */
const imageGrosse = () => M.regrouper(PUCES[E.puce][1] * 1024, E.place * 1024, Array.from({ length: nbPlaces() }, (_, k) => lec(E.roms[k])?.data || null), E.rep);
function grosse() {
  const n = nbPlaces(), K = PUCES[E.puce][1], T = K * 1024, P = E.place * 1024, r = imageGrosse(), pris = Array.from({ length: n }, (_, k) => lec(E.roms[k])).filter(Boolean).length;
  E.act = Math.min(E.act, n - 1);
  $('centre').innerHTML = `<div class="regl"><label><span>Puce</span><select id="me-puce" data-notr>${PUCES.map(([t, k], i) => `<option value="${i}" ${i === E.puce ? 'selected' : ''}>${t} - ${k} ${tr('Ko')}</option>`).join('')}</select></label><label><span>Emplacements</span><select id="me-place" data-notr>${[8, 16, 32, 64, 128, 256].filter(k => K / k >= 2 && K / k <= 32).map(k => `<option value="${k}" ${k === E.place ? 'selected' : ''}>${K / k} × ${k} ${tr('Ko')}</option>`).join('')}</select></label><label><input type="checkbox" id="me-rep" ${E.rep ? 'checked' : ''}><span>Répéter les petites ROM dans leur emplacement</span></label></div><div class="pad"><div class="gp">${Array.from({ length: n }, (_, k) => { const l = lec(E.roms[k]), x = l ? (E.rep ? P : l.data.length) / P * 100 : 0; return `<div class="gs"><span class="mono">${h(k * P, 5)}</span>${slot(k, k + 1, 'Libre (FF)', (r.err.includes(k) ? ' trop' : '') + (k === E.act ? ' vu' : ''), `--p:${Math.min(100, x)}%`)}<div><button class="iconbtn" data-a="haut:${k}" title="Monter" ${k ? '' : 'disabled'}>${ico('prev')}</button><button class="iconbtn" data-a="bas:${k}" title="Descendre" ${k < n - 1 ? '' : 'disabled'}>${ico('next')}</button><button class="iconbtn" data-a="ote:${k}" title="Libérer l'emplacement" ${l ? '' : 'disabled'}>${ico('x')}</button></div></div>`; }).join('')}</div></div>`;
  const l = lec(E.roms[E.act]), cop = l && E.rep ? P / M.pow2(l.data.length) : 1;
  $('droite').innerHTML = `<div class="grand${r.err.length ? ' err' : ''}" data-notr>${pris} / ${n}</div><p>emplacements remplis</p>` + r.err.map(k => `<div class="note mal"><b>Trop grande pour l'emplacement ${k + 1}</b><span>Agrandis les emplacements, ou libère celui-ci.</span></div>`).join('')
    + `<h3>Pour démarrer sur l'emplacement ${E.act + 1}</h3><div class="cav">${M.lignes(T, P, E.act).reverse().map(x => `<div class="cv${x.niveau ? ' h' : ''}"><span class="mono">${x.ligne}</span><div><i></i></div><span>${x.niveau ? '5 V' : 'masse'}</span></div>`).join('')}</div><p>Niveaux à câbler sur les adresses hautes de la grosse puce, avec des cavaliers ou des interrupteurs.</p>${cop > 1 ? `<div class="note"><b>Cette ROM y est ${cop} fois</b><span>La machine la trouve quel que soit l'état des adresses qu'elle n'utilise pas.</span></div>` : ''}${r.err.length || !pris ? '' : `<h3>Image complète</h3><dl class="ck"><dt>Taille</dt><dd>${ko(T)}</dd><dt>Somme</dt><dd class="mono">${h(F.checksum(r.image), 4)}</dd><dt>CRC-32</dt><dd class="mono">${h(F.crc32(r.image), 8)}</dd></dl>`}`;
}

/* ===================== mes lectures ===================== */
const rangees = () => cherche(E.filtre.trim().toLowerCase()).map(l => `<tr data-l="${l.id}" class="${l.id === E.sel ? 'on' : ''}"><td><button data-notr>${esc(l.nom)}</button>${l.chemin ? '' : ' <span class="badge s1">pas rangée</span>'}</td><td data-notr>${esc(l.machine)}</td><td data-notr>${esc(l.repere)}</td><td data-notr>${esc(l.puce)}</td><td>${ko(l.taille)}</td><td data-notr>${dfr(l.date)}</td><td class="mono">${l.som}</td><td class="mono">${l.crc}</td></tr>`).join('') || `<tr><td colspan="8">${L.length ? 'Aucune lecture ne correspond.' : 'Aucune lecture pour l\'instant. Ouvre un fichier, ou range le tampon depuis l\'atelier Programmation.'}</td></tr>`;
function lectures() {
  $('centre').innerHTML = `<div class="regl"><label class="search">${ico('find')}<input id="me-filtre" value="${esc(E.filtre)}" placeholder="Machine, puce, repère, CRC" aria-label="Chercher une lecture" spellcheck="false"></label></div><div class="pad"><table><thead><tr>${['Nom', 'Machine', 'Repère', 'Puce', 'Taille', 'Lue le', 'Somme', 'CRC-32'].map(t => `<th>${t}</th>`).join('')}</tr></thead><tbody id="me-rangees">${rangees()}</tbody></table></div>`;
  $('filtre').oninput = e => { E.filtre = e.target.value; $('rangees').innerHTML = rangees(); };
  fiche();
}
async function fiche() {
  const l = lec(E.sel); if (!l) { $('droite').innerHTML = L.length ? vide('Aucune fiche', 'Choisis une lecture.') : ''; return; }
  const memes = l.crc ? L.filter(x => x !== l && x.crc === l.crc && x.taille === l.taille) : [], c = (k, t, y = 'text') => `<label><span>${t}</span><input data-c="${k}" type="${y}" value="${esc(l[k])}" spellcheck="false"></label>`;
  $('droite').innerHTML = `<h2>Fiche de la lecture</h2>${l.abime ? abime(l) : ''}<div class="f">${c('nom', 'Nom')}${c('machine', 'Machine')}<div class="deux">${c('repere', 'Repère sur la carte')}${c('puce', 'Puce')}${c('date', 'Lue le', 'date')}${c('avec', 'Lue avec')}</div><label><span>Notes</span><textarea data-c="notes">${esc(l.notes)}</textarea></label></div>${l.chemin ? '' : `<div class="bts"><button class="prim" data-a="ranger-sel">${ico('carte')}<span>Ranger</span></button></div>`}<h3>Contenu</h3><dl class="ck"><dt>Taille</dt><dd>${nb(l.taille)} octets</dd><dt>Somme</dt><dd class="mono">${l.som}</dd><dt>CRC-32</dt><dd class="mono">${l.crc}</dd><dt>SHA-1</dt><dd class="mono" id="me-sha">${l.sha || '...'}</dd></dl><h3>Doublons</h3><div class="note">${memes.length ? `<b>Même contenu que :</b><span data-notr>${memes.map(x => esc(x.nom)).join(', ')}</span>` : '<span>Aucune autre lecture n\'a ce contenu.</span>'}</div>`;
  if (!l.sha && l.data) l.sha = [...new Uint8Array(await crypto.subtle.digest('SHA-1', l.data))].map(v => h(v)).join('').toLowerCase();
  if (E.sel === l.id && $('sha')) $('sha').textContent = l.sha || '-';
}

/* ===================== résultat de la page ===================== */
const suite = (l, plus) => ({ nom: `${l.nom.replace(/, (complet|complete)$/, '')}, ${tr(plus)}`, machine: l.machine });
/** Ce que la page donne à enregistrer, à ranger ou à mettre dans le tampon : { nom, data } ou null. */
function resultat() {
  if (E.page === 'comparer' || E.page === 'lectures') { const l = lec(E.page === 'comparer' ? E.cmp[0] : E.sel); return l?.data ? l : null; }
  if (E.page === 'grosse') { if (!Array.from({ length: nbPlaces() }, (_, k) => lec(E.roms[k])).some(Boolean)) return null; const r = imageGrosse(); return r.err.length ? null : { nom: `Image ${PUCES[E.puce][0].split(' ')[0]}`, puce: PUCES[E.puce][0], data: r.image, notes: Array.from({ length: nbPlaces() }, (_, k) => lec(E.roms[k]) && `${h(k * E.place * 1024, 5)} : ${lec(E.roms[k]).nom}`).filter(Boolean).join('\n') }; }
  if (E.sens === 'decouper') { const l = lec(E.src[0]); return l?.data ? l : null; }
  const p = E.parts.slice(0, E.n).map(lec);
  return p.every(x => x?.data) ? { ...suite({ ...p[0], nom: p[0].nom.replace(/,? *(pair|impair|octet \d|even|odd|byte \d)$/i, '') || p[0].nom }, 'complet'), data: recomb(E.ordre), notes: tr('Recombiné :') + ' ' + p.map(x => x.nom).join(' + ') } : null;
}
const partie = k => { const l = lec(E.src[0]); return { ...suite(l, noms(E.n)[k]), data: M.decouper(l.data, E.n)[k], notes: tr('Tiré de :') + ' ' + l.nom }; };
/** Les fichiers qu'« Enregistrer » écrit : un seul, ou un par puce quand on sépare. */
const sorties = () => E.page === 'pair' && E.sens === 'decouper' ? noms(E.n).map((_, k) => partie(k)) : [resultat()];

async function enregistre() {
  if (!resultat()) return;
  const ch = []; let deja = true;
  for (const r of sorties()) { const x = await invoke('lecture_bin', { nom: r.nom, octets: Array.from(r.data) }); ch.push(x.chemin); deja &&= x.deja; log('ok', (x.deja ? 'Déjà enregistré : ' : 'Fichier enregistré : ') + x.chemin); }
  const f = ch.map(c => c.split(/[\\/]/).pop()).join(', '); bulle(deja ? `Déjà dans le dossier des lectures : ${f}` : `Enregistré dans le dossier des lectures : ${f}`);
}
async function enregistreSous(kind) {
  for (const r of sorties()) {
    const o = kind === 'hex' ? new TextEncoder().encode(F.toIntelHex(r.data)) : kind === 'gci' ? new TextEncoder().encode(image(complete(r))) : r.data;
    const p = await G.saveOut('save_file', { name: `${r.nom.replace(/[<>:"/\\|?*]/g, '_')}.${kind}`, bytes: Array.from(o), kind }).catch(e => log('err', e)); if (!p) return;
    log('ok', 'Fichier enregistré : ' + p);
  }
}
const complete = r => ({ infos: null, machine: '', repere: '', puce: '', date: jour(Date.now()), avec: '', notes: '', ...r });
/** Met des octets dans le tampon de Programmation, sans jamais les couper en silence. */
async function versTampon(r) {
  if (!r || G.occupe()) return;
  const n = r.data.length, c = G.puce(), sienne = r.infos?.chip && G.puceCle(r.infos.chip.key);
  const prend = sienne && sienne.size === n && c?.size !== n ? sienne : null;
  if (!prend && !(c?.size >= n)) return void await G.dialog({ title: 'Choisis d\'abord la puce', message: `${tr('Il faut une puce assez grande dans l\'atelier Programmation.')}<br>${tr('À loger :')} <b>${ko(n)}</b>`, buttons: [['Fermer', null]] });
  if (!await G.quitteTampon()) return;
  if (prend) G.pickChip(prend);
  const mal = await G.loadIntoBuffer(r.nom + '.bin', null, r.data); if (mal) return rate('Tampon', mal);
  window.GC_ATELIERS.va('programmation');
}

/* ===================== affichage ===================== */
let tour = 0;
const utiles = () => E.page === 'lectures' ? [lec(E.sel)] : Array.from({ length: nbCases() }, (_, k) => lec(cases()[k]));
/** Redessine la page, après avoir lu les données qui manquent. */
async function tout() {
  const moi = ++tour; fermeChoix(); fermeSous();
  for (const l of utiles()) try { await charge(l); } catch (e) {
    if (E.page === 'lectures') l.data = null; else { const c = cases(); for (let k = 0; k < nbCases(); k++) if (c[k] === l.id) c[k] = null; }
    rate(l.nom, e);
  }
  if (moi !== tour) return;
  D = null; ({ comparer, pair, grosse, lectures })[E.page](); ruban();
  const sans = L.filter(l => !l.chemin).length;
  $('etat').innerHTML = `<span class="dot"></span><b>Mémoire</b><span>Lectures rangées : ${L.length - sans}</span>${sans ? `<span>Pas encore rangées : ${sans}</span>` : ''}`;
}

/* ===================== actions ===================== */
const fermeSous = () => { $('sous').hidden = true; };
const garde = async (r, voir) => { const l = await range(ajoute(complete(r))); if (voir) { E.sel = l.id; E.page = 'lectures'; } await tout(); return l; };
const echange = (k, j) => { [E.roms[k], E.roms[j]] = [E.roms[j], E.roms[k]]; E.act = j; return tout(); };
const ACT = {
  page(v) { E.page = v; E.act = 0; return tout(); },
  ouvrir() { return ouvreFichier(ouvert); }, libere() { pose(ouvert, null); return tout(); }, dossier: async () => invoke('open_path', { target: await invoke('lectures_dossier') }),
  enreg: enregistre,
  sous() {
    const m = $('sous'); if (!m.hidden) return fermeSous();
    const b = boite.querySelector('.tbsplit').getBoundingClientRect(), x = sorties().length > 1;
    m.innerHTML = `<button role="menuitem" data-a="sousf:bin">${x ? 'Enregistrer chaque fichier sous...' : 'Enregistrer sous...'}<kbd>Ctrl Maj S</kbd></button><button role="menuitem" data-a="sousf:hex">Enregistrer en Intel HEX (.hex)...</button><button role="menuitem" data-a="sousf:gci">Enregistrer une image GravéoCraft (.gci)...</button>`;
    m.style.top = b.bottom + 4 + 'px'; m.style.left = b.left + 'px'; m.hidden = false; m.firstChild.focus();
  },
  sousf(v) { fermeSous(); return enregistreSous(v); },
  tampon: () => versTampon(resultat()), 'tamp-part': k => versTampon(partie(+k)),
  inverse() { E.cmp.reverse(); return tout(); }, zprec() { zone(E.z - 1); }, zsuiv() { zone(E.z + 1); }, ecarts() { E.ecarts = !E.ecarts; return tout(); },
  sens(v) { E.sens = v; return tout(); }, n(v) { E.n = +v; return tout(); }, ordre(v) { E.ordre = +v; return tout(); },
  async permuter() { const r = resultat(), l = ajoute(complete({ ...suite(r, 'permuté'), data: M.permuter(r.data), notes: tr('Octets échangés deux à deux :') + ' ' + r.nom })); E.sens = 'decouper'; E.src[0] = l.id; await tout(); bulle('Octets échangés deux à deux. Le résultat est dans la liste, pas encore rangé.'); },
  async ranger() { await garde(resultat(), true); bulle('Rangé. Complète la fiche à droite.'); }, async 'ranger-sel'() { await range(lec(E.sel)); await tout(); bulle('Rangé dans le dossier des lectures.'); },
  async 'rang-part'(k) { await garde(partie(+k)); bulle('Rangé dans le dossier des lectures.'); }, async 'rang-tout'() { for (const r of sorties()) await garde(r); bulle('Rangé dans le dossier des lectures.'); },
  vider() { E.roms = []; return tout(); }, haut: k => echange(+k, +k - 1), bas: k => echange(+k, +k + 1), ote(k) { E.roms[k] = null; E.act = +k; return tout(); },
  'vers-cmp'() { E.cmp[0] = E.sel; if (E.cmp[1] === E.sel) E.cmp[1] = null; E.page = 'comparer'; E.z = 0; return tout(); },
  async suppr() {
    const l = lec(E.sel);
    if (l.chemin) { if (await G.dialog({ title: 'Retirer la lecture ?', message: `<b data-notr>${esc(l.nom)}</b><br>${tr('Son fichier va à la corbeille de Windows.')}`, buttons: [['Annuler', null], ['Retirer', true]] }) !== true) return; await file; await invoke('lecture_retirer', { chemin: l.chemin }); log('info', 'Lecture mise à la corbeille : ' + l.chemin); }
    const i = L.indexOf(l); L.splice(i, 1); E.sel = (L[i] || L[i - 1])?.id || null; return tout();
  },
};
/** Lance une action ; une erreur se voit toujours. */
const fais = async (a, v) => { try { await ACT[a](v); } catch (e) { rate('Opération impossible', e); } };

/* ===================== fichiers ===================== */
/** Octets d'un fichier, à sa vraie taille ; lève une erreur lisible s'il ne convient pas. */
function decode(nom, o) {
  if (/\.(gci|gcimg)$/i.test(nom)) { const { meta, data } = F.parseImage(new TextDecoder().decode(o)); if (!data.length) throw new Error('image sans données'); return { ...lisInfos({}, meta, nom), data }; }
  if (/\.(jed|gcp|lgl|json)$/i.test(nom)) throw new Error('ce type de fichier s\'ouvre dans l\'atelier Programmation');
  let data = o;
  if (/\.(hex|ihx)$/i.test(nom)) { const t = new TextDecoder().decode(o), { max } = F.parseIntelHex(t, 0); if (max > MAXI) throw new Error('fichier trop grand (16 Mo au plus)'); data = F.parseIntelHex(t, max).data; }
  if (!data.length) throw new Error('fichier vide');
  if (data.length > MAXI) throw new Error('fichier trop grand (16 Mo au plus)');
  return { nom: sansExt(nom), data };
}
/** Fait entrer un fichier dans la liste et dans l'emplacement `k`, sinon dans le premier libre. */
function recoit(f, o, k) {
  const deja = L.find(l => l.chemin && l.chemin === f.path), l = deja || ajoute(decode(f.name, o));
  k ??= libre(); if (cases() && k != null) pose(k, l.id); E.sel = l.id; return l;
}
async function ouvreFichier(k) {
  fermeChoix();
  const f = await G.openWith('Ouvrir une lecture', (x, o) => { try { recoit(x, o, k); } catch (e) { return tr(e.message || String(e)); } }, [['Lectures', ['bin', 'gci', 'hex', 'ihx', 'rom', 'eep', 'gcimg']], ['Tous les fichiers', ['*']]]);
  if (f) await tout();
}
async function depose(chemins, k) {
  const non = [];
  for (const path of chemins) try { recoit({ name: path.split(/[\\/]/).pop(), path }, Uint8Array.from(await invoke('read_file', { path })), k); k = null; } catch (e) { non.push(`${path.split(/[\\/]/).pop()} (${tr(e.message || String(e))})`); }
  await tout(); if (non.length) { log('warn', `Fichiers refusés : ${non.join(', ')}`); bulle(`Fichiers refusés : ${non.join(', ')}`); }
}
/** Range le tampon de Programmation avec sa fiche, puis montre la fiche à compléter. */
async function rangeTampon(meta, data) {
  await relis(); const c = meta.chip, d = jour(Date.now());
  const l = await range(ajoute({ nom: meta.source ? sansExt(meta.source) : `${c.name} ${d}`, puce: c.name, avec: meta.programmer?.name || '', notes: meta.notes || '', infos: meta, data: data.slice(), ...meta.fiche }));
  E.page = 'lectures'; E.sel = l.id; await window.GC_ATELIERS.va('memoire'); $('droite').querySelector('[data-c=machine]')?.focus(); bulle('Rangé. Complète la fiche à droite.');
}

/* ===================== souris et clavier ===================== */
boite.addEventListener('click', e => {
  const x = s => e.target.closest(s), b = x('[data-a]'), l = x('[data-l]'), c = x('[data-s]'), z = x('[data-z]');
  if (!x('.me-sous') && b?.dataset.a !== 'sous') fermeSous();
  if (c) { const k = +c.dataset.s; if (ouvert === k) return fermeChoix(); fermeChoix(); if (E.page === 'grosse' && E.act !== k) { E.act = k; return void tout().then(() => choix(k)); } return choix(k); }
  if (b) { if (!b.disabled) { const [a, v] = b.dataset.a.split(':'); fais(a, v); } return; }
  if (l) { if (ouvert != null) pose(ouvert, l.dataset.l); else E.sel = l.dataset.l; return void tout(); }
  if (z) return zone(+z.dataset.z);
  if (!x('#me-choix')) fermeChoix();
  if (x('#me-plan') && D?.zones.length) { const r = $('plan').getBoundingClientRect(), p = (e.clientY - r.top) / r.height * D.n; let k = 0; D.zones.forEach((q, i) => { if (Math.abs(q.debut - p) < Math.abs(D.zones[k].debut - p)) k = i; }); zone(k); }
});
boite.addEventListener('change', e => {
  const c = e.target.dataset.c, l = lec(E.sel);
  if (c && l) { l[c] = e.target.value; if (c === 'nom' && !l.nom.trim()) l.nom = e.target.value = l.puce || tr('Sans nom'); gardeFiche(l); $('rangees').innerHTML = rangees(); return; }
  if (e.target.id === 'me-puce') { E.puce = +e.target.value; while (nbPlaces() > 32) E.place *= 2; while (nbPlaces() < 2) E.place /= 2; }
  else if (e.target.id === 'me-place') E.place = +e.target.value; else if (e.target.id === 'me-rep') E.rep = e.target.checked; else return;
  tout();
});
/** Clavier quand l'atelier est ouvert. Rend vrai quand Programmation ne doit rien en faire. */
function touche(e) {
  const k = e.key.toLowerCase(), c = e.ctrlKey && !e.altKey;
  if (e.key === 'Escape') { if (ouvert == null && $('sous').hidden) return false; const o = ouvert; fermeSous(); fermeChoix(); if (o != null) boite.querySelector(`.emp[data-s="${o}"]`)?.focus(); }
  else if (e.key === 'F1') G.openHelp('memoire');
  else if (c && k === 'o') fais('ouvrir'); else if (c && k === 's') { if (resultat()) fais(e.shiftKey ? 'sousf' : 'enreg', 'bin'); }
  else if (c && k === 'e') window.GC_ATELIERS.va('gal');
  else if (ouvert != null && (k === 'arrowdown' || k === 'arrowup')) { const o = [...boite.querySelectorAll('.lec')], i = o.indexOf(document.activeElement) + (k === 'arrowdown' ? 1 : -1); (o[i] || $('q')).focus(); }
  else if (ouvert != null && k === 'enter' && e.target.id === 'me-q') boite.querySelector('.lec')?.click();
  else if (e.altKey && (k === 'arrowdown' || k === 'arrowup') && E.page === 'comparer') zone(E.z + (k === 'arrowdown' ? 1 : -1));
  else if (/^F([2-9]|10)$/.test(e.key) || c && /^[fgkbi]$/.test(k)) { /* touches de la programmation, sans effet ici */ }
  else return true;
  e.preventDefault(); return true;
}
/* fichiers déposés : Windows les confie à l'appli, avec leur chemin et l'endroit */
const vise = p => document.elementFromPoint(p.x / devicePixelRatio, p.y / devicePixelRatio)?.closest('#memoire .emp'), marque = s => boite.querySelectorAll('.emp').forEach(x => x.classList.toggle('drop', x === s));
G.listen('tauri://drag-over', e => { if (API.actif) marque(vise(e.payload.position)); });
G.listen('tauri://drag-leave', () => marque(null));
G.listen('tauri://drag-drop', e => { if (!API.actif || document.getElementById('dlg').classList.contains('open')) return; const s = vise(e.payload.position); marque(null); depose(e.payload.paths, s ? +s.dataset.s : null); });
let large = innerWidth; addEventListener('resize', () => { if (!API.actif || E.page !== 'comparer') return; if (Math.abs(innerWidth - large) > 40) { large = innerWidth; tout(); } else lignes(); });

/* ===================== ouverture et fermeture ===================== */
async function ouvre() {
  document.getElementById('programmation').hidden = true; boite.hidden = false; API.actif = true;
  try { await relis(); } catch (e) { rate('Dossier des lectures', e); }
  await tout();
}
function ferme() { boite.querySelector('[data-c]:focus')?.blur(); fermeChoix(); fermeSous(); $('bulle').hidden = true; boite.hidden = true; document.getElementById('programmation').hidden = false; API.actif = false; G.retour(); }
const API = window.GC_MEMOIRE = { actif: false, ouvre, ferme, touche, rangeTampon };
})();
