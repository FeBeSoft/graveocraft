/* GravéoCraft - assistant « Pas à pas » : préparer, effacer, contrôler, programmer, vérifier.
   Les étapes suivent la famille de la puce. « Suivant » attend que l'étape soit réussie.
   Les données à écrire sont copiées à l'ouverture : l'effacement ne touche pas au tampon. */
(function () {
'use strict';
const G = window.GC_APP, F = window.GCFile, $ = id => document.getElementById(id), { esc } = G;
const ico = n => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const boite = $('pap'), win = $('papWin');
const NEUF = { i: 0, etat: {}, msg: {}, run: false, vus: [], uv: false, aide: false, risque: false, ancien: null, relu: null, pareil: false, reste: 0, essai: null, fini: false };
let P, D, S, tour = 0, bonnes = 0, minuteur = null, p = 0;   // P : puce, D : données à écrire et leur origine, S : état du passage, p : avancement

/** GAL, Flash, W27C512 et AT89C2051 s'effacent ; une EPROM va aux UV ; une EEPROM se réécrit ; une SRAM se teste. */
const famille = c => c.cat === 'SRAM (test)' ? 'sram' : c.cat === 'EPROM' && !c.ops.includes('erase') ? 'uv' : c.ops.includes('erase') && c.cat !== 'Mémoires série' ? 'elec' : 'eeprom';
const serie = () => P.cat === 'Mémoires série';
const vide = d => { const v = F.blank(d.length); return d.every((x, i) => x === v[i]); };
const egal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

function etapes() {
  const f = P.f, l = [['prep', 'Préparer', 'prep']];
  if (f === 'elec') l.push(['eff', 'Effacer', 'erase'], ['vierge', 'Vierge ?', 'blank']);
  if (f === 'uv') { l.push(['vierge', 'Vierge ?', 'blank']); if (S.uv) l.push(['uv', 'Effacer aux UV', 'uv'], ['vierge2', 'Vierge, second contrôle', 'blank']); }
  if (!S.pareil) l.push(['prog', f === 'sram' ? 'Écrire' : 'Programmer', 'write']);
  l.push(['verif', f === 'sram' ? 'Relire' : 'Vérifier', 'verify']);
  if (f === 'sram') l.push(['coupe', 'Retirer', 'off']);
  return l.map(([k, n, i]) => ({ k, n, i }));
}
const cur = () => etapes()[S.i];

/* ===================== textes : titre, consigne, bouton, réussite, détail, aide ===================== */
const TEXTES = {
  prep: () => ['Préparer la puce', 'Place la puce, ferme le levier, puis lance le contrôle. Rien n\'est écrit à cette étape.', 'Contrôler le montage', 'Tout est prêt', 'Tu peux passer à l\'étape suivante.',
    serie() ? 'Le TOP853 ne sait pas tester les contacts de cette petite puce. L\'assistant la lit : si elle est mal placée, la lecture échoue ou ne contient que des FF.' : 'Si une seule broche touche mal, l\'écriture peut paraître bonne et la puce ne marchera pas sur la carte. Tant qu\'un contact manque, l\'assistant ne va pas plus loin.'],
  eff: () => ['Effacer la puce', 'L\'effacement remet tous les bits à 1. L\'ancien contenu de la puce disparaît.', 'Effacer la puce', 'Puce effacée', 'Tes données sont toujours chargées, prêtes à être écrites.',
    P.gal ? 'On efface une GAL même si elle a l\'air vierge : une GAL protégée en lecture se lit elle aussi avec tous ses fusibles à 1. L\'effacement enlève aussi cette protection.' : 'La programmation ne sait que passer des bits de 1 à 0. Sur une puce déjà écrite, l\'ancien et le nouveau contenu se mélangeraient.'],
  vierge: () => ['La puce est-elle vierge ?', 'L\'assistant relit toute la puce et cherche le moindre bit resté à 0.', 'Contrôler', S.pareil ? 'La puce contient déjà tes données' : 'La puce est vierge', S.pareil ? 'Inutile de l\'effacer. Rien ne sera réécrit, mais la vérification reste à faire.' : P.gal ? 'Tous les fusibles sont à 1.' : 'Tous les octets sont à FF.',
    P.f === 'uv' ? 'Une EPROM neuve est vierge. Si celle-ci ne l\'est pas, deux étapes s\'ajoutent : le passage aux UV et un second contrôle.' : 'L\'effacement fait déjà sa propre relecture. Celle-ci repart de zéro, puce rallumée : un bit mal effacé qui revient à 0 se voit ici.'],
  uv: () => ['Effacer aux UV', 'Retire la puce, décolle l\'étiquette de la fenêtre et mets-la dans l\'effaceur, couvercle fermé.', 'Lancer le minuteur', 'Temps écoulé', 'Remets la puce dans le support, encoche vers le levier, et ferme-le.',
    'Le temps dépend de la lampe et de la puce : règle celui qui marche avec ton effaceur, il sera retenu. Les UV abîment les yeux, ne regarde jamais la lampe allumée. Une puce sans fenêtre ne s\'efface pas.'],
  prog: () => P.f === 'sram' ? ['Écrire dans la SRAM', 'Une SRAM perd tout quand on la débranche. Ici, on la teste : on y écrit tes données, puis on les relit.', 'Écrire', 'Écriture terminée', 'La puce reste sous tension pour garder son contenu.', 'Pas d\'effacement ni de contrôle vierge : chaque octet se remplace directement.']
    : ['Programmer la puce', P.f === 'eeprom' ? 'L\'assistant écrit tes données dans la puce. Pas besoin de l\'effacer, chaque octet remplace l\'ancien.' : 'La puce est prête. L\'assistant y écrit tes données.', 'Programmer', 'Écriture terminée', 'Il reste à relire la puce pour être sûr du résultat.',
      P.gal ? 'Le fusible de protection n\'est jamais touché : ta GAL restera lisible.' : P.f === 'eeprom' ? 'Pour cette famille, l\'écriture efface elle-même ce qu\'elle remplace. Les étapes « Effacer » et « Vierge ? » n\'apporteraient rien, elles ne sont donc pas affichées.' : 'Ne débranche pas le programmateur pendant l\'écriture. Tu peux annuler, mais il faudra alors reprendre depuis le début.'],
  verif: () => ['Vérifier le résultat', 'La puce est relue en entier et comparée à tes données. Elle est déclarée bonne seulement si tout est identique.', P.f === 'sram' ? 'Relire et comparer' : 'Vérifier', 'La puce est bonne', 'Tout est identique à tes données.',
    'C\'est la seule étape qui garantit le résultat. Tu ne peux pas la sauter : si tu fermes avant, l\'assistant te rappelle que la puce n\'est pas vérifiée.'],
  coupe: () => ['Couper l\'alimentation', 'La SRAM est encore sous tension. Coupe le courant avant d\'ouvrir le levier.', 'Couper', 'Tu peux retirer la puce', 'L\'alimentation est coupée.', 'Seules les SRAM restent alimentées entre deux opérations. Pour les autres puces, GravéoCraft coupe le courant à chaque fois.'],
};
TEXTES.vierge2 = TEXTES.vierge;

/* ===================== opérations ===================== */
/** Lit toute la puce. */
async function lit() {
  const n = P.size, d = new Uint8Array(n).fill(0xff);
  return await G.operation({ prog: avance, bloc: (o, b) => d.set(b.slice(0, n - o), o) }, async call => { const r = Uint8Array.from(await call({ op: 'read', device: P.key })); return r.length ? r : d; });
}
/** Vérifie les contacts sans lire toute la puce : on arrête la lecture dès son premier bloc. */
async function sonde() {
  let vu = false;
  try { await G.operation({ prog: avance, bloc: () => { if (!vu) { vu = true; G.annuler(); } } }, call => call({ op: 'read', device: P.key })); } catch (e) { if (!vu) throw e; }
}
/** Un défaut de contact n'arrête pas une lecture, il n'est écrit qu'au journal : ici, il arrête tout. */
async function sansDefaut(f) {
  const m = G.repere(), r = await f(), e = G.depuis(m).find(x => x[1] === 'err');
  if (e) { const c = /^Attention, (.+) : la lecture peut être fausse$/.exec(e[2]); throw c ? ['Contact manquant', `${c[1]} : nettoie les broches, replace la puce et recommence`] : new Error(e[2]); }
  return r;
}
const controles = () => [['Programmateur connecté'], ['Données à écrire'], [serie() ? 'La puce répond' : 'Contacts et alimentation'], ...(garde() ? [['Copie de l\'ancien contenu']] : [])];
const garde = () => P.f !== 'sram' && P.f !== 'uv' && G.reglages().papCopie;

const ACTIONS = {
  async prep(vif) {
    const fait = (e = 'ok', t = '') => { S.vus.push([e, t]); listeControles(); };
    try {
      if (!G.connecte()) await G.connecter();
      if (!G.connecte()) throw ['Programmateur introuvable', 'Vérifie le câble USB et son alimentation, puis recommence.'];
      fait(); if (!vif()) return;
      if (vide(D.data)) throw ['Aucune donnée à écrire', 'Le tampon est vide. Ouvre d\'abord un fichier.'];
      fait();
      if (P.f !== 'sram' && !garde()) await sansDefaut(sonde); else S.ancien = await sansDefaut(lit);
      if (!vif()) return;
      fait();
      if (garde()) {
        if (vide(S.ancien)) fait('ok', P.gal ? 'rien à garder, la puce se lit vierge' : 'rien à garder, la puce est vierge');
        else if (egal(S.ancien, D.data)) fait('ok', 'rien à garder, la puce contient déjà tes données');
        else fait('ok', (await G.copieAncien(S.ancien)).deja ? 'déjà rangée' : 'rangée dans l\'atelier Mémoire');
      }
    } catch (e) { S.vus.push(['bad', '']); throw e; }
  },
  async eff() { S.risque = true; G.luSurPuce(null); await G.operation({ prog: avance }, call => call({ op: 'erase', device: P.key })); G.log('ok', 'Effacement terminé'); S.ancien = null; },
  async vierge() {
    const d = await sansDefaut(lit); G.luSurPuce(d); S.ancien = d;
    if (vide(d)) { S.pareil = false; return; }
    if (egal(d, D.data)) { S.pareil = true; return; }
    if (P.f === 'uv') { S.uv = true; throw ['La puce n\'est pas vierge', cur().k === 'vierge2' ? 'Il reste des bits à 0. Repasse-la aux UV un peu plus longtemps.' : 'Elle contient déjà des données. Il faut la passer aux UV avant de la programmer.']; }
    throw ['La puce n\'est pas vierge', 'Des bits sont restés à 0. Reprends depuis le début ; si cela se répète, la puce est sans doute usée.'];
  },
  uv: vif => new Promise(ok => {
    const fin = Date.now() + minutes() * 60000; S.reste = minutes() * 60;
    minuteur = setInterval(() => { if (!vif()) return arreteMinuteur(); S.reste = Math.max(0, (fin - Date.now()) / 1000); if ($('papMin')) $('papMin').textContent = mmss(S.reste); if (!S.reste) { arreteMinuteur(); ok(); } }, 250);
  }),
  async prog() {
    S.risque = true; S.essai = { ok: false, detail: '' }; G.luSurPuce(null);
    await G.operation({ prog: avance }, call => call({ op: 'write', device: P.key, addrs: [], params: { wait: G.reglages().wait } }, D.data));
    G.log('ok', 'Écriture terminée');
  },
  async verif() {
    const d = await sansDefaut(lit); G.luSurPuce(d); S.relu = d;
    const n = d.reduce((s, x, i) => s + (x !== D.data[i]), 0);
    if (n) { G.log('err', `Pas à pas : ${n} octet(s) différent(s) à la vérification`); throw [n === 1 ? '1 octet différent' : `Octets différents : ${n}`, 'Ne monte pas cette puce. Relis-la une fois, un mauvais contact peut suffire. Si la différence reste, reprends depuis le début.']; }
    if (S.essai) S.essai = { ok: true, detail: 'Vérification OK' };
    S.risque = false; S.fini = true; bonnes++;
    G.log('ok', `Pas à pas : ${P.name} vérifiée, identique aux données (${G.somme(d)})`);
  },
  async coupe() { await G.deconnecter(); },
};
ACTIONS.vierge2 = ACTIONS.vierge;
const minutes = () => G.reglages().papUv;
const arreteMinuteur = () => { clearInterval(minuteur); minuteur = null; };
const mmss = s => `${String(Math.ceil(s) / 60 | 0).padStart(2, '0')}:${String(Math.ceil(s) % 60).padStart(2, '0')}`;
/** `f` : part faite, de 0 à 1, donnée par le pilote. */
function avance(f) { p = f; if ($('papBarre')) { $('papBarre').style.width = f * 100 + '%'; $('papBarre').parentNode.classList.toggle('prep', !f); $('papPct').textContent = f ? Math.round(f * 100) + ' %' : 'Préparation…'; } dessine(); }

async function lance() {
  if (S.run || S.etat[cur().k] === 'ok') return;
  const k = cur().k, moi = tour, vif = () => moi === tour;
  delete S.etat[k]; S.run = true; S.vus = []; S.aide = false; p = 0; rend();
  let rate = null;
  try { await ACTIONS[k](vif); }
  catch (e) {
    const m = String(e?.message || e);
    rate = Array.isArray(e) ? e : m === 'opération annulée' ? ['Opération annulée', S.risque ? 'La puce est peut-être à moitié écrite. Reprends depuis le début.' : 'Rien n\'a été écrit.'] : ['L\'étape n\'a pas abouti', m];
    if (vif() && !Array.isArray(e)) G.log('err', `Pas à pas : ${m}`);
    if (S.essai && !S.essai.ok) S.essai.detail = rate[1];
  }
  if (!vif()) return;
  S.run = false; S.etat[k] = rate ? 'bad' : 'ok'; S.msg[k] = rate;
  if (S.quitte) return ferme();
  rend(); (S.etat[k] === 'ok' ? $('papSuiv') : $('papGo'))?.focus();
  if (!rate && G.reglages().papSuite && S.i < etapes().length - 1) {
    await new Promise(r => setTimeout(r, 700));
    if (vif() && !S.run && cur().k === k && !$('dlg').classList.contains('open')) { S.i++; p = 0; rend(); if (cur().k !== 'uv') lance(); }
  }
}

/* ===================== affichage ===================== */
/** Contenu de la puce : une case par fusible pour une GAL, par octet ou groupe d'octets pour une mémoire. */
function dessine() {
  const c = $('papVue'); if (!c) return;
  const st = getComputedStyle(boite), col = n => st.getPropertyValue(n).trim(), k = cur().k, etat = S.etat[k], q = etat ? 1 : p;
  const unites = P.gal ? F.jedecSize(P.size) && P.fus : P.size, L = P.gal ? 48 : unites < 1024 ? 16 : 32, n = Math.min(P.gal ? unites : L * 40, unites), H = Math.ceil(n / L), pas = 240 / L, x = c.getContext('2d');
  c.width = L * pas + 12; c.height = Math.round(H * pas) + 12;
  const par = unites / n, bits = (d, i) => { if (!d) return 0; if (P.gal) return d[i >> 3] >> (i & 7) & 1 ? 0 : 1; const a = Math.floor(i * par), z = Math.max(a + 1, Math.floor((i + 1) * par)); let s = 0; for (let j = a; j < z; j++) if (d[j] !== 0xff) s++; return s / (z - a); };
  const diff = (i) => { if (!S.relu) return false; if (P.gal) return bits(S.relu, i) !== bits(D.data, i); for (let j = Math.floor(i * par); j < Math.max(Math.floor(i * par) + 1, Math.floor((i + 1) * par)); j++) if (S.relu[j] !== D.data[j]) return true; return false; };
  for (let i = 0; i < n; i++) {
    const fait = i < q * n, av = bits(S.ancien, i), b = bits(D.data, i); let cl = '--line', f = 1;
    if (k === 'eff') { if (etat !== 'ok' && av && (i * 7919 % 997) / 997 >= q * (etat ? 0 : 1)) { cl = '--blue'; f = av; } }
    else if (k === 'vierge' || k === 'vierge2') { if (fait && etat) { if (av && !S.pareil) { cl = '--err'; f = av; } else { cl = '--ok'; f = .35; } } else if (fait) { cl = '--ok'; f = .35; } }
    else if (k === 'prog') { if (fait && b) { cl = '--acc'; f = b; } else if (P.f === 'eeprom' && av) { cl = '--blue'; f = av; } }
    else { const ko = etat && diff(i); if (ko) cl = '--err'; else if (fait) { cl = '--ok'; f = b ? .5 + b / 2 : .22; } else if (b) { cl = '--acc'; f = b; } }
    x.globalAlpha = 1; x.fillStyle = col('--line'); const X = 6 + i % L * pas, Y = 6 + (i / L | 0) * pas, w = Math.max(1, pas - 1); x.fillRect(X, Y, w, w);
    if (cl !== '--line') { x.globalAlpha = .35 + .65 * f; if (cl === '--ok' && f < .5) x.globalAlpha = f; x.fillStyle = col(cl); x.fillRect(X, Y, w, w); }
  }
}
const legende = k => S.etat[k] === 'bad' ? (k === 'verif' ? 'Rouge : différent de tes données.' : k === 'prog' ? '' : 'Rouge ou bleu : resté à 0.') : { eff: S.ancien ? 'Bleu : ancien contenu. Gris : effacé.' : 'Gris : effacé.', vierge: 'Vert : relu.', vierge2: 'Vert : relu.', prog: 'Ambre : écrit.', verif: 'Vert : relu, identique à tes données.' }[k];
/** Le support, broche 1 de la puce en face de `pin1`. Levier en bas (réglage par défaut) : le dessin fait un demi-tour, les textes restent droits. */
function support() {
  if (!P.pin1) return '';
  const haut = !!G.reglages().leverTop, m = P.pins / 2, bad = S.etat.prep === 'bad' ? new Set([...String(S.msg.prep?.[1] || '').matchAll(/ZIF (\d+)/g)].map(x => +x[1])) : new Set();
  let s = '', n = '';
  for (let r = 1; r <= 20; r++) for (const [g, z] of [[true, r], [false, 41 - r]]) {
    const y = 20 + r * 14, dans = r >= P.pin1 && r < P.pin1 + m, gauche = g === haut, k = bad.has(z);
    s += `<rect x="${g ? 44 : 128}" y="${y}" width="24" height="9" rx="2" fill="${k ? '#FF7A6E' : dans ? '#D9DEE5' : '#0B2A20'}"/>`;
    n += `<text x="${gauche ? 38 : 158}" y="${haut ? y + 8 : 326 - y - 1}" font-size="8" text-anchor="${gauche ? 'end' : 'start'}" fill="${k ? '#FFD3CE' : '#A9D8C3'}">${z}</text>`;
  }
  const y0 = 16 + P.pin1 * 14, ht = m * 14 + 1, c = y0 + ht / 2, yc = haut ? c : 326 - c;
  return `<svg class="papZif" viewBox="0 0 196 326" aria-hidden="true"><g${haut ? '' : ' transform="rotate(180 98 163)"'}><rect x="18" y="4" width="160" height="318" rx="9" fill="#1F7355"/><path d="M8 12v44" stroke="#5BD69A" stroke-width="5" stroke-linecap="round"/><circle cx="8" cy="58" r="7" fill="#5BD69A"/>${s}<rect x="62" y="${y0}" width="72" height="${ht}" rx="4" fill="#15181D" stroke="#343A44"/><path d="M89 ${y0}a9 9 0 0 0 18 0" fill="#1F7355"/><circle cx="71" cy="${y0 + 9}" r="2.5" fill="#E7E9EC"/></g>${n}<text x="98" y="${yc + 3}" text-anchor="middle" font-size="9" font-weight="600" fill="#E7E9EC">${esc(P.name.slice(0, 13))}</text></svg><div><span>Encoche vers le levier, broche 1 en face de la broche</span> <b data-notr>${P.pin1}</b> <span>du support.</span></div>`;
}
const UV = '<svg viewBox="0 0 200 200" aria-hidden="true"><rect x="12" y="22" width="176" height="156" rx="12" fill="#262B34"/><rect x="26" y="38" width="148" height="124" rx="6" fill="#0D0F13"/><rect x="42" y="50" width="116" height="14" rx="7" fill="#B89BFF"/><path d="M52 66h96l18 74H34z" fill="#8C6BFF" opacity=".28"/><rect x="66" y="138" width="68" height="16" rx="2" fill="#4B515C"/><rect x="88" y="135" width="24" height="6" rx="2" fill="#C9D5EA"/><path d="M70 154v7M84 154v7M98 154v7M112 154v7M126 154v7" stroke="#C4C8CF" stroke-width="3"/></svg>';
const bascule = (id, t, s) => `<button class="papSw" id="${id}" role="switch" aria-checked="${!!G.reglages()[id]}"><i></i><span><b>${t}</b><small>${s}</small></span></button>`;
const ligneControles = () => controles().map(([t], i) => { const [e, d] = S.vus[i] || ['', '']; return `<li class="${e}">${ico(e === 'bad' ? 'bad' : 'ok')}<span>${t}</span>${d ? `<small>${d}</small>` : ''}</li>`; }).join('');
function listeControles() { if ($('papCtl')) $('papCtl').innerHTML = ligneControles(); }
const origine = () => D.nom ? `<span data-notr>${esc(D.nom)}</span>` : D.lue ? 'Dernière lecture de puce' : 'Contenu du tampon';

function rend() {
  const l = etapes(), c = cur(), k = c.k, e = S.etat[k], der = S.i === l.length - 1, t = TEXTES[k]();
  $('papNom').textContent = P.name; $('papNum').textContent = `Étape ${S.i + 1} sur ${l.length}`;
  $('papEtapes').innerHTML = l.map((x, i) => { const q = S.etat[x.k], st = q === 'ok' ? 'Fait' : q === 'bad' ? 'À reprendre' : i === S.i ? (S.run ? 'En cours' : 'À faire') : '';
    return `<li class="${q || ''}${i === S.i ? ' cur' : ''}"${i === S.i ? ' aria-current="step"' : ''}><span class="papP">${ico(q === 'ok' ? 'ok' : q === 'bad' ? 'bad' : x.i)}</span><span><b>${x.n}</b><small>${st}</small></span></li>`; }).join('');
  let g = '', b = '';
  if (k === 'prep' && !e && !S.run) g += `<h3>Ce qui va être écrit</h3><dl><dt>Puce</dt><dd data-notr>${esc(P.maker)} ${esc(P.name)}</dd><dt>Données</dt><dd><span>${origine()}</span>, <span>${esc(G.somme(D.data))}</span></dd>${P.status === 'validee' ? '' : '<dt>État</dt><dd class="papWarn">Même famille qu\'une puce validée, pas encore essayée en vrai</dd>'}</dl>`
    + (P.f === 'elec' || P.f === 'eeprom' ? bascule('papCopie', 'Garder une copie de l\'ancien contenu', 'Lue avant l\'écriture et rangée dans l\'atelier Mémoire') : '') + bascule('papSuite', 'Enchaîner les étapes', 'L\'assistant avance seul et s\'arrête au premier problème');
  if (k === 'prep' && (e || S.run)) g += `<h3>Contrôles</h3><ul id="papCtl">${ligneControles()}</ul>`;
  if (k === 'uv') g += `<div class="papMin" id="papMin">${mmss(S.run ? S.reste : e === 'ok' ? 0 : minutes() * 60)}</div>${!e && !S.run ? `<label class="papDuree"><span>Durée</span><input id="papUv" type="number" min="1" max="90" value="${minutes()}"><span>minutes</span></label>` : ''}`;
  if (S.run && k !== 'uv' && k !== 'coupe') g += '<div class="papJauge"><i id="papBarre"></i></div><div class="mono papPct" id="papPct"></div>';
  if (e === 'ok') g += `<div class="papRes ok" role="status">${ico('ok')}<div><b>${t[3]}</b><span>${t[4]}</span></div></div>`;
  if (e === 'bad') g += `<div class="papRes bad" role="alert">${ico('bad')}<div><b>${esc(S.msg[k][0])}</b><span>${esc(S.msg[k][1])}</span></div></div>`;
  if (e === 'ok' && der) g += `<dl><dt>Puce</dt><dd data-notr>${esc(P.name)}</dd><dt>Données</dt><dd>${origine()}</dd><dt>Relu sur la puce</dt><dd>${esc(G.somme(S.relu))}</dd><dt>Puces bonnes</dt><dd data-notr>${bonnes}</dd></dl>`;
  const passeUv = k === 'vierge' && S.uv && e === 'bad';
  if (!e && !S.run) b = `<button class="papB prim" id="papGo">${ico(c.i)}<span>${t[2]}</span></button>`;
  if (k === 'uv' && S.run) b = '<button class="papB" id="papAssez"><span>Arrêter le minuteur, c\'est fait</span></button>';
  if (e === 'bad' && !passeUv) {
    const neuf = S.risque && k !== 'eff' && k !== 'uv' && P.f !== 'eeprom' && P.f !== 'sram', relire = k === 'verif';
    if (k === 'vierge2') b = `<button class="papB prim" id="papUvBis">${ico('uv')}<span>Repasser aux UV</span></button><button class="papB" id="papGo"><span>Contrôler de nouveau</span></button>`;
    else b = (relire || !neuf ? `<button class="papB prim" id="papGo"><span>${relire ? 'Relire' : 'Recommencer'}</span></button>` : '') + (neuf || relire ? `<button class="papB${relire ? '' : ' prim'}" id="papDebut"><span>Reprendre depuis le début</span></button>` : '') + (relire && S.relu ? '<button class="papB" id="papCmp"><span>Voir les différences</span></button>' : '');
  }
  if (k === 'prep' && !S.run && e !== 'ok') b += `<button class="papB" id="papOuvrir">${ico('open')}<span>Ouvrir un fichier</span></button>`;
  if (e === 'ok' && der) b += `<button class="papB" id="papAutre">${ico('prep')}<span>Puce suivante, mêmes données</span></button>`;
  if (b) g += `<div class="papBs">${b}</div>`;
  const fig = k === 'prep' || k === 'coupe' ? support() : k === 'uv' ? UV : `<canvas id="papVue" aria-hidden="true"></canvas><div>${legende(k)}</div>`;
  $('papPage').innerHTML = `<div class="papTete"><div><h2>${t[0]}</h2><p>${t[1]}</p></div><button id="papAide" title="Aide de cette étape (F1)" aria-label="Aide de cette étape (F1)" aria-expanded="${S.aide}">${ico('bulb')}</button></div>${S.aide ? `<div id="papBulle">${t[5]}</div>` : ''}<div class="papCols"><div class="papG">${g}</div><div class="papFig">${fig}</div></div>`;
  const suiv = e === 'ok' || passeUv, info = S.run && k !== 'uv' ? 'Ne retire pas la puce.' : suiv || S.run ? '' : '« Suivant » s\'active quand l\'étape est réussie.';
  $('papPied').innerHTML = `<button class="papB" id="papRet" ${S.i === 0 || S.run || S.risque || S.fini ? 'disabled' : ''}>Retour</button><span>${info}</span>${e === 'ok' && der ? '' : '<button class="papB" id="papNon">Annuler</button>'}<button class="papB prim" id="papSuiv" ${suiv && !S.run ? '' : 'disabled'}>${der ? 'Terminer' : 'Suivant'}</button>`;
  avance(p);
}

/* ===================== ouverture, fermeture ===================== */
function neuf() { tour++; arreteMinuteur(); p = 0; S = { ...NEUF, etat: {}, msg: {}, vus: [], repere: G.repere() }; }
function charge() {
  const c = G.puce(), t = G.tampon(), fus = { 275: 2194, 339: 2706 }[c.size];
  P = { ...c, f: famille(c), gal: F.jedecSize(c.size) && !!fus, fus }; D = t;
}
async function ouvre() {
  if (API.actif || G.occupe() || !G.puce()?.ops.includes('write') || !(await G.quitteSaisie())) return;
  charge(); bonnes = 0; neuf(); G.fermeFenetres();
  win.style.left = win.style.top = ''; boite.hidden = false; $('programmation').inert = true; $('programmation').classList.add('flou'); API.actif = true;
  rend(); $('papGo')?.focus();
}
/** Le rapport d'une puce pas encore validée est proposé en partant, comme après « Programmer ». */
function bilan() { if (S.essai) G.rapport(P.key, S.essai, S.repere); S.essai = null; }
function ferme() {
  tour++; arreteMinuteur(); API.actif = false; boite.hidden = true; $('programmation').inert = false; $('programmation').classList.remove('flou'); G.retour();
  if (P.f === 'sram' && G.sousTension()) G.deconnecter();
  bilan();
}
async function quitte() {
  if (S.quitte) return;
  if (S.risque || S.run) {
    const moi = tour, m = P.f === 'sram' ? 'La SRAM n\'est pas vérifiée. L\'alimentation sera coupée.' : S.risque ? 'La puce n\'est pas vérifiée : son contenu n\'est pas garanti. Tes données restent dans le tampon.' : 'L\'opération en cours sera interrompue.';
    if (await G.dialog({ title: 'Arrêter l\'assistant ?', message: m, buttons: [['Arrêter', true], ['Continuer', null]] }) !== true || moi !== tour) return;
  }
  if (S.run && cur().k !== 'uv') { S.quitte = true; $('papNon').disabled = true; G.annuler(); return; }   // l'assistant se ferme quand le pilote a rendu la main
  ferme();
}
async function autreFichier() {
  const n = G.repereTampon(); await G.ouvrir();
  if (window.GC_ATELIERS.actuel() !== 'programmation' || !G.puce()?.ops.includes('write')) return ferme();
  if (n !== G.repereTampon()) { charge(); neuf(); } rend();
}
boite.addEventListener('click', ev => {
  const id = ev.target.closest('button')?.id; if (!id) return;
  const A = {
    papGo: lance, papNon: quitte, papX: quitte, papOuvrir: autreFichier,
    papSuiv() { if (S.i < etapes().length - 1) { S.i++; p = 0; S.aide = false; rend(); $('papGo')?.focus(); } else ferme(); },
    papRet() { S.i--; rend(); }, papAide() { S.aide = !S.aide; rend(); $('papAide').focus(); },
    papAutre() { bilan(); neuf(); rend(); $('papGo').focus(); }, papDebut() { neuf(); rend(); $('papGo').focus(); },
    papCmp: () => G.compare(D.data, S.relu),
    papUvBis() { for (const x of ['uv', 'vierge2']) delete S.etat[x]; S.i = etapes().findIndex(x => x.k === 'uv'); rend(); },
    papAssez() { tour++; arreteMinuteur(); S.run = false; S.etat.uv = 'ok'; rend(); $('papSuiv').focus(); },
  };
  if (id === 'papCopie' || id === 'papSuite') { G.reglages()[id] = !G.reglages()[id]; G.saveSettings(); rend(); $(id).focus(); }
  else A[id]?.();
});
boite.addEventListener('change', ev => { if (ev.target.id === 'papUv') { G.reglages().papUv = Math.min(90, Math.max(1, Math.round(+ev.target.value) || 6)); G.saveSettings(); rend(); } });
/** Rend vrai si la touche est pour l'assistant ; une fenêtre ouverte devant (comparaison) garde les siennes. */
function touche(e) {
  if (e.key === 'F1') { e.preventDefault(); S.aide = !S.aide; rend(); return true; }
  if (e.key === 'Escape') { if (document.querySelector('.wnd.open')) return false; e.preventDefault(); quitte(); return true; }
  if (/^F\d+$/.test(e.key) || e.ctrlKey) e.preventDefault();
  return true;
}
$('papBar').addEventListener('pointerdown', ev => {
  if (ev.target.closest('button')) return;
  const r = win.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
  const mv = e => { win.style.left = Math.max(80 - r.width, Math.min(innerWidth - 80, e.clientX - dx)) + 'px'; win.style.top = Math.max(0, Math.min(innerHeight - 50, e.clientY - dy)) + 'px'; win.style.translate = 'none'; };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
});
const API = window.GC_PASAPAS = { actif: false, ouvre, touche };
})();
