/* GravéoCraft - interface.
   L'interface ne connaît aucun programmateur : elle reçoit du pilote (DLL) la liste
   des puces, la fiche et les réglages du programmateur, et lui envoie des requêtes
   génériques (read, write, erase, detect…). Brochages et fiches des composants
   viennent de la bibliothèque commune (library\). */
'use strict';
(function () {
const T = window.__TAURI__;
const invoke = (c, a) => T.core.invoke(c, a);
const listen = (e, f) => T.event.listen(e, f);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const h2 = v => v.toString(16).toUpperCase().padStart(2, '0');
const h4 = v => v.toString(16).toUpperCase().padStart(Math.max(4, (S.size - 1).toString(16).length), '0');
const now = () => { const d = new Date(); return d.toLocaleTimeString('fr-FR') + '.' + String(d.getMilliseconds()).padStart(3, '0'); };
const fmtSize = n => !n ? '-' : n >= 1024 ? (n / 1024).toLocaleString('fr-FR') + ' Ko' : n + ' o';
const shortName = c => ((c?.name || '').match(/^[A-Za-z0-9]+/) || [c?.name || ''])[0];
const normName = c => (c?.name || '').toUpperCase().replace(/\s+/g, '');
const STATUS = { validee: ['s0', '● Validée'], famille: ['s1', '◐ Même famille'], a_venir: ['s2', '○ À venir'] };
const stOf = c => STATUS[c?.status] || STATUS.a_venir;
/** Version en clair : « v0.1.0 », et « v0.1.0 bêta 20261226 » pour l'appli. */
const tr = s => window.GC_I18N.t(s);   // texte dans la langue choisie, pour ce qui sort de la page (fichiers, boîtes de Windows, presse-papiers)
const V = v => 'v' + (v || '0.0.0');
const appVer = () => window.GC_I18N.t(V(S.boot.version) + (S.boot.stage ? ' ' + S.boot.stage : ''));
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

/* ===================== état ===================== */
const DEFAULTS = {
  theme: 'dark', driver: null,
  app: { verify: true, onlyDiff: true, wait: 10, autoCompare: true, jobClose: false, report: true, confirm: true, ascii: true, pinColors: true, zifNums: true, leverTop: false, oneScroll: false, papCopie: true, papSuite: false, papUv: 6, logMax: 5000, autoConnect: true, updateAuto: false, dsInternal: true, bpl: 16, group: 1, sumType: 'sum16', heat: true, lang: 'fr',
    serial: { addr: 0, len: 2, fmt: 'le', start: 1, step: 1, next: 1, detect: false } },
  drivers: {}, favorites: {}, recents: {}, lastChip: {}, rapports: {}, openDir: '',
};
const S = {
  boot: null, drv: null, sheet: null, devices: [], byKey: new Map(),
  conn: null, ident: null, busy: false,
  chip: null, size: 0, buf: new Uint8Array(0), bufName: '', modified: false, lastRead: null,
  page: 0, cur: 0, view: 'ascii',
  cmp: null, log: [], settings: structuredClone(DEFAULTS),
  live: null, bufPath: null, bufKind: null,
  sel: null, found: null, marks: [], tpl: null, tplOn: false, proj: null,
};
const PAGE = 512;
/** Langues proposées : [code, nom] (ui/lang/index.json, chargé par i18n.js). */
const LANGS = window.GC_I18N?.langs || [['fr', 'Français']];
const kb = k => k.split(' ').map(x => `<kbd>${x}</kbd>`).join(' ');
const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]); else a[k] = b[k]; } return a; };
let saveTimer = null;
const saveSettings = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => invoke('save_settings', { settings: S.settings }).catch(e => log('err', 'Réglages : ' + e)), 400); };
const A = () => S.settings.app;
const drvSet = () => (S.settings.drivers[S.drv?.id] ??= structuredClone(S.sheet?.defaults || {}));

/* ===================== journal ===================== */
function log(k, m) {
  S.log.push([now(), k, String(m)]);
  const max = A().logMax || 5000;
  if (S.log.length > max) S.log.splice(0, S.log.length - max);
  renderLogBar();
  if ($('wLog').classList.contains('open')) renderLog();
}
function renderLogBar() {
  const l = S.log.filter(x => x[1] !== 'tx' && x[1] !== 'rx').slice(-4);
  $('jlines').innerHTML = l.map(([t, k, m]) => `<div class="jl"><span class="t">${t.slice(0, 8)}</span><span class="k ${k}">${k.toUpperCase()}</span><span class="m">${esc(m)}</span></div>`).join('')
    || '<div class="jl"><span class="t"></span><span></span><span class="m" style="color:var(--dim)">Les échanges avec le programmateur s\'afficheront ici.</span></div>';
  $('logN').textContent = S.log.length;
  const ne = S.log.filter(x => x[1] === 'err').length;
  $('logErr').style.display = ne ? '' : 'none'; $('logErr').textContent = ne;
}
const shown = new Set(['info', 'ok', 'warn', 'err', 'tx', 'rx']);
function renderLog() {
  const q = $('logQ').value.trim().toLowerCase();
  const rows = S.log.filter(l => shown.has(l[1]) && (!q || l[2].toLowerCase().includes(q)));
  const jt = $('jtable'), atEnd = jt.scrollTop + jt.clientHeight >= jt.scrollHeight - 30;
  jt.innerHTML = rows.slice(-3000).map(([t, k, m]) => `<div class="jrow${k === 'err' ? ' err' : ''}"><span class="t">${t}</span><span class="k ${k}">${k.toUpperCase()}</span><span class="m">${esc(m)}</span></div>`).join('');
  if (atEnd) jt.scrollTop = jt.scrollHeight;
  $('logSub').textContent = `${S.log.length} lignes · ${S.conn ? S.conn.name + ' sur ' + S.conn.port : 'non connecté'}`;
}
const logText = () => S.log.map(([t, k, m]) => `${t}  ${k.toUpperCase().padEnd(4)}  ${tr(m)}`).join('\r\n') + '\r\n';
document.querySelectorAll('#wLog .chip').forEach(c => c.onclick = () => { c.classList.toggle('on'); c.classList.contains('on') ? shown.add(c.dataset.k) : shown.delete(c.dataset.k); renderLog(); });
$('logQ').oninput = renderLog;
$('logCopy').onclick = async () => { await navigator.clipboard.writeText(logText()).catch(() => {}); log('info', `Journal copié (${S.log.length} lignes)`); };
$('logSave').onclick = async () => {
  const d = new Date(), z = n => String(n).padStart(2, '0');
  const name = `graveocraft_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}.txt`;
  const p = await saveOut('save_file', { name, bytes: Array.from(new TextEncoder().encode(logText())), kind: 'log' }).catch(e => log('err', e));
  if (p) log('ok', 'Journal enregistré : ' + p);
};
$('logClear').onclick = () => { S.log = []; renderLog(); renderLogBar(); };

/* ===================== bibliothèque (catégorie → marque → composants) ===================== */
const CAT_INFO = {
  'EPROM': ['#8B5CF6', 'EP', 'UV, 27Cxx'], 'EEPROM / FLASH': ['#3B82F6', 'EE', '28Cxx, 29Cxx, 39SFxxx'], 'Mémoires série': ['#10B981', 'SR', 'I²C 24Cxx, MicroWire 93Cxx'],
  'Microcontrôleurs (MPU)': ['#F59E0B', 'µC', '8051, AVR, PIC'], 'PLD / GAL': ['#EF4444', 'PL', 'GAL16V8, 20V8, 22V10'], 'SRAM (test)': ['#64748B', 'RA', '6116, 6264, 62256'],
};
let level = 0, curCat = null, curMaker = null, tab = 'lib';
const favs = () => (S.settings.favorites[S.drv?.id] ??= []);
const recents = () => (S.settings.recents[S.drv?.id] ??= []);
const mix = list => { const n = list.length || 1, a = list.filter(c => c.status === 'validee').length, b = list.filter(c => c.status === 'famille').length;
  return `<span class="mix"><i style="width:${a / n * 100}%;background:var(--ok)"></i><i style="width:${b / n * 100}%;background:var(--warn)"></i></span>`; };
const chipRow = (c, sub, extra = '') => `<button class="row${c.key === S.chip?.key ? ' sel' : ''}${extra}" data-chip="${esc(c.key)}"><span class="st ${stOf(c)[0]}"></span><span class="n">${esc(c.name)}${sub ? `<small style="display:block;color:var(--dim);font-size:11px;font-weight:400">${esc(c.maker)} · ${esc(c.cat)}</small>` : ''}</span>${c.package ? `<span class="pk">${esc(c.package)}</span>` : ''}<span class="starbtn" data-star="1" title="${favs().includes(c.key) ? 'Retirer des favoris' : 'Ajouter aux favoris'}"><svg class="ico star${favs().includes(c.key) ? ' on' : ''}" style="width:14px"><use href="#i-star"/></svg></span></button>`;
/** Puces qui correspondent à la recherche (Set de clés), ou null sans recherche. */
let hits = null, searchView = 'tree';
function computeHits() {
  const q = $('q').value.trim().toLowerCase().replace(/\s+/g, '');
  hits = q ? new Set(S.devices.filter(c => c.name.toLowerCase().replace(/\s+/g, '').includes(q) || (q.length > 2 && c.maker.toLowerCase().startsWith(q))).map(c => c.key)) : null;
}
/** Pendant une recherche, seules les puces trouvées restent dans l'arbre. */
const visibles = f => S.devices.filter(c => (!hits || hits.has(c.key)) && f(c));
const hitBadge = l => hits ? `<span class="hitn" title="${l.length} trouvée${l.length > 1 ? 's' : ''}">${l.length}</span>` : `${mix(l)}<span class="c">${l.length}</span>`;
function renderLib() {
  const cats = [...new Set(visibles(() => true).map(c => c.cat))];
  $('p0').innerHTML = cats.map(cat => { const l = visibles(c => c.cat === cat), [col, ab, hint] = CAT_INFO[cat] || ['#64748B', cat.slice(0, 2).toUpperCase(), ''];
    return `<button class="row cat" data-cat="${esc(cat)}"><span class="sq" style="background:${col}">${ab}</span><span class="n">${esc(cat)}<small>${hint}</small></span>${hitBadge(l)}<svg class="ico chev"><use href="#i-chev"/></svg></button>`; }).join('')
    || `<div class="empty">${hits ? 'Aucune puce ne correspond.' : 'Aucune puce : aucun pilote chargé.'}</div>`;
  if (curCat) {
    const makers = [...new Set(visibles(c => c.cat === curCat).map(c => c.maker))].sort((a, b) => a === 'Générique' ? -1 : b === 'Générique' ? 1 : a.localeCompare(b));
    $('p1').innerHTML = `<div class="sect">${makers.length} marques</div>` + makers.map(m => { const l = visibles(c => c.cat === curCat && c.maker === m);
      return `<button class="row" data-maker="${esc(m)}"><span class="n">${esc(m)}</span>${hitBadge(l)}<svg class="ico chev"><use href="#i-chev"/></svg></button>`; }).join('');
  }
  if (curMaker) {
    const l = visibles(c => c.cat === curCat && c.maker === curMaker);
    $('p2').innerHTML = `<div class="sect">${l.length} composants<span>${l.filter(c => c.status === 'validee').length} validés</span></div>` + l.map(c => chipRow(c, false)).join('');
  }
  $('track').style.transform = `translateX(${-level * 100}%)`;
  $('back').disabled = level === 0;
  const tog = hits ? `<span class="viewtog"><button data-sv="tree" class="${searchView === 'tree' ? 'on' : ''}">Arbre</button><button data-sv="list" class="${searchView === 'list' ? 'on' : ''}">Liste</button></span>` : '';
  $('bc').innerHTML = (hits && level === 0 ? `<b>${hits.size} trouvée${hits.size > 1 ? 's' : ''}</b> · ` : '') + `<button data-lv="0">Bibliothèque</button>` + (level >= 1 ? ` › <button data-lv="1">${esc(curCat)}</button>` : '') + (level >= 2 ? ` › <b>${esc(curMaker)}</b>` : '') + tog;
}
function renderFav() {
  $('track').style.transform = 'none';
  const f = favs().map(k => S.byKey.get(k)).filter(Boolean), r = recents().map(k => S.byKey.get(k)).filter(Boolean);
  $('p0').innerHTML = `<div class="sect">Favoris<span>${f.length}</span></div>` + (f.map(c => chipRow(c, true)).join('') || '<div class="empty">Clique sur l\'étoile d\'une puce pour l\'ajouter.</div>')
    + `<div class="sect">Récents<span>${r.length}</span></div>` + (r.map(c => chipRow(c, true)).join('') || '<div class="empty">Aucune puce utilisée récemment.</div>');
  $('back').disabled = true; $('bc').innerHTML = '<b>Favoris et récents</b>';
}
function renderSearch(q) {
  const l = visibles(() => true).slice(0, 200);
  $('track').style.transform = 'none'; $('back').disabled = true; $('bc').innerHTML = `<b>Recherche « ${esc(q)} »</b> · ${l.length}${l.length === 200 ? '+' : ''} résultat${l.length > 1 ? 's' : ''}<span class="viewtog"><button data-sv="tree">Arbre</button><button data-sv="list" class="on">Liste</button></span>`;
  $('p0').innerHTML = l.length ? l.map(c => chipRow(c, true)).join('') : '<div class="empty">Aucune puce ne correspond.</div>';
}
function refreshLib() {
  computeHits(); const q = $('q').value.trim();
  if (q && (tab === 'fav' || searchView === 'list')) renderSearch(q); else if (tab === 'fav') renderFav(); else renderLib();
}
/** Pendant une recherche en arbre, descend vers la première puce trouvée si elle est seule dans sa catégorie / marque. */
function followHits() {
  if (!hits || tab !== 'lib' || searchView !== 'tree') return;
  const l = S.devices.filter(c => hits.has(c.key)), cats = new Set(l.map(c => c.cat));
  if (cats.size === 1) { curCat = [...cats][0]; level = Math.max(level, 1); const m = new Set(l.filter(c => c.cat === curCat).map(c => c.maker)); if (m.size === 1) { curMaker = [...m][0]; level = 2; } else if (level === 2 && !m.has(curMaker)) level = 1; }
  else if (level >= 1 && !cats.has(curCat)) level = 0;
}
document.querySelector('.side').addEventListener('click', e => {
  const sv = e.target.closest('[data-sv]'); if (sv) { searchView = sv.dataset.sv; refreshLib(); return; }
  const r = e.target.closest('[data-cat],[data-maker],[data-chip],[data-lv]'); if (!r) return;
  if (r.dataset.cat) { curCat = r.dataset.cat; curMaker = null; level = 1; }
  else if (r.dataset.maker) { curMaker = r.dataset.maker; level = 2; }
  else if (r.dataset.lv) level = +r.dataset.lv;
  else if (r.dataset.chip) {
    if (e.target.closest('[data-star]')) { const k = r.dataset.chip, f = favs(), i = f.indexOf(k); i >= 0 ? f.splice(i, 1) : f.push(k); saveSettings(); }
    else if (!S.busy) pickChip(S.byKey.get(r.dataset.chip));
  }
  refreshLib();
});
$('back').onclick = () => { if (level > 0) { level--; refreshLib(); } };
$('q').oninput = () => { computeHits(); followHits(); refreshLib(); };
$('q').onkeydown = e => { if (e.key === 'Enter') { const k = hits && S.devices.find(c => hits.has(c.key))?.key; if (k) { pickChip(S.byKey.get(k)); $('q').value = ''; refreshLib(); } } if (e.key === 'Escape') { $('q').value = ''; refreshLib(); $('q').blur(); } };
const tabs = { fav: $('tabFav'), lib: $('tabLib') };
for (const k in tabs) tabs[k].onclick = () => { tab = k; tabs.fav.classList.toggle('on', k === 'fav'); tabs.lib.classList.toggle('on', k === 'lib'); refreshLib(); };
const focusSearch = () => { tab = 'lib'; tabs.lib.click(); $('q').focus(); $('q').select(); };

/* ===================== brochages (bibliothèque commune) ===================== */
const FN = { adr: ['Adresse', '#F4F4F4'], gnd: ['Masse', '#4C9AFF'], pwr: ['Alimentation', '#FF5A4E'], bus: ['Bus / données', '#3FD58A'], ctl: ['Contrôle', '#B48CFF'], nc: ['Non connectée', '#FFC82C'] };
const fnOf = s => /^(VCC|VDD|VPP)$/.test(s) ? 'pwr' : /^(VSS|GND)$/.test(s) ? 'gnd' : s === 'NC' ? 'nc' : /^A\d+$/.test(s) ? 'adr'
  : /^(SDA|SCL|SK|SCK|DI|DO|SI|SO|[OD]\d+|DQ\d+|I\/O\d+|IO\d+|P\d\.\d.*)$/.test(s) ? 'bus' : 'ctl';
/** Première entrée qui correspond au premier mot du nom (« 24C65 » dans « 24C65 8KX8 »), sinon au nom entier. */
const libFind = (list, c) => {
  const essai = n => (list || []).find(e => { try { return new RegExp(e.match, 'i').test(n); } catch { return false; /* expression invalide */ } });
  return essai((c?.name || '').trim().split(/\s+/)[0]) || essai(normName(c)) || null;
};
const pinoutOf = c => { const p = libFind(S.boot.library.pinouts, c); return p && c && p.pins.length === c.pins ? p : null; };

/* ===================== ZIF 40 ===================== */
for (let n = 1; n <= 40; n++) $('colL').insertAdjacentHTML('beforeend', `<div class="slot" data-z="${n}"><span class="num">${n}</span></div>`);
const PITCH = 19, ZIF_TOP = 48, ZIF_END = 16;   // pas des broches, marges du support côté levier et côté opposé (px)
/** Broches des colonnes gauche et droite, de haut en bas. Levier en bas (TOP853 posé devant soi) : le support fait un demi-tour. */
const zifCols = top => { const a = Array.from({ length: 20 }, (_, i) => i + 1), b = a.map(n => 41 - n); return top ? [a, b] : [[...b].reverse(), [...a].reverse()]; };
/** Haut du boîtier dessiné, en px. */
const icTop = (pins, p1, top) => (top ? ZIF_TOP + (p1 - 1) * PITCH : ZIF_END + (21 - p1 - pins / 2) * PITCH) - 4;
// puce calée dans le support : broche 1 en face de `pin1`, colonne de droite en remontant
const chipPin = (z, pins, p1) => { const half = pins / 2; if (z >= p1 && z < p1 + half) return z - p1 + 1; const r1 = 41 - p1 - half + 1; if (z >= r1 && z <= 41 - p1) return half + (z - r1) + 1; return 0; };
const zifOf = (p, pins, p1) => { const half = pins / 2; return p <= half ? p1 + p - 1 : 41 - p1 - (pins - p); };
/** Placement prouvé : une puce validée utilise le même algorithme, le même boîtier et la même broche 1. */
const placeSure = (c, all) => all.some(d => d.status === 'validee' && d.algo === c.algo && d.pins === c.pins && d.pin1 === c.pin1);
/** Range les broches selon la position du levier. */
function zifSide() {
  const top = !!A().leverTop, zif = document.querySelector('.zif'); if (zif.dataset.lever === (top ? 'top' : 'bottom')) return;
  zif.dataset.lever = top ? 'top' : 'bottom';
  zifCols(top).forEach((ns, i) => $(i ? 'colR' : 'colL').append(...ns.map(n => zif.querySelector(`.slot[data-z="${n}"]`))));
}
let po = null;
function renderZif() {
  zifSide();
  const c = S.chip, pins = c?.pins || 0, p1 = c?.pin1 || 0, ok = pins > 0 && p1 > 0 && pins <= 40;
  po = pinoutOf(c);
  const used = new Set();
  document.querySelectorAll('.slot').forEach(s => { const p = ok ? chipPin(+s.dataset.z, pins, p1) : 0;
    const f = p && po && A().pinColors ? fnOf(po.pins[p - 1]) : '';
    s.className = 'slot' + (p ? ' occ' : '') + (f ? ' f-' + f : '');
    s.querySelector('.num').style.visibility = A().zifNums ? '' : 'hidden';
    if (f) used.add(f); });
  const ic = $('ic'); ic.style.display = ok ? '' : 'none'; $('zifNone').style.display = c && !ok ? '' : 'none';
  if (ok) { const half = pins / 2; ic.style.top = icTop(pins, p1, !!A().leverTop) + 'px'; ic.style.height = (half * PITCH + 3) + 'px';
    ic.style.width = (pins > 20 ? 104 : 96) + 'px'; ic.style.marginLeft = -(pins > 20 ? 52 : 48) + 'px'; }
  $('icPkg').textContent = c?.package || ''; $('icName').textContent = shortName(c);
  $('zifInfo').textContent = ok ? `${c.package || 'DIP-' + pins} · ${p1}-${41 - p1}` : '';
  const est = c && !placeSure(c, S.devices) ? ' <span class="estim">(placement estimé, à vérifier)</span>' : '';
  $('zifNote').innerHTML = ok ? `Encoche vers le levier, broche 1 de la puce en face de la broche <b class="k">${p1}</b> du ZIF.${est} Levier <b id="leverState">${$('lever').classList.contains('up') ? 'ouvert' : 'fermé'}</b>.${gardeTension(c) ? ' <b>Déconnecte avant de la retirer.</b>' : ''}` : 'Choisis une puce dans la bibliothèque.';
  $('flegend').innerHTML = !ok ? '' : po && A().pinColors ? Object.keys(FN).filter(k => used.has(k)).map(k => `<span><i style="background:${FN[k][1]}"></i>${FN[k][0]}</span>`).join('')
    : `<span style="color:var(--dim)">Brochage de ${esc(shortName(c))} pas encore dans la bibliothèque : broches sans couleur.</span>`;
}
/** Le ZIF suit la place disponible (zoom 0,5 à 1,35). */
(() => {
  const wrap = document.querySelector('.zifwrap'), zone = document.querySelector('.zifzone'), host = zone?.parentElement; if (!host) return;
  let busy = false, cur = 1;
  const fit = () => { if (busy) return; busy = true;
    wrap.style.zoom = 1; const h = wrap.offsetHeight, w = wrap.offsetWidth, free = host.clientHeight - host.scrollHeight;
    const z = Math.max(0.5, Math.min(1.35, (h + free - 6) / h, (host.clientWidth - 8) / w));
    cur = Math.abs(z - cur) > 0.02 ? z : cur; wrap.style.zoom = cur; requestAnimationFrame(() => { busy = false; }); };
  const ro = new ResizeObserver(fit); [host, zone.querySelector('.zifnote'), $('flegend')].forEach(x => ro.observe(x)); addEventListener('resize', fit);
})();
const tip = $('tip');
document.querySelectorAll('.slot').forEach(s => {
  s.onmouseenter = () => { const c = S.chip, z = +s.dataset.z, p = c?.pins && c.pin1 ? chipPin(z, c.pins, c.pin1) : 0;
    const sig = p && po ? po.pins[p - 1] : '';
    tip.innerHTML = p ? `ZIF <b>${z}</b> · broche <b>${p}</b>${sig ? ` · <b style="color:${FN[fnOf(sig)][1]}">${esc(sig)}</b> <span style="color:#8B919B">${FN[fnOf(sig)][0].toLowerCase()}</span>` : ''}` : `ZIF <b>${z}</b> · libre`;
    tip.style.display = 'block'; s.classList.add('hl'); };
  s.onmousemove = e => { const w = tip.offsetWidth; tip.style.left = (e.clientX + 14 + w > innerWidth - 8 ? e.clientX - w - 12 : e.clientX + 14) + 'px'; tip.style.top = e.clientY + 12 + 'px'; };
  s.onmouseleave = () => { tip.style.display = 'none'; s.classList.remove('hl'); };
});
$('lever').onclick = () => { $('lever').classList.toggle('up'); const l = $('leverState'); if (l) l.textContent = $('lever').classList.contains('up') ? 'ouvert : place la puce' : 'fermé'; };

/* ===================== vue Datasheet ===================== */
/** Puce dessinée avec ses broches de part et d'autre, couleurs selon la fonction. */
function pinoutView(p, c) {
  const n = p.pins.length, half = n / 2;
  const pin = (k, side) => { const s = p.pins[k - 1], f = fnOf(s);
    return `<div class="pin" style="border-left:3px solid ${side === 'l' ? FN[f][1] : 'var(--line)'};border-right:3px solid ${side === 'r' ? FN[f][1] : 'var(--line)'}" title="Broche ${k} · ${esc(s)} · ${FN[f][0].toLowerCase()}"><span class="no">${k}</span><span class="sig">${esc(s)}</span></div>`; };
  let L = '', Rr = '';
  for (let k = 1; k <= half; k++) L += pin(k, 'l');
  for (let k = n; k > half; k--) Rr += pin(k, 'r');
  return `<div class="pinout${n > 8 ? ' dense' : ''}"><div class="pcol l">${L}</div><div class="pbody"><span>${esc(shortName(c))}</span></div><div class="pcol r">${Rr}</div></div>`;
}
function showInfo(on) {
  $('vtrack').style.transform = on ? 'translateX(-100%)' : 'none';
  $('vInfo').style.display = on ? 'none' : ''; $('vZif').style.display = on ? '' : 'none';
  $('zifInfo').style.display = on ? 'none' : ''; $('insTitle').textContent = on ? 'Datasheet' : 'ZIF 40';
}
$('vInfo').onclick = () => showInfo(true); $('vZif').onclick = () => showInfo(false);
async function renderInfo() {
  const c = S.chip; if (!c) { $('info').innerHTML = '<div class="empty">Aucune puce.</div>'; return; }
  const lib = libFind(S.boot.library.chips, c), p = pinoutOf(c);
  const ds = { local: await invoke('find_datasheet', { names: [lib?.title, shortName(c), c.name].filter(Boolean) }).catch(() => null) };
  if (S.chip !== c) return;
  let img = '';
  if (lib?.image) { const src = await invoke('library_image', { dir: lib._dir, file: lib.image }).catch(() => null); if (src) img = `<div class="pinout" style="display:flex;justify-content:center;padding:10px;border-radius:10px;background:#fff;margin-top:8px"><img src="${src}" alt="Brochage" style="max-width:100%"></div>`; }
  $('info').innerHTML = `
    <div style="display:flex;gap:6px;align-items:center"><span class="badge ${stOf(c)[0]}">${stOf(c)[1]}</span>${c.package ? `<span class="badge s2">${esc(c.package)}</span>` : ''}</div>
    <div class="dsname"><button class="favbtn" id="dsFav" title="${favs().includes(c.key) ? 'Retirer des favoris' : 'Ajouter aux favoris'}"><svg class="ico star${favs().includes(c.key) ? ' on' : ''}"><use href="#i-star"/></svg></button><h2>${esc(c.name)}</h2><span class="grow"></span>
      <button class="dsico" id="dsOpen" title="${ds.local ? 'Ouvrir la datasheet (PDF local) : ' + esc(ds.local) : lib?.datasheet ? 'Ouvrir la datasheet en ligne' : 'Chercher la datasheet en ligne'}"><svg class="ico" style="width:20px;height:20px"><use href="#${ds.local ? (/\.pdf$/i.test(ds.local) ? 'i-pdf' : 'i-file') : lib?.datasheet ? 'i-web' : 'i-find'}"/></svg></button>
      ${ds.local ? '' : '<button class="dsico" id="dsAdd" title="Ajouter ma datasheet (PDF)"><svg class="ico" style="width:20px;height:20px"><use href="#i-pdf"/></svg></button>'}
      <button class="dsico" id="dsDir" title="Ouvrir le dossier de mes datasheets"><svg class="ico" style="width:20px;height:20px"><use href="#i-open"/></svg></button></div><div class="sub">${esc(c.maker)} · ${esc(c.cat)}${c.group && c.group !== c.maker ? ' · ' + esc(c.group) : ''}</div>
    ${lib?.description ? `<p style="margin:0 0 10px;color:var(--ink2)">${esc(lib.description)}</p>` : ''}
    <dl class="kv"><dt>Capacité</dt><dd>${fmtSize(c.size)}</dd><dt>Boîtier</dt><dd>${esc(c.package || '-')}${c.pin1 ? ' · broche 1 en ZIF ' + c.pin1 : ''}</dd>
      <dt>Tension</dt><dd>${c.vcc ? 'VCC ' + String(c.vcc).replace('.', ',') + ' V' : '-'}${c.vpp ? ' · VPP ' + String(c.vpp).replace('.', ',') + ' V' : ''}</dd>
      <dt>Algorithme</dt><dd>${esc(c.algo || '-')}</dd><dt>Opérations</dt><dd>${c.ops.length ? esc(c.ops.join(', ')) : 'aucune pour l\'instant'}</dd>
      ${lib?.equivalents?.length ? `<dt>Équivalences</dt><dd>${esc(lib.equivalents.join(', '))}</dd>` : ''}</dl>
    ${img}
    <div class="grp">Brochage${p ? ' · ' + esc(p.label) : ''} <span style="float:right;text-transform:none;letter-spacing:0;font-weight:400">vue de dessus</span></div>
    ${p ? pinoutView(p, c) : '<div class="nopin">Brochage pas encore dans la bibliothèque (library\\pinouts.json).</div>'}
    ${p?.note ? `<p style="margin:8px 0 0;color:var(--muted);font-size:12px">${esc(p.note)}</p>` : ''}
`;
  $('dsFav').onclick = () => { const f = favs(), i = f.indexOf(c.key); i >= 0 ? f.splice(i, 1) : f.push(c.key); saveSettings(); refreshLib(); renderInfo(); };
  $('dsOpen').onclick = () => openDatasheet(c, ds.local, lib);
  $('dsDir').onclick = () => invoke('datasheet_folder').then(d => invoke('open_path', { target: d })).catch(e => log('err', e));
  if ($('dsAdd')) $('dsAdd').onclick = async () => {
    const p = await invoke('add_datasheet', { name: shortName(c), title: tr('Choisir la datasheet'), label: tr('Document PDF') }).catch(e => { log('err', e); return null; });
    if (p) { log('ok', 'Datasheet ajoutée : ' + p); if (S.chip === c) renderInfo(); }
  };
}

/** Ouvre la datasheet : PDF local dans la visionneuse interne (option) ou externe ; sinon page web. */
async function openDatasheet(c, local, lib) {
  if (local && A().dsInternal && /\.pdf$/i.test(local)) {
    try {
      const bytes = Uint8Array.from(await invoke('read_file', { path: local }));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      $('docFrame').src = url; $('docSub').textContent = local; $('docExt').onclick = () => invoke('open_path', { target: local });
      openWnd('wDoc'); log('info', 'Datasheet : ' + local); return;
    } catch (e) { log('warn', 'Visionneuse interne indisponible : ' + e); }
  }
  const target = local || lib?.datasheet || `https://www.alldatasheet.com/view.jsp?Searchword=${encodeURIComponent(shortName(c))}`;
  invoke('open_path', { target }).catch(e => log('err', e));
  log('info', local ? 'Datasheet locale : ' + local : lib?.datasheet ? 'Datasheet en ligne : ' + target : 'Recherche de la datasheet en ligne : ' + shortName(c));
}

/* ===================== sélection d'une puce ===================== */
function pickChip(c, quiet) {
  if (!c) return;
  if (edit.on) setEdit(false);
  S.chip = c;
  const size = c.size || 0;
  if (size !== S.buf.length) { const nb = new Uint8Array(size).fill(0xff); nb.set(S.buf.slice(0, size)); S.buf = GCFile.trim(nb); clearHist(); }
  S.size = size; S.lastRead = null; S.cmp = null; S.page = 0; S.cur = 0; S.sel = null; S.found = null;
  S.marks = S.marks.filter(m => m.a + m.len <= size);
  const r = recents(), i = r.indexOf(c.key); if (i >= 0) r.splice(i, 1); r.unshift(c.key); r.length = Math.min(r.length, 12);
  S.settings.lastChip[S.drv.id] = c.key; saveSettings();
  curCat = c.cat; curMaker = c.maker; if (!$('q').value) level = 2;
  renderTitle();
  $('chName').textContent = c.name;
  const st = stOf(c); $('chSt').className = 'badge ' + st[0]; $('chSt').textContent = st[1];
  $('chPkg').textContent = c.package || '-';
  $('chSub').textContent = `${c.maker} · ${c.cat} · ${fmtSize(c.size)} · algorithme ${c.algo || '-'}${c.ops.length ? '' : ' · pas encore programmable'}`;
  renderZif(); renderInfo(); renderAll(); refreshLib(); updateButtons();
  if (!S.busy) { jobSet('idle', 'Prêt', `${c.name} · ${fmtSize(c.size)}${c.ops.length ? '' : ' · pas encore programmable'}`, 0); jobAction('', '', null); jobSteps([]); }
  if (!quiet) log('info', `Puce choisie : ${c.cat} › ${c.maker} › ${c.name} (${fmtSize(c.size)}${c.package ? ', ' + c.package : ''})`);
}

/* ===================== tampon : pages, édition ===================== */
const pages = () => Math.max(1, Math.ceil(S.size / PAGE));
const BPL = () => (A().bpl === 32 ? 32 : 16);           // octets par ligne
const GRP = () => ([2, 4].includes(A().group) ? A().group : 1);   // regroupement visuel
/** Liste déroulante des pages : « 3 · 0400 ». Reconstruite seulement si le nombre de pages change. */
function fillPageSel(sel, n, cur) {
  if (sel.options.length !== n) sel.innerHTML = Array.from({ length: n }, (_, i) => `<option value="${i}">${i + 1} · ${h4(i * PAGE)}</option>`).join('');
  sel.value = String(cur);
}
/** Sélection en cours : [début, fin] inclus, ou null. */
const selRange = () => S.sel ? [Math.min(S.sel.a, S.sel.b), Math.max(S.sel.a, S.sel.b)] : null;
/** Signets à afficher, avec les champs du modèle de structure s'il est affiché. */
function overlay() {
  const l = S.marks.map(m => ({ ...m }));
  if (S.tplOn && S.tpl) for (const f of tplFields(S.tpl)) if (!f.bad) l.push({ a: f.a, len: f.len, label: `${S.tpl.name} · ${f.label}`, color: 'var(--violet)', tpl: true });
  return l;
}
function hexRows(data, ref, from, to, opt = {}) {
  const ascii = opt.ascii ?? S.view === 'ascii', bpl = BPL(), g = GRP(), half = bpl / 2;
  const sp = i => i === 0 ? '' : i % half === 0 ? ' gap' : g > 1 && i % g === 0 ? ' gs' : '';
  const main = !!opt.cursor, sel = main ? selRange() : null, fm = main && S.found ? S.found.mask : null;
  let mk = null;
  if (main) { const ov = overlay(); if (ov.length) { mk = new Map(); for (const m of ov) for (let a = Math.max(from, m.a); a < Math.min(to, m.a + m.len); a++) if (!mk.has(a)) mk.set(a, m); } }
  const out = [`<div class="hrow head"><span class="ad">ADR.</span><span class="bytes${g > 1 ? ' grp' : ''}${bpl > 16 ? ' w32' : ''}">`];
  for (let i = 0; i < bpl; i++) out.push(`<span class="b${sp(i)}" style="color:inherit">${bpl > 16 ? h2(i) : h2(i).slice(1)}</span>`);
  out.push('</span>' + (ascii ? `<span class="ascii">${Array.from({ length: bpl }, (_, i) => (i % 16).toString(16).toUpperCase()).join('')}</span>` : '') + '</div>');
  if (opt.before) out.push(`<div style="height:${opt.before}px"></div>`);
  for (let a0 = from; a0 < to; a0 += bpl) {
    let r = `<div class="hrow" data-row="${a0}"><span class="ad">${h4(a0)}</span><span class="bytes${g > 1 ? ' grp' : ''}${bpl > 16 ? ' w32' : ''}">`, asc = '';
    for (let i = 0; i < bpl && a0 + i < to; i++) {
      const a = a0 + i, v = data[a], pend = opt.known && !opt.known[a >> 9];
      let c = 'b' + sp(i) + (pend ? ' pend' : v === 0xff ? ' ff' : v === 0 ? ' z' : ''), extra = '';
      if (!pend && ref && ref[a] !== v && (!opt.refKnown || opt.refKnown[a >> 9])) c += ' diff';
      if (sel && a >= sel[0] && a <= sel[1]) c += ' inSel';
      if (fm && fm[a]) c += ' fnd';
      const m = mk?.get(a); if (m) { c += m.tpl ? ' mk tp' : ' mk'; extra = ` style="--mkc:${m.color}" title="${esc(m.label)}"`; }
      if (main && a === S.cur) c += ' cur';
      r += `<span class="${c}" data-a="${a}"${extra}>${pend ? '··' : h2(v)}</span>`;
      asc += pend ? ' ' : v >= 32 && v < 127 ? esc(String.fromCharCode(v)) : '<span class="x">·</span>';
    }
    // dernière ligne incomplète : cases vides, pour garder la colonne ASCII alignée
    if (ascii) for (let i = to - a0; i < bpl; i++) r += `<span class="b${sp(i)}" style="visibility:hidden">00</span>`;
    out.push(r + '</span>' + (ascii ? `<span class="ascii">${asc}</span>` : '') + '</div>');
  }
  if (opt.after) out.push(`<div style="height:${opt.after}px"></div>`);
  return out.join('');
}
/* ---------- un seul ascenseur : tout le tampon défile, seules les lignes visibles sont dessinées ---------- */
const LIGNE_H = 22, TETE_H = 33, COLLE = 16;   // hauteur d'une ligne, en-tête avec ses marges, partie de l'en-tête qui défile (voir .hrow.head)
/** Position de l'ascenseur qui met la ligne n juste sous l'en-tête. */
const hautLigne = n => n ? n * LIGNE_H + COLLE : 0;
const ligneHaut = top => Math.max(0, Math.round((top - COLLE) / LIGNE_H));
/** Lignes à dessiner [début, fin[ pour une position et une hauteur de vue, avec un peu de marge. */
const lignesVues = (top, h, total) => { const a = Math.max(0, Math.floor((top - TETE_H) / LIGNE_H) - 8); return [Math.min(a, Math.max(0, total - 1)), Math.min(total, Math.ceil((top + h - TETE_H) / LIGNE_H) + 8)]; };
/** Position de l'ascenseur pour voir la ligne n : inchangée si elle est visible, au plus près si elle est voisine, au milieu sinon. */
function montre(top, h, n) {
  const y = TETE_H + n * LIGNE_H, haut = hautLigne(n), bas = y + LIGNE_H + 6 - h;
  if (top <= haut && top >= bas) return top;
  if (top - haut > h || bas - top > h) return Math.max(0, Math.round(y - h / 2));
  return top > haut ? haut : bas;
}
/** Un seul ascenseur choisi dans les options ? */
const oneScroll = () => !!A().oneScroll && S.size > 0;
const vue = { page: -1, cle: '', top: 0 };   // page demandée, taille et octets par ligne au dernier dessin, position posée par l'appli
const vueH = () => $('hex').clientHeight || 600;
function defileA(top) { vue.top = Math.max(0, Math.min(top, TETE_H + Math.ceil(S.size / BPL()) * LIGNE_H + 18 - vueH())); }
function renderPage() {
  S.page = Math.max(0, Math.min(pages() - 1, S.page));
  const un = oneScroll(); $('hexzone').classList.toggle('un', un);
  if (un) { const cle = S.size + '/' + BPL(); if (vue.page !== S.page || vue.cle !== cle) { defileA(hautLigne(S.page * PAGE / BPL())); vue.page = S.page; vue.cle = cle; } }
  else vue.page = -1;
  drawHex(un); renderSegs(); updUndo(); renderInsp();
}
function drawHex(un) {
  const hex = $('hex'), bpl = BPL(), total = Math.ceil(S.size / bpl), [l0, l1] = un ? lignesVues(vue.top, vueH(), total) : [0, 0];
  const from = un ? l0 * bpl : S.page * PAGE, to = un ? Math.min(S.size, l1 * bpl) : Math.min(S.size, from + PAGE), pFrom = S.page * PAGE, pTo = Math.min(S.size, pFrom + PAGE);
  hex.innerHTML = S.size ? hexRows(S.buf, S.cmp && S.cmp.kind === 'chip' && !S.cmp.live ? S.cmp.b : null, from, to, { cursor: true, known: S.live?.target === 'buf' ? S.live.known : null, before: l0 * LIGNE_H, after: (un ? total - l1 : 0) * LIGNE_H })
    : `<div class="hexwrap-empty">${S.chip ? `Taille de ${esc(S.chip.name)} inconnue : le pilote ne la donne pas encore (colonne « taille » de son CSV).` : 'Choisis une puce pour dimensionner le tampon.'}</div>`;
  if (un && hex.clientHeight && hex.scrollTop !== vue.top) { hex.scrollTop = vue.top; vue.top = hex.scrollTop; }
  fillPageSel($('pgSel'), pages(), S.page); $('pgTot').textContent = '/ ' + pages();
  $('pgPrev').disabled = $('pgFirst').disabled = S.page === 0; $('pgNext').disabled = $('pgLast').disabled = S.page >= pages() - 1;
  $('pgInfo').textContent = S.size ? `${S.page + 1}/${pages()} · 0x${h4(pFrom)}-0x${h4(pTo - 1)}` : '-';
  $('curInfo').textContent = S.size ? `0x${h4(S.cur)} = ${h2(S.buf[S.cur])}` : '-';
  const sr = selRange();
  $('selInfo').innerHTML = sr ? `Sélection <b>0x${h4(sr[0])}-0x${h4(sr[1])}</b> · ${(sr[1] - sr[0] + 1).toLocaleString('fr-FR')} o · ${esc(GCFile.SUMS[A().sumType]?.[0] || 'Somme')} <b>${GCFile.digest(A().sumType, S.buf.subarray(sr[0], sr[1] + 1)).slice(0, 8)}</b>` : '';
  $('findInfo').innerHTML = S.found ? `<b>${S.found.idx != null ? S.found.idx + 1 + ' / ' : ''}${S.found.hits.length.toLocaleString('fr-FR')}${S.found.capped ? '+' : ''}</b> occurrence${S.found.hits.length > 1 ? 's' : ''} de <b>${esc(S.found.text)}</b> · ${kb('F3')} <button class="lnk" id="findClear" title="Effacer la recherche">✕</button>` : '';
}
/** L'utilisateur fait défiler : on redessine les lignes et la page affichée suit. */
$('hex').onscroll = () => {
  if (!oneScroll() || Math.abs($('hex').scrollTop - vue.top) < 1) return;
  vue.top = $('hex').scrollTop; const bas = vue.top + vueH() >= $('hex').scrollHeight - 1;
  S.page = vue.page = bas ? pages() - 1 : Math.min(pages() - 1, Math.floor(ligneHaut(vue.top) * BPL() / PAGE));
  drawHex(true);
};
new ResizeObserver(() => { if (oneScroll() && $('hex').clientHeight) drawHex(true); }).observe($('hex'));
function renderSegs() {
  if (oneScroll()) return;   // barre des pages cachée
  const n = pages(), gap = n <= 32 ? 3 : n <= 96 ? 1 : 0, segs = $('segs');
  segs.style.gap = gap + 'px'; $('pgCap').textContent = n + ' p.';
  const diffs = S.cmp?.diffs || [], groups = Math.min(n, 256), per = n / groups;
  const numbers = groups === n && (segs.clientHeight - gap * (groups - 1)) / groups >= 13;   // numéros si lisibles, sinon bulle
  const hitPages = new Set((S.found?.hits || []).map(a => Math.floor(a / PAGE)));
  const markPages = new Set(overlay().map(m => Math.floor(m.a / PAGE)));
  let html = '';
  for (let g = 0; g < groups; g++) {
    const p0 = Math.floor(g * per), p1 = Math.floor((g + 1) * per), a0 = p0 * PAGE, a1 = Math.min(S.size, p1 * PAGE);
    let ff = 0, z = 0; for (let i = a0; i < a1; i++) { const v = S.buf[i]; if (v === 0xff) ff++; else if (v === 0) z++; }
    const len = Math.max(1, a1 - a0), bad = diffs.some(d => d >= a0 && d < a1);
    const pend = S.live && S.live.target === 'buf' && !S.live.known[p0];
    let hit = false, mark = false; for (let p = p0; p < p1; p++) { if (hitPages.has(p)) hit = true; if (markPages.has(p)) mark = true; }
    const col = pend ? 'var(--line)' : bad ? 'var(--err)' : ff === len ? 'var(--line2)' : z === len ? 'var(--violet)' : `color-mix(in srgb, var(--blue) ${Math.round(35 + 60 * (1 - ff / len))}%, transparent)`;
    html += `<div class="pg${S.page >= p0 && S.page < p1 ? ' on' : ''}" data-p="${p0}" style="background:${col}" title="Page ${p0 + 1}${p1 - p0 > 1 ? '-' + p1 : ''} · 0x${h4(a0)}-0x${h4(Math.max(a0, a1 - 1))}${bad ? ' · divergence' : ff === len ? ' · vierge' : ''}${hit ? ' · trouvé' : ''}${mark ? ' · signet' : ''}">${numbers ? `<span class="pn">${p0 + 1}</span>` : ''}${hit ? '<i class="fh"></i>' : ''}${mark ? '<i class="fm"></i>' : ''}</div>`;
  }
  segs.innerHTML = html;
}
/** Carte de chaleur : vide (FF), zéros, faible entropie (texte, code clairsemé) → forte (aléatoire, compressé). */
let heatBlocks = [];
function renderHeat() {
  const cv = $('heat'); if (!cv) return;
  cv.style.display = A().heat && S.size ? '' : 'none'; if (cv.style.display) return;
  const h = Math.max(1, cv.clientHeight), dpr = devicePixelRatio || 1; cv.width = 6 * dpr; cv.height = h * dpr;
  const ctx = cv.getContext('2d'), cs = getComputedStyle(document.documentElement), col = n => cs.getPropertyValue(n).trim();
  const nb = Math.max(1, Math.min(h, Math.ceil(S.size / 16))), bs = S.size / nb; heatBlocks = [];
  for (let k = 0; k < nb; k++) {
    const a = Math.floor(k * bs), b = Math.max(a + 1, Math.floor((k + 1) * bs));
    let ff = 0, z = 0; for (let i = a; i < b; i++) { if (S.buf[i] === 0xff) ff++; else if (S.buf[i] === 0) z++; }
    const e = GCFile.entropy(S.buf, a, b), n = b - a;
    const kind = ff === n ? 'vide (FF)' : z === n ? 'zéros' : e > 7 ? 'aléatoire ou compressé' : e > 5 ? 'code dense' : e > 2.5 ? 'code ou données' : 'texte ou données clairsemées';
    heatBlocks.push({ a, b, e, kind });
    ctx.fillStyle = ff === n ? col('--line') : z === n ? col('--violet') : `hsl(${Math.round(220 - 220 * Math.min(1, e / 8))} 80% ${e > 7 ? 55 : 50}%)`;
    ctx.fillRect(0, Math.floor(k / nb * h * dpr), 6 * dpr, Math.ceil(h * dpr / nb));
  }
}
const heatAt = y => heatBlocks[Math.min(heatBlocks.length - 1, Math.floor(y / $('heat').clientHeight * heatBlocks.length))];
$('heat').onmousemove = e => { const b = heatAt(e.offsetY); if (b) $('heat').title = `0x${h4(b.a)}-0x${h4(b.b - 1)} · ${b.kind} · entropie ${b.e.toFixed(1).replace('.', ',')} bit/octet`; };
$('heat').onclick = e => { const b = heatAt(e.offsetY); if (b) setCur(b.a); };
new ResizeObserver(() => renderHeat()).observe($('heat'));
function renderStats() {
  const has = S.size > 0, kind = A().sumType || 'sum16', second = kind === 'crc32' ? 'sum16' : 'crc32';
  const put = (id, k) => { const v = has ? GCFile.digest(k, S.buf) : '-'; $(id + 'L').textContent = GCFile.SUMS[k][0]; $(id).textContent = v.length > 8 ? v.slice(0, 8) + '…' : v.length === 8 ? v.slice(0, 4) + ' ' + v.slice(4) : v; $(id).title = has ? `${GCFile.SUMS[k][0]} : ${v} (clic : copier)` : ''; $(id).dataset.v = has ? v : ''; };
  put('stSum', kind); put('stCrc', second);
  $('stFile').textContent = S.bufName || '-'; $('stFile').title = S.bufPath || ''; renderTitle();
  const d = S.cmp?.kind === 'chip' ? S.cmp.diffs.length : S.lastRead ? diffList(S.buf, S.lastRead).length : null;
  $('stChip').innerHTML = d == null ? '-' : d ? `<span style="color:var(--err)">≠ ${d} octet${d > 1 ? 's' : ''}</span>` : '<span style="color:var(--ok)">= puce</span>';
  let nf = 0; for (let i = 0; i < S.size; i++) if (S.buf[i] !== 0xff) nf++;
  $('nonFF').textContent = has ? `${nf.toLocaleString('fr-FR')} / ${S.size.toLocaleString('fr-FR')}` : '-';
  $('modInfo').textContent = S.modified ? 'oui' : 'non'; $('modInfo').style.color = S.modified ? 'var(--acc)' : '';
  renderHeat();
}
['stSum', 'stCrc'].forEach(id => $(id).onclick = () => { const v = $(id).dataset.v; if (v) { navigator.clipboard.writeText(v).catch(() => {}); log('info', `${$(id + 'L').textContent} copié : ${v}`); } });
function renderAll() { renderPage(); renderStats(); if ($('wMarks').classList.contains('open')) renderMarks(); renderSerial(); }
const setCur = (a, keepSel) => { if (!S.size) return; S.cur = Math.max(0, Math.min(S.size - 1, a)); if (!keepSel) S.sel = null; S.page = Math.floor(S.cur / PAGE); if (oneScroll()) { defileA(montre(vue.top, vueH(), Math.floor(S.cur / BPL()))); vue.page = S.page; } $('gotoAddr').value = h4(S.cur); $('editVal').value = h2(S.buf[S.cur]); nib = null; renderPage(); };

/* ---------- modifications du tampon, avec annuler / rétablir ---------- */
const H = { undo: [], redo: [], bytes: 0 };
const HMAX = 64 * 1024 * 1024;   // mémoire gardée pour l'historique
function record(a, before, after, label, merge) {
  const last = H.undo[H.undo.length - 1];
  if (merge && last && last.merge === merge && last.a === a && last.after.length === after.length) last.after = Uint8Array.from(after);
  else { H.undo.push({ a, before: Uint8Array.from(before), after: Uint8Array.from(after), label, merge }); H.bytes += before.length * 2; }
  while (H.bytes > HMAX && H.undo.length > 1) { const x = H.undo.shift(); H.bytes -= x.before.length * 2; }
  H.redo = []; updUndo();
}
/** Écrit `bytes` à l'adresse `a` (tronqué à la taille de la puce) et le garde dans l'historique. */
function change(a, bytes, label, merge) {
  const n = Math.min(bytes.length, S.size - a); if (n <= 0) return 0;
  const after = bytes.subarray ? bytes.subarray(0, n) : Uint8Array.from(bytes).subarray(0, n);
  record(a, S.buf.slice(a, a + n), after, label, merge);
  S.buf.set(after, a); S.modified = true; afterChange(); return n;
}
function afterChange() { if (S.cmp && !S.cmp.live) S.cmp.diffs = diffList(S.cmp.a, S.cmp.b); if (S.found) findAll(S.found.pat, S.found.text, true); renderAll(); }
function histStep(from, to, verb) {
  if (S.busy) return; const e = from.pop(); if (!e) return log('info', `Rien à ${verb === 'Annulé' ? 'annuler' : 'rétablir'}`);
  S.buf.set(verb === 'Annulé' ? e.before : e.after, e.a); to.push(e); S.modified = true;
  log('info', `${verb} : ${e.label}`); S.sel = e.after.length > 1 ? { a: e.a, b: e.a + e.after.length - 1 } : null; S.cur = e.a; S.page = Math.floor(e.a / PAGE); afterChange();
}
const undo = () => histStep(H.undo, H.redo, 'Annulé'), redo = () => histStep(H.redo, H.undo, 'Rétabli');
function updUndo() {
  const u = H.undo[H.undo.length - 1], r = H.redo[H.redo.length - 1];
  $('undoBtn').disabled = !u || S.busy; $('undoBtn').title = u ? `Annuler : ${u.label} (Ctrl Z)` : 'Rien à annuler';
  $('redoBtn').disabled = !r || S.busy; $('redoBtn').title = r ? `Rétablir : ${r.label} (Ctrl Y)` : 'Rien à rétablir';
}
const clearHist = () => { H.undo = []; H.redo = []; H.bytes = 0; updUndo(); };
$('undoBtn').onclick = undo; $('redoBtn').onclick = redo;
const setByte = (a, v, merge) => change(a, Uint8Array.of(v), `saisie en 0x${h4(a)}`, merge);

$('pgPrev').onclick = () => { S.page--; renderPage(); };
$('pgNext').onclick = () => { S.page++; renderPage(); };
$('pgSel').onchange = e => { S.page = +e.target.value; renderPage(); };
$('pgFirst').onclick = () => { S.page = 0; renderPage(); };
$('pgLast').onclick = () => { S.page = pages() - 1; renderPage(); };
$('segs').onclick = e => { const g = e.target.closest('[data-p]'); if (g) { S.page = +g.dataset.p; renderPage(); } };
/* sélection à la souris : glisser, ou Maj + clic */
let dragA = null;
$('hex').onmousedown = e => {
  const b = e.target.closest('[data-a]'); if (!b || e.button !== 0) return; const a = +b.dataset.a;
  if (e.shiftKey) { S.sel = { a: S.sel?.a ?? S.cur, b: a }; setCur(a, true); } else { dragA = a; setCur(a); }
  $('hex').focus(); e.preventDefault();
};
$('hex').onmouseover = e => {
  if (dragA == null || !(e.buttons & 1)) return; const b = e.target.closest('[data-a]'); if (!b) return;
  const a = +b.dataset.a; S.sel = a === dragA ? null : { a: dragA, b: a }; S.cur = a; renderPage();
};
addEventListener('mouseup', () => { dragA = null; });
$('gotoAddr').onkeydown = e => { if (e.key === 'Enter') { const a = parseInt(e.target.value, 16); if (!isNaN(a)) setCur(a); } };
const applyEdit = () => { if (!edit.on) return; const v = parseInt($('editVal').value, 16); if (!isNaN(v) && v >= 0 && v < 256 && S.size) { setByte(S.cur, v); setCur(S.cur + 1); } };
/* édition : le tampon est en lecture seule, sauf en mode Édition ; on valide (ou annule) en sortant */
const edit = { on: false, snap: null };
function editCount() { let n = 0; if (edit.snap) for (let i = 0; i < S.size; i++) if (edit.snap[i] !== S.buf[i]) n++; return n; }
function setEdit(on) {
  edit.on = on; if (on) edit.snap = S.buf.slice(); else edit.snap = null;
  $('edToggle').classList.toggle('on', on); $('edLbl').textContent = on ? 'Terminer l\'édition' : 'Édition';
  $('edTools').classList.toggle('on', on); $('hexzone').classList.toggle('editing', on);
  if (on) { log('info', 'Tampon en édition : clique un octet puis tape sa valeur en hexadécimal'); $('hex').focus(); }
}
async function leaveEdit() {
  if (!edit.on) return true;
  const n = editCount();
  if (!n) { setEdit(false); return true; }
  const r = await dialog({ title: 'Valider les modifications ?', message: `<b>${n}</b> octet${n > 1 ? 's ont été modifiés' : ' a été modifié'} dans le tampon.`, buttons: [['Continuer l\'édition', null], ['Annuler les modifications', 'undo'], ['Valider', 'ok']] });
  if (r === null) return false;
  if (r === 'undo') { const snap = edit.snap; setEdit(false); change(0, snap, 'annulation de l\'édition'); S.modified = edit.wasModified; log('info', `Modifications annulées (${n} octet${n > 1 ? 's' : ''})`); }
  else { S.modified = true; log('ok', `${n} octet${n > 1 ? 's' : ''} modifié${n > 1 ? 's' : ''} dans le tampon`); setEdit(false); }
  renderAll(); return true;
}
$('edToggle').onclick = () => { if (edit.on) leaveEdit(); else if (S.size && !S.busy) { edit.wasModified = S.modified; setEdit(true); } };
$('editBtn').onclick = applyEdit; $('editVal').onkeydown = e => { if (e.key === 'Enter') applyEdit(); };
document.querySelectorAll('#viewSeg button').forEach(b => b.onclick = () => { S.view = b.dataset.v; A().ascii = S.view === 'ascii'; saveSettings(); applyView(); });
document.querySelectorAll('#bplSeg button').forEach(b => b.onclick = () => { A().bpl = +b.dataset.n; saveSettings(); applyView(); });
document.querySelectorAll('#grpSeg button').forEach(b => b.onclick = () => { A().group = +b.dataset.n; saveSettings(); applyView(); });
let nib = null;
$('hex').onkeydown = e => {
  if (!S.size || S.busy) return;
  const k = e.key.toLowerCase();
  if (e.ctrlKey && !e.altKey) {
    const f = { a: () => { S.sel = { a: 0, b: S.size - 1 }; renderPage(); }, c: () => copySel('hex'), v: pasteAt, z: e.shiftKey ? redo : undo, y: redo }[k];
    if (f) { e.preventDefault(); e.stopPropagation(); f(); }
    return;
  }
  if (e.key === 'Escape' && (S.sel || S.found)) { e.stopPropagation(); if (S.sel) S.sel = null; else S.found = null; renderAll(); return; }
  const mv = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -BPL(), ArrowDown: BPL() }[e.key];
  if (mv) {
    e.preventDefault(); nib = null;
    if (e.shiftKey) { const anchor = S.sel?.a ?? S.cur; setCur(S.cur + mv, true); S.sel = { a: anchor, b: S.cur }; renderPage(); } else setCur(S.cur + mv);
    return;
  }
  if (/^[0-9a-fA-F]$/.test(e.key) && !edit.on) { log('info', 'Tampon en lecture seule : clique « Édition » pour le modifier'); return; }
  if (/^[0-9a-fA-F]$/.test(e.key)) {
    const d = parseInt(e.key, 16);
    if (nib == null) { nib = d; setByte(S.cur, (d << 4) | (S.buf[S.cur] & 15), 'k' + S.cur); nib = d; }
    else { const a = S.cur; setByte(a, (nib << 4) | d, 'k' + a); nib = null; setCur(a + 1); }
    e.preventDefault();
  }
};

/* ---------- copier, coller, exporter une plage ---------- */
const COPY = { hex: 'hexadécimal', c: 'tableau C', b64: 'Base64', ascii: 'texte ASCII' };
function selOrCur() { const r = selRange(); return r ? [r[0], r[1] + 1] : [S.cur, S.cur + 1]; }
function copySel(kind) {
  const [a, b] = selOrCur(), t = GCFile.format(kind, S.buf.subarray(a, b), a);
  navigator.clipboard.writeText(t).then(() => log('info', `${b - a} octet${b - a > 1 ? 's' : ''} copié${b - a > 1 ? 's' : ''} en ${COPY[kind]} (0x${h4(a)}-0x${h4(b - 1)})`), e => log('err', 'Presse-papiers : ' + e));
}
async function pasteAt() {
  if (!S.size || S.busy) return;
  let t = null; try { t = await navigator.clipboard.readText(); } catch (e) { /* refusé : on demande */ }
  let d = GCFile.parseBytes(t);
  if (!d) { t = await dialog({ title: 'Coller', message: 'Octets en hexadécimal (DE AD BE EF), tableau C (0x12, 0x34), Base64, ou texte entre guillemets :', input: t || '', buttons: [['Annuler', null], ['Coller', true]] }); if (t == null) return; d = GCFile.parseBytes(t); }
  if (!d?.length) return log('warn', 'Rien de reconnaissable à coller');
  const a = selRange()?.[0] ?? S.cur, n = change(a, d, `collage de ${d.length} octet${d.length > 1 ? 's' : ''} en 0x${h4(a)}`);
  S.sel = { a, b: a + n - 1 }; log(n < d.length ? 'warn' : 'info', `${n} octet${n > 1 ? 's' : ''} collé${n > 1 ? 's' : ''} en 0x${h4(a)}${n < d.length ? ` (${d.length - n} au-delà de la fin de la puce, ignorés)` : ''}`); renderPage();
}
async function exportSel() {
  const [a, b] = selOrCur(), d = S.buf.subarray(a, b);
  const kind = await dialog({ title: 'Exporter la sélection', message: `${(b - a).toLocaleString('fr-FR')} octets, de 0x${h4(a)} à 0x${h4(b - 1)}`, buttons: [['Annuler', null], ['Binaire (.bin)', 'bin'], ['Intel HEX (.hex)', 'hex'], ['Tableau C (.c)', 'txt']] });
  if (!kind) return;
  const bytes = kind === 'bin' ? d : new TextEncoder().encode(kind === 'hex' ? GCFile.toIntelHex(d, a) : GCFile.format('c', d, a));
  const p = await saveOut('save_file', { name: `${baseName()}_${h4(a)}-${h4(b - 1)}.${kind === 'txt' ? 'c' : kind}`, bytes: Array.from(bytes), kind }).catch(e => log('err', e));
  if (p) log('ok', `Sélection exportée : ${p}`);
}
/* menu du clic droit */
function ctxMenu(x, y, items) {
  const m = $('ctx'); m.innerHTML = items.map(it => it === '-' ? '<hr>' : `<button data-i="${items.indexOf(it)}"${it[3] ? ' disabled' : ''}>${esc(it[0])}${it[1] ? `<kbd>${it[1]}</kbd>` : ''}</button>`).join('');
  m.classList.add('open'); m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px';
  m.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; m.classList.remove('open'); items[+b.dataset.i][2](); };
}
addEventListener('mousedown', e => { if (!e.target.closest('#ctx')) $('ctx').classList.remove('open'); });
$('hex').oncontextmenu = e => {
  if (!S.size) return; e.preventDefault();
  const b = e.target.closest('[data-a]'); if (b) { const a = +b.dataset.a, r = selRange(); if (!r || a < r[0] || a > r[1]) setCur(a); }
  const r = selRange(), n = r ? r[1] - r[0] + 1 : 1, what = r ? `la sélection (${n} o)` : `l'octet 0x${h4(S.cur)}`;
  ctxMenu(e.clientX, e.clientY, [
    [`Copier ${what} en hexadécimal`, 'Ctrl C', () => copySel('hex')], ['Copier en tableau C', '', () => copySel('c')], ['Copier en Base64', '', () => copySel('b64')], ['Copier en texte ASCII', '', () => copySel('ascii')],
    ['Exporter la sélection…', '', exportSel], '-',
    ['Coller ici', 'Ctrl V', pasteAt, S.busy], [r ? 'Remplir la sélection…' : 'Remplir le tampon…', '', cmdFill, S.busy], '-',
    ['Ajouter un signet', 'Ctrl B', addMark], ['Chercher ces octets', '', () => { const [a, z] = selOrCur(); findAll(S.buf.slice(a, Math.min(z, a + 64)), Array.from(S.buf.subarray(a, Math.min(z, a + 64)), h2).join(' ')); }],
    ['Tout sélectionner', 'Ctrl A', () => { S.sel = { a: 0, b: S.size - 1 }; renderPage(); }],
  ]);
};
document.addEventListener('click', e => { if (e.target.closest('#findClear')) { S.found = null; renderAll(); } });

/* ===================== boîte de saisie ===================== */
function dialog({ title, message = '', input = null, buttons = [['Annuler', null], ['OK', true]] }) {
  return new Promise(res => {
    $('dlgT').textContent = title; $('dlgM').innerHTML = message;
    const i = $('dlgI'); i.style.display = input == null ? 'none' : ''; i.value = input ?? '';
    $('dlgF').innerHTML = buttons.map(([l, v], k) => `<button class="${k === buttons.length - 1 ? 'prim' : 'ghost'}" data-k="${k}">${esc(l)}</button>`).join('');
    const close = v => { if (dialog.close !== close) return; dialog.close = null; $('dlg').classList.remove('open'); $('dlgBack').classList.remove('open'); document.removeEventListener('keydown', key, true); res(v); };
    dialog.close = close;
    const val = k => { const v = buttons[k][1]; return v === true && input != null ? i.value : v; };
    $('dlgF').onclick = e => { const b = e.target.closest('[data-k]'); if (b) close(val(+b.dataset.k)); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } if (e.key === 'Enter') { e.preventDefault(); close(val(buttons.length - 1)); } };
    document.addEventListener('keydown', key, true);
    $('dlg').classList.add('open'); $('dlgBack').classList.add('open');
    setTimeout(() => (input != null ? i : $('dlgF').lastElementChild).focus(), 30);
  });
}
const confirmOp = async (title, message, ok = 'Continuer') => !A().confirm || (await dialog({ title, message, buttons: [['Annuler', null], [ok, true]] })) === true;

/* ===================== fichiers ===================== */
const IMG_EXT = 'gci';   // image GravéoCraft (.gcimg accepté à l'ouverture, ancien nom)
const isImg = n => /\.(gci|gcimg)$/i.test(n);
const OPEN_FILTERS = [['Images mémoire et projets', ['gci', 'gcp', 'bin', 'hex', 'ihx', 'jed', 'rom', 'eep', 'lgl', 'gcimg']], ['Image GravéoCraft (.gci)', ['gci', 'gcimg']], ['Projet GravéoCraft (.gcp)', ['gcp']], ['Configuration (.json)', ['json']], ['Tous les fichiers', ['*']]];
/** Note un refus d'ouverture au journal et le rend, pour l'afficher dans la fenêtre d'ouverture. */
const refuse = (kind, msg) => { log(kind, msg); return msg; };
const SAVE_LABELS = { log: 'Journal', hex: 'Intel HEX', jed: 'JEDEC', gci: 'Image GravéoCraft', gcp: 'Projet GravéoCraft', txt: 'Texte', json: 'Configuration', lgl: 'Équations LogiGAL', pdf: 'Document PDF' };
async function cmdOpen() {
  await openWith('Ouvrir un fichier, une image ou un projet', (f, bytes) => /\.gcp$/i.test(f.name) ? openProject(f.path, bytes) : /\.lgl$/i.test(f.name) ? window.GC_LOGIGAL.recoit(f, bytes) : loadIntoBuffer(f.name, f.path, bytes));
}
/** Charge un .bin / .hex / .gci dans le tampon (annulable) ; rend le motif en cas de refus. */
async function loadIntoBuffer(name, path, bytes) {
  if (isImg(name)) {
    let img; try { img = GCFile.parseImage(new TextDecoder().decode(bytes)); } catch (e) { return refuse('err', `${name} : image GravéoCraft illisible (${e.message || e})`); }
    const c = S.byKey.get(img.meta.chip?.key);
    if (c && c !== S.chip) pickChip(c);
    else if (!c && img.meta.chip) log('warn', `Puce ${img.meta.chip.name || '?'} inconnue du pilote ${S.drv.name} : image chargée dans la puce actuelle`);
    if (!S.size) return refuse('warn', 'Choisis d\'abord une puce : sa taille dimensionne le tampon.');
    const d = new Uint8Array(S.size).fill(0xff); d.set(img.data.slice(0, S.size));
    change(0, d, `ouverture de ${name}`);
    S.bufName = name; S.bufPath = path; S.bufKind = IMG_EXT; S.modified = false; S.cmp = null; S.fiche = { de: name, fiche: img.meta.fiche, notes: img.meta.notes };
    if (Array.isArray(img.meta.marks)) S.marks = img.meta.marks;
    const okSum = img.meta.buffer?.crc32 == null || GCFile.crc32(img.data) === img.meta.buffer.crc32;
    log(okSum ? 'info' : 'err', `Image ${name} chargée : ${img.meta.chip?.maker || ''} ${img.meta.chip?.name || ''}, ${img.data.length} octets, enregistrée le ${new Date(img.meta.created).toLocaleString('fr-FR')} avec ${img.meta.programmer?.name || '?'}${okSum ? '' : ' - CRC32 incorrect : fichier abîmé ?'}`);
    if (img.meta.notes) log('info', 'Notes : ' + img.meta.notes);
    return renderAll();
  }
  if (!S.size) return refuse('warn', 'Choisis d\'abord une puce : sa taille dimensionne le tampon.');
  let r; try { r = GCFile.loadImage(name, bytes, S.size); } catch (e) { return refuse('err', `${name} : fichier illisible (${tr(e.message || String(e))})`); }
  change(0, r.data, `ouverture de ${name}`);
  S.bufName = name; S.bufPath = path; S.bufKind = /\.(hex|ihx)$/i.test(name) ? 'hex' : /\.jed$/i.test(name) ? 'jed' : 'bin'; S.modified = false; S.cmp = null;
  log(r.total > S.size ? 'warn' : 'info', `Fichier ${name} chargé : ${r.total} octets${r.total > S.size ? `, tronqué à ${S.size}` : r.total < S.size ? ', complété par FF' : ''} - ${sumStr(S.buf)}`);
  renderAll();
}
const chipMeta = () => S.chip ? { key: S.chip.key, name: S.chip.name, maker: S.chip.maker, cat: S.chip.cat, size: S.chip.size, package: S.chip.package, algo: S.chip.algo } : null;
/** Contenu du fichier selon son format. */
function encodeBuf(kind, notes = '') {
  if (kind === 'hex') return new TextEncoder().encode(GCFile.toIntelHex(S.buf));
  if (kind === 'jed' && GCFile.jedecSize(S.size)) return new TextEncoder().encode(GCFile.toJed(S.buf, S.chip.name));
  if (kind === 'gci' || kind === 'gcimg') return new TextEncoder().encode(GCFile.makeImage(imageMeta(notes), S.buf));
  return S.buf;
}
/** En-tête d'une image .gci ; la fiche et les notes du fichier ouvert (atelier Mémoire) sont gardées. */
function imageMeta(notes) {
  const f = S.fiche && S.fiche.de === S.bufName ? S.fiche : null;
  return { app: { name: 'GraveoCraft', version: S.boot.version },
    programmer: { id: S.drv?.id, name: S.drv?.name, driver: S.drv?.version, firmware: S.ident?.version || null },
    chip: chipMeta(), source: S.bufName || null, notes: notes || f?.notes || '', marks: S.marks, ...(f?.fiche ? { fiche: f.fiche } : {}) };
}
/** Garde le contenu du tampon dans l'atelier Mémoire, avec une fiche à compléter. */
async function cmdRanger() {
  if (!S.size) return;
  if (!(await leaveEdit())) return;
  try { await window.GC_MEMOIRE.rangeTampon(imageMeta(''), S.buf); } catch (e) { log('err', 'Rangement impossible : ' + e); await dialog({ title: 'Rangement impossible', message: esc(e?.message || e), buttons: [['Fermer', null]] }); }
}
const baseName = () => { const d = new Date(), z = n => String(n).padStart(2, '0');
  return (S.bufName ? S.bufName.replace(/\.[^.]+$/, '') : `${shortName(S.chip)}_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`).replace(/[^\w.-]+/g, '_'); };
function saved(p, kind) { const f = S.fiche?.de === S.bufName; S.modified = false; S.bufPath = p; S.bufKind = kind; S.bufName = p.split(/[\\/]/).pop(); if (f) S.fiche.de = S.bufName; log('ok', 'Tampon enregistré : ' + p); renderStats(); }
/** Ctrl S : réécrit le fichier d'origine dans son format, sinon « Enregistrer sous ». */
async function cmdSave() {
  if (!S.size) return;
  if (!S.bufPath) return cmdSaveAs();
  try { await saveOut('write_file', { path: S.bufPath, bytes: Array.from(encodeBuf(S.bufKind)) }); saved(S.bufPath, S.bufKind); } catch (e) { log('err', e); }
}
async function cmdSaveAs() {
  if (!S.size) return;
  const kind = await dialog({ title: 'Enregistrer sous', message: `${S.size.toLocaleString('fr-FR')} octets · ${esc(S.chip?.name || '')}`, buttons: [['Annuler', null], GCFile.jedecSize(S.size) ? ['JEDEC (.jed)', 'jed'] : ['Intel HEX (.hex)', 'hex'], ['Binaire (.bin)', 'bin'], [`Image GravéoCraft (.${IMG_EXT})`, IMG_EXT]] });
  if (kind) await saveKind(kind);
}
async function saveKind(kind) {
  let notes = '';
  if (kind === IMG_EXT) { notes = await dialog({ title: 'Image GravéoCraft', message: 'Garde la puce, le programmateur, les signets et les données dans un seul fichier.<br>Notes (facultatif) :', input: '', buttons: [['Annuler', null], ['Enregistrer', true]] }); if (notes == null) return; }
  const p = await saveOut('save_file', { name: `${baseName()}.${kind}`, bytes: Array.from(encodeBuf(kind, notes)), kind }).catch(e => log('err', e));
  if (p) saved(p, kind);
}
const cmdSaveImage = () => S.size && saveKind(IMG_EXT);

/* ---------- projets (.gcp) : la puce, le fichier source, les options, les signets ---------- */
const PROJ_OPTS = ['verify', 'onlyDiff', 'wait', 'sumType', 'bpl', 'group', 'ascii'];
async function saveProject(as) {
  if (!S.chip) return log('warn', 'Choisis d\'abord une puce');
  if (S.bufPath && S.modified) await cmdSave();   // le projet pointe sur le fichier : on le garde à jour
  const p = {
    name: S.proj?.name || baseName(), app: S.boot.version, driver: S.drv?.id, chip: chipMeta(),
    file: S.bufPath ? { path: S.bufPath, name: S.bufPath.split(/[\\/]/).pop(), kind: S.bufKind } : null,
    data: S.bufPath ? undefined : GCFile.b64(S.buf),   // tampon sans fichier : les données vont dans le projet
    options: Object.fromEntries(PROJ_OPTS.map(k => [k, A()[k]])), driverSettings: drvSet(),
    marks: S.marks, template: S.tpl ? { id: S.tpl.id, on: S.tplOn } : null, serial: serCfg(), notes: S.proj?.notes || '',
  };
  const bytes = Array.from(new TextEncoder().encode(GCFile.makeProject(p)));
  let path = !as && S.proj?.path;
  if (path) { try { await saveOut('write_file', { path, bytes }); } catch (e) { return log('err', e); } }
  else { path = await saveOut('save_file', { name: `${p.name}.gcp`, bytes, kind: 'gcp' }).catch(e => log('err', e)); if (!path) return; }
  S.proj = { path, name: path.split(/[\\/]/).pop().replace(/\.gcp$/i, ''), notes: p.notes };
  log('ok', `Projet enregistré : ${path}${p.file ? '' : ' (données du tampon incluses, pas de fichier source)'}`); renderTitle();
}
async function openProject(path, bytes) {
  let p; try { p = GCFile.parseProject(new TextDecoder().decode(bytes)); } catch (e) { return refuse('err', `Projet illisible : ${e.message || e}`); }
  if (p.driver && p.driver !== S.drv?.id) log('warn', `Projet prévu pour le pilote ${p.driver}, ouvert avec ${S.drv?.name}`);
  const c = S.byKey.get(p.chip?.key); if (!c) return refuse('err', `Puce ${p.chip?.name || '?'} du projet inconnue du pilote ${S.drv?.name}`);
  pickChip(c, true);
  Object.assign(A(), p.options || {}); if (p.serial) A().serial = { ...DEFAULTS.app.serial, ...p.serial }; if (p.driverSettings) { Object.assign(drvSet(), p.driverSettings); if (S.conn) await call({ op: 'configure', values: drvSet() }).catch(e => log('err', e)); }
  saveSettings(); applyView();
  S.proj = { path, name: path.split(/[\\/]/).pop().replace(/\.gcp$/i, ''), notes: p.notes || '' };
  let bad = null;
  if (p.file) {
    const dir = path.replace(/[\\/][^\\/]*$/, ''), tries = [p.file.path, dir + '\\' + p.file.name];
    let ok = false;
    for (const t of tries) { try { const b = Uint8Array.from(await invoke('read_file', { path: t })); bad = await loadIntoBuffer(p.file.name, t, b); ok = true; break; } catch (e) { /* essai suivant */ } }
    if (!ok) bad = refuse('err', `Fichier du projet introuvable : ${p.file.path}`);
  } else if (p.bytes) { const d = new Uint8Array(S.size).fill(0xff); d.set(p.bytes.slice(0, S.size)); change(0, d, 'ouverture du projet'); S.bufName = ''; S.bufPath = null; S.modified = false; }
  S.marks = Array.isArray(p.marks) ? p.marks : [];
  S.tpl = p.template ? (S.boot.library.templates || []).find(t => t.id === p.template.id) || null : null; S.tplOn = !!p.template?.on;
  log('ok', `Projet ${S.proj.name} ouvert : ${c.name}${p.file ? ' · ' + p.file.name : ''}${S.marks.length ? ` · ${S.marks.length} signet(s)` : ''}`);
  renderTitle(); renderAll();
  return bad;
}
function closeProject() { if (!S.proj) return; log('info', `Projet ${S.proj.name} fermé`); S.proj = null; renderTitle(); }
/** Barre de titre de Windows : « fichier - puce - GravéoCraft v0.1.0 bêta AAAAMMJJ ». */
let titre = '';
function renderTitle() {
  if (!S.boot) return;
  const t = [S.proj?.name || S.bufName, S.chip?.name, 'GravéoCraft ' + appVer()].filter(Boolean).join(' - ');
  if (t !== titre) { titre = t; invoke('set_title', { title: t }).catch(() => {}); }
  $('closeProj').style.display = S.proj ? '' : 'none';
}

async function cmdCompareFile() {
  if (!S.size) return;
  await openWith('Comparer le tampon avec un fichier', (f, bytes) => {
    let data; if (isImg(f.name)) { const img = GCFile.parseImage(new TextDecoder().decode(bytes)); data = new Uint8Array(S.size).fill(0xff); data.set(img.data.slice(0, S.size)); }
    else data = GCFile.loadImage(f.name, bytes, S.size).data;
    S.cmp = { kind: 'file', a: S.buf, b: data, labelA: S.bufName || tr('tampon'), labelB: f.name, diffs: diffList(S.buf, data) };
    log(S.cmp.diffs.length ? 'warn' : 'ok', S.cmp.diffs.length ? `Comparaison avec ${f.name} : ${S.cmp.diffs.length} différence(s)` : `Tampon identique à ${f.name} ✓`);
    openWnd('wCmp'); renderAll();
  });
}
async function cmdFill() {
  if (!S.size || S.busy) return;
  const r = selRange(), [a, b] = r ? [r[0], r[1] + 1] : [0, S.size];
  const v = await dialog({ title: r ? 'Remplir la sélection' : 'Remplir le tampon', message: `${r ? `De 0x${h4(a)} à 0x${h4(b - 1)} (${b - a} octets).<br>` : ''}Valeur ou motif en hexadécimal (ex. <b>FF</b> ou <b>DE AD</b>) :`, input: 'FF', buttons: [['Annuler', null], ['Remplir', true]] });
  if (v == null) return; const pat = GCFile.parseBytes(v); if (!pat?.length) return;
  const d = new Uint8Array(b - a); for (let i = 0; i < d.length; i++) d[i] = pat[i % pat.length];
  change(a, d, `remplissage ${r ? `de 0x${h4(a)}-0x${h4(b - 1)}` : 'du tampon'} avec ${v.trim()}`);
  if (!r) { S.bufName = ''; S.bufPath = null; }
  log('info', `${r ? 'Sélection remplie' : 'Tampon rempli'} avec ${v.trim()}`); renderAll();
}

/* ---------- recherche : toutes les occurrences surlignées, F3 / Maj F3 pour les parcourir ---------- */
async function cmdFind() {
  if (!S.size) return;
  const v = await dialog({ title: 'Chercher', message: 'Octets en hexadécimal (ex. <b>DE AD BE EF</b>), tableau C, ou texte entre guillemets (ex. <b>"TOP853"</b>).<br>Toutes les occurrences sont surlignées ; ' + kb('F3') + ' passe à la suivante.', input: S.found?.text || '', buttons: [['Annuler', null], ['Chercher', true]] });
  if (!v) return; const pat = GCFile.parseBytes(v); if (!pat?.length) return log('warn', 'Motif non reconnu');
  findAll(pat, v.trim());
}
function findAll(pat, text, quiet) {
  const hits = [], mask = new Uint8Array(S.size), n = pat.length, MAX = 20000; let capped = false;
  for (let a = 0; a + n <= S.size; a++) {
    let ok = true; for (let i = 0; i < n; i++) if (S.buf[a + i] !== pat[i]) { ok = false; break; }
    if (ok) { if (hits.length >= MAX) { capped = true; break; } hits.push(a); mask.fill(1, a, a + n); }
  }
  S.found = { pat: Uint8Array.from(pat), text, hits, mask, capped };
  if (quiet) return;
  if (!hits.length) { S.found = null; log('warn', `${text} : introuvable dans le tampon`); renderAll(); return; }
  log('info', `${text} : ${hits.length}${capped ? '+' : ''} occurrence${hits.length > 1 ? 's' : ''}`);
  findNext(1, true);
}
function findNext(dir, fromCur) {
  const h = S.found?.hits; if (!h?.length) return cmdFind();
  let i = dir > 0 ? h.findIndex(a => fromCur ? a >= S.cur : a > S.cur) : h.findLastIndex(a => a < S.cur);
  if (i < 0) i = dir > 0 ? 0 : h.length - 1;
  S.found.idx = i; setCur(h[i]); S.sel = { a: h[i], b: h[i] + S.found.pat.length - 1 }; renderAll();
}

/* ---------- signets, recherche et structure : fenêtre « Signets » ---------- */
const MARK_COLORS = ['var(--acc)', 'var(--blue)', 'var(--ok)', 'var(--err)', 'var(--violet)'];
async function addMark() {
  if (!S.size) return;
  const [a, b] = selOrCur();
  const label = await dialog({ title: 'Ajouter un signet', message: `0x${h4(a)}${b - a > 1 ? `-0x${h4(b - 1)} (${b - a} octets)` : ''}<br>Nom ou annotation :`, input: `Signet ${S.marks.length + 1}`, buttons: [['Annuler', null], ['Ajouter', true]] });
  if (label == null) return;
  S.marks.push({ a, len: b - a, label: label.trim() || `Signet ${S.marks.length + 1}`, color: MARK_COLORS[S.marks.length % MARK_COLORS.length] });
  S.marks.sort((x, y) => x.a - y.a); log('info', `Signet « ${label} » en 0x${h4(a)}`); renderAll();
}
let mTab = 'marks';
function openMarks(tab) { if (tab) mTab = tab; openWnd('wMarks'); renderMarks(); }
function renderMarks() {
  document.querySelectorAll('#mTabs [data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === mTab));
  const body = $('mBody');
  if (mTab === 'marks') {
    body.innerHTML = `<div class="mbar"><button class="prim" id="mAdd"><svg class="ico" style="width:14px"><use href="#i-star"/></svg>Ajouter un signet ${kb('Ctrl B')}</button><span class="hint">sur la sélection ou l'octet courant · enregistrés dans le projet et l'image .${IMG_EXT}</span></div>` +
      (S.marks.length ? `<div class="mlist">${S.marks.map((m, i) => `<div class="mrow" data-go="${m.a}" data-len="${m.len}"><i style="background:${m.color}"></i><span class="mono">0x${h4(m.a)}</span><span class="mono dim">${m.len > 1 ? m.len + ' o' : ''}</span><span class="lab">${esc(m.label)}</span><span class="mono dim">${Array.from(S.buf.subarray(m.a, m.a + Math.min(m.len, 8)), h2).join(' ')}${m.len > 8 ? '…' : ''}</span><button class="iconbtn" data-ren="${i}" title="Renommer"><svg class="ico" style="width:13px"><use href="#i-edit"/></svg></button><button class="iconbtn" data-del="${i}" title="Supprimer"><svg class="ico" style="width:13px"><use href="#i-trash"/></svg></button></div>`).join('')}</div>`
        : '<div class="empty">Aucun signet. Sélectionne des octets puis Ctrl B (ou clic droit › Ajouter un signet).</div>');
  } else if (mTab === 'find') {
    const f = S.found;
    body.innerHTML = `<div class="mbar"><label class="field grow"><input id="mFindQ" placeholder='DE AD BE EF · 0x12, 0x34 · "texte"' value="${esc(f?.text || '')}"></label><button class="prim" id="mFindGo">Tout surligner</button>${f ? `<button class="ghost" id="mFindClr">Effacer la recherche</button>` : ''}</div>` +
      (f ? `<div class="hint" style="padding:0 14px 6px">${f.hits.length}${f.capped ? '+' : ''} occurrence(s) · ${kb('F3')} suivante · ${kb('Maj F3')} précédente</div><div class="mlist">${f.hits.slice(0, 500).map(a => `<div class="mrow" data-go="${a}" data-len="${f.pat.length}"><i style="background:var(--acc)"></i><span class="mono">0x${h4(a)}</span><span class="mono dim">${Array.from(S.buf.subarray(Math.max(0, a - 4), a), h2).join(' ')}</span><span class="mono" style="color:var(--acc)">${Array.from(S.buf.subarray(a, a + Math.min(f.pat.length, 12)), h2).join(' ')}</span><span class="mono dim">${Array.from(S.buf.subarray(a + f.pat.length, a + f.pat.length + 4), h2).join(' ')}</span></div>`).join('')}${f.hits.length > 500 ? `<div class="empty">… ${f.hits.length - 500} de plus</div>` : ''}</div>` : '<div class="empty">Tape un motif puis Entrée.</div>');
  } else {
    const T2 = S.boot.library.templates || [];
    const t = S.tpl, fields = t ? tplFields(t) : [];
    const chk = t?.check === 'sum8zero' ? (GCFile.sum8(S.buf) === 0 ? '<span class="ok">✓ somme des octets = 00</span>' : `<span class="bad">✕ somme des octets = ${h2(GCFile.sum8(S.buf))} (00 attendu)</span>`) : '';
    body.innerHTML = `<div class="mbar"><select id="mTpl"><option value="">- Choisir un modèle -</option>${T2.map(x => `<option value="${esc(x.id)}"${x.id === t?.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <label class="chk"><input type="checkbox" id="mTplOn"${S.tplOn ? ' checked' : ''}> Afficher dans le tampon</label><span class="grow"></span><span class="hint">modèles : library\\templates.json</span></div>` +
      (t ? `<p class="hint" style="padding:0 14px">${esc(t.desc || '')} ${chk}</p><div class="mlist tpl"><div class="mrow head"><span>Adresse</span><span>Champ</span><span>Octets</span><span>Valeur</span><span></span></div>${fields.map(f => `<div class="mrow" ${f.bad ? '' : `data-go="${f.a}" data-len="${f.len}"`}><span class="mono">${f.bad ? '-' : '0x' + h4(f.a)}</span><span class="lab">${esc(f.label)}</span><span class="mono dim">${esc(f.raw || '')}</span><span class="mono">${esc(f.bad || f.val)}</span><span>${f.ok === true ? '<span class="ok">✓</span>' : f.ok === false ? `<span class="bad" title="attendu ${esc(f.expect)}">✕</span>` : ''}</span></div>`).join('')}</div>`
        : `<div class="empty">Les modèles décodent les zones connues d'une ROM : vecteurs de démarrage, en-têtes de cartouche… ${T2.length ? '' : '<br>Aucun modèle trouvé dans la bibliothèque.'}</div>`);
  }
}
$('marksBtn').onclick = () => openMarks();
$('mTabs').onclick = e => { const b = e.target.closest('[data-m]'); if (b) { mTab = b.dataset.m; renderMarks(); } };
$('mBody').onclick = e => {
  if (e.target.closest('#mAdd')) return addMark();
  if (e.target.closest('#mFindGo')) { const v = $('mFindQ').value, p = GCFile.parseBytes(v); if (p?.length) findAll(p, v.trim()); else log('warn', 'Motif non reconnu'); return renderMarks(); }
  if (e.target.closest('#mFindClr')) { S.found = null; renderAll(); return; }
  const del = e.target.closest('[data-del]'); if (del) { S.marks.splice(+del.dataset.del, 1); renderAll(); return; }
  const ren = e.target.closest('[data-ren]'); if (ren) { const m = S.marks[+ren.dataset.ren]; dialog({ title: 'Renommer le signet', input: m.label, buttons: [['Annuler', null], ['OK', true]] }).then(v => { if (v != null) { m.label = v; renderAll(); } }); return; }
  const go = e.target.closest('[data-go]'); if (go) { const a = +go.dataset.go, n = +go.dataset.len || 1; setCur(a); S.sel = n > 1 ? { a, b: a + n - 1 } : null; renderPage(); }
};
$('mBody').onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'mFindQ') $('mFindGo').click(); };
$('mBody').onchange = e => {
  if (e.target.id === 'mTpl') { S.tpl = (S.boot.library.templates || []).find(t => t.id === e.target.value) || null; if (S.tpl) S.tplOn = true; renderAll(); }
  if (e.target.id === 'mTplOn') { S.tplOn = e.target.checked; renderAll(); }
};
/** Décode les champs d'un modèle sur le tampon. */
function tplFields(t) {
  const base = t.from === 'end' ? S.size : 0, hx = d => Array.from(d, h2).join(' '), w = v => '0x' + v.toString(16).toUpperCase().padStart(4, '0');
  return t.fields.map(f => {
    const a = base + f.off, r = { ...f, a };
    if (a < 0 || a + f.len > S.size) return { ...r, bad: 'hors de la puce' };
    const d = S.buf.subarray(a, a + f.len); r.raw = hx(d);
    const u16le = d[0] | d[1] << 8, u16be = d[0] << 8 | d[1];
    switch (f.type) {
      case 'u8': r.val = `${d[0]} (0x${h2(d[0])})${/Taille/.test(f.label) ? ` → ${(d[0] * 512).toLocaleString('fr-FR')} octets` : ''}`; break;
      case 'u16le': r.val = w(u16le); break;
      case 'u16be': r.val = w(u16be); break;
      case 'u32le': r.val = '0x' + ((d[0] | d[1] << 8 | d[2] << 16 | d[3] << 24) >>> 0).toString(16).toUpperCase().padStart(8, '0'); break;
      case 'u32be': r.val = '0x' + ((d[0] << 24 | d[1] << 16 | d[2] << 8 | d[3]) >>> 0).toString(16).toUpperCase().padStart(8, '0'); break;
      case 'ascii': r.val = '« ' + Array.from(d, v => v >= 32 && v < 127 ? String.fromCharCode(v) : '·').join('') + ' »'; break;
      case 'z80': r.val = d[0] === 0xc3 ? `JP ${w(d[1] | d[2] << 8)}` : d[0] === 0x18 ? `JR ${w(a + 2 + (d[1] << 24 >> 24))}` : d[0] === 0xc9 ? 'RET' : d[0] === 0xed && d[1] === 0x45 ? 'RETN' : d[0] === 0xf3 ? 'DI …' : d[0] === 0xfb ? 'EI …' : d[0] === 0 ? 'NOP …' : d[0] === 0xff ? 'vide (FF)' : 'code'; break;
      case 'i8051': r.val = d[0] === 0x02 ? `LJMP ${w(d[1] << 8 | d[2])}` : (d[0] & 0x1f) === 0x01 ? `AJMP ${w(((a + 2) & 0xf800) | (d[0] & 0xe0) << 3 | d[1])}` : d[0] === 0x80 ? `SJMP ${w(a + 2 + (d[1] << 24 >> 24))}` : d[0] === 0x32 ? 'RETI' : d[0] === 0xff ? 'vide (FF)' : 'code'; break;
      case 'x86': r.val = d[0] === 0xea ? `JMP FAR ${(d[3] | d[4] << 8).toString(16).toUpperCase().padStart(4, '0')}:${(d[1] | d[2] << 8).toString(16).toUpperCase().padStart(4, '0')}` : d[0] === 0xe9 ? `JMP ${w((a + 3 + ((d[1] | d[2] << 8) << 16 >> 16)) & 0xffff)}` : d[0] === 0xeb ? `JMP SHORT ${w(a + 2 + (d[1] << 24 >> 24))}` : d[0] === 0xcb ? 'RETF' : d[0] === 0xff ? 'vide (FF)' : 'code'; break;
      default: r.val = r.raw;
    }
    if (f.expect) r.ok = hx(d).replace(/ /g, '') === f.expect.toUpperCase();
    return r;
  });
}

/* ===================== comparaison ===================== */
function diffList(a, b) { const d = []; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) d.push(i); return d; }
let cPage = 0, di = 0;
function renderCmp() {
  const c = S.cmp; if (!c) return;
  const n = Math.max(1, Math.ceil(c.a.length / PAGE)); cPage = Math.max(0, Math.min(n - 1, cPage));
  const from = cPage * PAGE, to = Math.min(c.a.length, from + PAGE);
  const kn = c.live ? c.known : null;
  $('cmpL').innerHTML = hexRows(c.a, c.b, from, to, { ascii: false, refKnown: kn });
  $('cmpR').innerHTML = hexRows(c.b, c.a, from, to, { ascii: false, known: kn });
  $('cmpLA').textContent = c.labelA; $('cmpLB').textContent = c.labelB; $('cmpLBb').textContent = c.kind === 'chip' ? 'Lu sur la puce' : 'Fichier';
  $('cmpSub').textContent = `${c.labelA} ↔ ${c.labelB}`;
  const nd = c.diffs.length;
  $('cmpBadge').className = 'badge'; $('cmpBadge').style.background = nd ? 'var(--errbg)' : 'var(--okbg)'; $('cmpBadge').style.color = nd ? 'var(--err)' : 'var(--ok)';
  $('cmpBadge').textContent = (c.live ? 'en cours · ' : '') + (nd ? `${nd} divergence${nd > 1 ? 's' : ''}` : c.live ? 'aucune divergence' : 'identique');
  if (c.live) { $('cmpBadge').style.background = 'var(--accbg, var(--line))'; if (!nd) $('cmpBadge').style.color = 'var(--acc)'; }
  $('cmpInfo').textContent = `sur ${c.a.length.toLocaleString('fr-FR')} octets` + (nd ? ` · ${new Set(c.diffs.map(d => d >> 4)).size} lignes concernées` : '');
  fillPageSel($('cSel'), n, cPage); $('cTot').textContent = '/ ' + n;
  $('cmpFix').style.display = !c.live && c.kind === 'chip' && nd && S.chip?.ops.includes('write') ? '' : 'none';
  $('cmpFix').textContent = `Reprogrammer ${nd > 1 ? 'les ' + nd + ' octets' : "l'octet"} différent${nd > 1 ? 's' : ''}`;
  $('diffs').innerHTML = `<div class="dh"><span>${tr('Adresse')}</span><span>Source</span><span>${tr(c.kind === 'chip' ? 'Puce' : 'Fichier')}</span></div>` +
    c.diffs.slice(0, 2000).map((a, k) => `<div class="dr${k === di ? ' on' : ''}" data-d="${k}"><span>${h4(a)}</span><span>${h2(c.a[a])}</span><span>${h2(c.b[a])}</span></div>`).join('') +
    (nd > 2000 ? `<div class="dr"><span></span><span>…</span><span>${nd - 2000} de plus</span></div>` : '');
}
function goDiff(k) { const c = S.cmp; if (!c?.diffs.length) return; cFollow = false; di = (k + c.diffs.length) % c.diffs.length; cPage = Math.floor(c.diffs[di] / PAGE); renderCmp();
  const row = $('cmpL').querySelector(`[data-row="${c.diffs[di] - c.diffs[di] % BPL()}"]`); if (row) $('cmpL').scrollTop = row.getBoundingClientRect().top - $('cmpL').getBoundingClientRect().top + $('cmpL').scrollTop - 90; }
$('dNext').onclick = () => goDiff(di + 1); $('dPrev').onclick = () => goDiff(di - 1);
$('diffs').onclick = e => { const r = e.target.closest('[data-d]'); if (r) goDiff(+r.dataset.d); };
$('cPrev').onclick = () => { cFollow = false; cPage--; renderCmp(); }; $('cNext').onclick = () => { cFollow = false; cPage++; renderCmp(); };
$('cSel').onchange = e => { cFollow = false; cPage = +e.target.value; renderCmp(); };
$('cFirst').onclick = () => { cFollow = false; cPage = 0; renderCmp(); }; $('cLast').onclick = () => { cFollow = false; cPage = 1e9; renderCmp(); };
$('cmpL').onscroll = () => { $('cmpR').scrollTop = $('cmpL').scrollTop; }; $('cmpR').onscroll = () => { $('cmpL').scrollTop = $('cmpR').scrollTop; };
$('cmpFix').onclick = () => { closeWnd('wCmp'); runProgram({ addrs: S.cmp.diffs.slice(), label: 'Reprogrammation' }); };

/* ===================== fenêtre de progression ===================== */
const job = { t0: 0, timer: null, steps: [], kind: 'idle', label: '', g: 0, end: null, ready: true, prep: '', contact: '' };   // ready : premier bloc reçu ; prep : 'now', 'done' ou 'fail' ; contact : broche(s) sans contact
/** Fenêtre de progression et rappel dans la barre du bas. */
function jobSet(kind, state, meta = '', f = null) {
  job.kind = kind; job.state = state; job.meta = meta;
  const run = kind === 'run', dot = 'dot' + ({ ok: ' on', bad: ' bad', warn: ' warn' }[kind] || '');
  $('wJob').classList.remove('idle', 'run', 'ok', 'bad', 'warn'); $('wJob').classList.add(kind);
  const prep = run && job.prep === 'now'; $('wJob').classList.toggle('prep', prep);   // jauge animée tant que rien n'est mesurable
  $('jobDot').className = $('sbJobDot').className = dot;
  $('jobState').textContent = $('sbJobState').textContent = state; $('sbJobMeta').textContent = meta;
  $('jobMeta').textContent = run ? meta.replace(/^\d+ % · /, '') : meta;   // le pourcentage est déjà affiché en grand
  if (!run) $('jobPct').textContent = '';
  $('jobChip').textContent = S.chip?.name || '';
  if (f != null) { $('jobBar').style.width = Math.round(f * 100) + '%'; if (run) $('jobPct').textContent = prep ? '' : Math.round(f * 100) + ' %'; }
  $('jobCancel').style.display = run ? '' : 'none'; $('jobClose').style.display = run ? 'none' : '';
  $('sbJob').style.display = kind === 'idle' ? 'none' : '';
  if (run && !job.liveAct) $('jobAct').style.display = 'none';
}
function jobAction(label, cls, fn) { const b = $('jobAct'); b.style.display = label ? '' : 'none'; b.className = 'act ' + (cls || ''); b.innerHTML = label ? `<svg class="ico" style="width:13px"><use href="#i-ext"/></svg>${esc(label)}` : ''; b.onclick = fn; }
const stepSpans = list => list.map(([s, l]) => `<span class="${s}">${s === 'done' ? '✓' : s === 'fail' ? '✕' : s === 'warn' ? '!' : s === 'now' ? '●' : '○'} ${esc(l)}</span>`).join('');
/** `list` : étapes de l'opération ; la préparation du programmateur (tensions, contacts) s'affiche devant, cochée au premier bloc. */
function jobSteps(list) {
  job.steps = list;
  if (job.prep === 'now' && list.some(x => x[0] === 'done')) job.prep = 'done';
  if (list.length) list = [[job.prep, 'Préparation'], ...(job.prep === 'done' ? list : list.map(x => ['', x[1]]))];
  const k = list.findIndex(x => x[0] === 'now');
  $('jobSteps').innerHTML = (k >= 0 ? `<span class="cur">Étape ${k + 1}/${list.length} : ${esc(list[k][1])}</span>` : '') + stepSpans(list);
}
function stepUpdate(i, s) { if (job.steps[i]) { job.steps[i][0] = s; jobSteps(job.steps); } }
let progFn = null, dataFn = null;
function jobProgress(label, lo = 0, hi = 1) {
  job.label = label; job.g = lo; job.end = null; job.ready = false; jobTick();
  progFn = f => { if (f > 0 && !job.ready) { job.ready = true; if (job.prep === 'now') { job.prep = 'done'; jobSteps(job.steps); } }
    const now = performance.now(), el = now - job.t0; job.g = lo + (hi - lo) * f;
    job.end = job.g > 0.03 ? now + el / job.g - el : null; jobTick(); };
}
/** Rafraîchi à chaque bloc et 4 fois par seconde : le temps avance même entre deux blocs. */
function jobTick() {
  if (!S.busy || !job.label) return;
  const now = performance.now(), left = job.end == null ? null : Math.max(0, (job.end - now) / 1000);
  const prep = job.prep === 'now';
  jobSet('run', prep ? 'Préparation…' : job.label + '…', `${prep ? '' : Math.round(job.g * 100) + ' % · '}${((now - job.t0) / 1000).toFixed(0)} s${!prep && !job.ready ? ` · ${tr('préparation')}` : ''}${left != null ? ' · reste ≈ ' + left.toFixed(0) + ' s' : ''}`, job.g);
}
listen('gc-progress', e => progFn && progFn(e.payload));
listen('gc-data', e => dataFn && dataFn(e.payload.offset, e.payload.bytes));
/** Ligne du pilote ; une broche sans contact est retenue : le résultat de l'opération ne sera pas fiable. */
function driverLog(kind, text) { const m = /^Attention, (.+) : la lecture peut être fausse$/.exec(text); if (m) job.contact = m[1]; log(kind, text); }
listen('gc-log', e => driverLog(e.payload.kind, e.payload.text));
$('jobCancel').onclick = () => { $('jobCancel').disabled = true; invoke('cancel'); log('warn', 'Annulation demandée…'); };
$('sbJob').onclick = () => openWnd('wJob');

/* ===================== fenêtre d'ouverture et d'enregistrement ===================== */
const FILE_CLOSE = 5;   // secondes avant la fermeture automatique
const FILE_GAUGE = 600, FILE_TICK = 20;   // ms : durée minimale de la jauge, pour qu'on la voie avancer même sur un petit fichier
const sav = { on: '', timer: null, left: 0, anim: null, shown: 0, goal: 0, end: null };   // on : 'open' ou 'save' pendant l'opération
function fileShow(kind, state, path) {
  const w = $('wSave');
  if (!w.classList.contains('open')) openWnd('wSave');
  w.classList.remove('run', 'ok', 'bad'); w.classList.add(kind); w.style.zIndex = 76;   // devant la comparaison qui vient de s'ouvrir
  $('savDot').className = 'dot' + (kind === 'ok' ? ' on' : kind === 'bad' ? ' bad' : '');
  $('savState').textContent = state; $('savPath').textContent = path;
}
function fileBar(f) { sav.shown = f; $('savBar').style.width = $('savPct').textContent = Math.round(f * 100) + '%'; }
function fileStop() { clearInterval(sav.timer); clearInterval(sav.anim); sav.anim = sav.end = null; }
function fileCount() {
  if (!$('wSave').classList.contains('open')) return clearInterval(sav.timer);   // déjà fermée à la main
  if (sav.left <= 0) { clearInterval(sav.timer); closeWnd('wSave'); return; }
  $('savClose').textContent = `Fermer (${sav.left--} s)`;
}
function fileStart(what) {
  fileStop(); closeWnd('wSave'); $('savClose').textContent = 'Fermer'; sav.on = sav.what = what; sav.pick = sav.bad = false; sav.now = 1; sav.goal = 0; fileBar(0);
  $('savTitle').textContent = what === 'open' ? 'Ouverture' : 'Enregistrement';
}
/** Étapes cochées sous la jauge ; pendant le choix, la jauge est animée et sans pourcentage : rien n'est encore à mesurer. */
function fileSteps(now) {
  const list = [['', 'Choix du fichier'], ['', sav.what === 'open' ? 'Lecture du fichier' : 'Écriture du fichier']].slice(sav.pick ? 0 : 1), k = list.length - 2 + now;
  $('savSteps').innerHTML = stepSpans(list.map(([, l], i) => [i < k ? 'done' : i > k ? '' : sav.bad ? 'fail' : 'now', l]));
  $('wSave').classList.toggle('prep', !now && !sav.bad); if (!now) $('savPct').textContent = '';
}
/** Montre la fenêtre derrière le choix du fichier : Windows met plus d'une demi-seconde à rendre la main après « Ouvrir ». */
const filePick = () => { fileShow('run', 'Choix du fichier…', ''); sav.pick = true; fileSteps(sav.now = 0); };
/** Montre la fenêtre dès le début du travail ; la jauge rejoint `f` pas à pas, sans jamais le dépasser. */
function fileRun(path, f) {
  sav.goal = Math.max(sav.goal, f);
  if (sav.anim) return;
  fileShow('run', sav.on === 'open' ? 'Ouverture…' : 'Enregistrement…', path); fileSteps(sav.now = 1); fileBar(sav.shown);
  sav.anim = setInterval(() => {
    if (!$('wSave').classList.contains('open')) { sav.end = null; return clearInterval(sav.anim); }   // fermée à la main : elle ne revient pas
    fileBar(Math.min(sav.goal, sav.shown + FILE_TICK / FILE_GAUGE));
    if (sav.shown >= 1 && sav.end) { const end = sav.end; fileStop(); end(); }
  }, FILE_TICK);
}
/** Travail fini : la jauge va au bout, puis le compte à rebours commence. */
function fileDone(state, path, size) {
  fileRun(path, 1); sav.on = '';
  sav.end = () => { fileSteps(2); fileShow('ok', state, `${path} · ${size.toLocaleString('fr-FR')} octets`); sav.left = FILE_CLOSE; fileCount(); sav.timer = setInterval(fileCount, 1000); };
}
function fileFail(state, e) { fileStop(); sav.on = ''; sav.bad = true; fileShow('bad', state, String(e?.message || e)); fileSteps(sav.now); fileBar(0); }   // reste ouverte
listen('gc-save', e => sav.on === 'save' && fileRun(e.payload.path, e.payload.done));
listen('gc-open', e => sav.on === 'open' && fileRun(e.payload.path, e.payload.done));
/** Enregistre par `save_file` (choix du fichier) ou `write_file` (chemin connu) ; rend le chemin, ou null si annulé. */
async function saveOut(cmd, args) {
  fileStart('save');
  if (cmd === 'save_file') filePick(); else fileRun(args.path, 0);
  try {
    const r = await invoke(cmd, cmd === 'save_file' ? { ...args, label: tr(SAVE_LABELS[args.kind] || 'Binaire') } : args), path = cmd === 'save_file' ? r : args.path;
    if (!path) { sav.on = ''; closeWnd('wSave'); return null; }
    fileDone('Fichier enregistré', path, args.bytes.length);
    return path;
  } catch (e) { fileFail("Échec de l'enregistrement", e); throw e; }
}
/** Choisit un fichier, le lit puis le confie à `use(fichier, octets)`, qui rend un motif s'il le refuse. Rend le fichier, ou null (annulé, refusé, illisible). */
async function openWith(title, use, filters = OPEN_FILTERS) {
  fileStart('open'); filePick();
  try {
    const f = await invoke('open_file', { title: tr(title), dir: S.settings.openDir || null, filters: filters.map(([l, e]) => [tr(l), e]) });
    if (!f) { sav.on = ''; closeWnd('wSave'); return null; }
    const dir = f.path.replace(/[^\\/]*$/, ''); if (dir !== S.settings.openDir) { S.settings.openDir = dir; saveSettings(); }   // repris à la prochaine ouverture
    const bad = await use(f, Uint8Array.from(f.bytes));
    if (bad) { fileFail("Échec de l'ouverture", bad); return null; }
    fileDone('Fichier ouvert', f.path, f.bytes.length);
    return f;
  } catch (e) { log('err', e?.message || e); fileFail("Échec de l'ouverture", e); return null; }
}

function updateButtons() {
  const c = S.chip, conn = !!S.conn;
  document.querySelectorAll('.chipop').forEach(b => { b.disabled = S.busy || (!conn && b.dataset.cmd !== 'pasapas') || !c || !c.ops.includes(b.dataset.need); });
  document.querySelectorAll('#programmation .tb:not(.chipop)').forEach(b => { b.disabled = S.busy && b.dataset.cmd !== 'goto' && b.dataset.cmd !== 'find'; });
  if ($('undoBtn')) updUndo();
  renderTension();
}
async function run(label, steps, fn) {
  if (S.busy) return false;
  if (!(await leaveEdit())) return false;
  S.busy = true; updateButtons(); job.t0 = performance.now(); job.prep = 'now'; job.contact = ''; jobSteps(steps); job.label = label; job.g = 0; job.end = null; jobSet('run', 'Préparation…', '', 0);
  $('jobCancel').disabled = false; openWnd('wJob'); job.timer = setInterval(jobTick, 250);
  let ok = true;
  try { await fn(); }
  catch (e) { ok = false; const m = String(e?.message || e); if (m === 'opération annulée') jobSet('bad', 'Opération annulée', label); else jobSet('bad', label + ' : échec', m.slice(0, 300)); jobAction('Journal', 'bad', () => openWnd('wLog')); log('err', `${label} : ${m}`); if (job.prep === 'now') { job.prep = 'fail'; jobSteps(job.steps); } else job.steps.forEach((s, i) => s[0] === 'now' && stepUpdate(i, 'fail')); }
  finally { clearInterval(job.timer); job.label = ''; S.busy = false; progFn = null; dataFn = null; S.live = null; updateButtons(); renderAll();
    if (job.kind === 'ok' && (A().jobClose || SER.on)) closeWnd('wJob'); }
  return ok;
}
const call = async (req, data) => {
  const c = req.device && S.byKey.get(req.device); let ok = false;
  try { const r = await invoke('call', { req, data: data ? Array.from(data) : null }); ok = true; return r; }
  finally { if (c || req.op === 'detect') { S.tension = ok && gardeTension(c) ? c : null; renderTension(); } }
};
/** Une SRAM reste alimentée après une opération, pour garder son contenu. Les autres puces sont coupées à chaque fois. */
const gardeTension = c => c?.cat === 'SRAM (test)';
function renderTension() { const b = $('horsup'); b.style.display = S.conn && S.tension ? '' : 'none'; b.disabled = !!S.busy; }
$('horsup').onclick = async () => { if (S.busy) return; await disconnect(); log('ok', 'Alimentation coupée : la puce peut être retirée'); };
const elapsed = () => ((performance.now() - job.t0) / 1000).toFixed(1).replace('.', ',') + ' s';
/** « somme 16 bits E000 », « md5 … » selon l'option choisie. */
const sumStr = d => `${(GCFile.SUMS[A().sumType] || GCFile.SUMS.sum16)[0].toLowerCase()} ${GCFile.digest(A().sumType, d)}`;

/** Fin d'une opération lue avec une broche sans contact : orange, jamais une réussite. Rend vrai si c'est le cas. */
function contactWarn(i, state) {
  if (!job.contact) return false;
  stepUpdate(i, 'warn'); jobSet('warn', state, `${job.contact} : nettoie les broches, replace la puce et recommence`, 1);
  jobAction('Journal', 'warn', () => openWnd('wLog')); log('warn', `${state} : ${job.contact}`);
  return true;
}
/** Lit la puce ; `target` 'buf' remplit le tampon en direct, sinon un tableau à part. */
async function readChip(target, label, lo, hi, live = false) {
  const size = S.size, data = new Uint8Array(size).fill(0xff), known = new Uint8Array(pages()), startPage = S.page;
  S.live = { target, data, known };
  let last = 0;
  if (live) {   // vérification : la fenêtre de comparaison se remplit pendant la relecture
    S.cmp = { kind: 'chip', live: true, a: S.buf, b: data, known, labelA: S.bufName || tr('tampon'), labelB: `${S.chip.name} · relecture en cours`, diffs: [] };
    job.liveAct = true; jobAction('Comparaison en direct', '', () => openWnd('wCmp'));
  }
  dataFn = (off, bytes) => { const n = Math.min(bytes.length, size - off); data.set(bytes.slice(0, n), off); for (let p = off >> 9; p <= (off + n - 1) >> 9; p++) known[p] = 1;
    if (target === 'buf') { S.buf.set(bytes.slice(0, n), off); if (S.page !== off >> 9 && document.activeElement !== $('hex')) S.page = off >> 9; renderPage(); }
    if (live && S.cmp?.live) {
      for (let i = off; i < off + n; i++) if (S.buf[i] !== data[i]) S.cmp.diffs.push(i);
      const now = performance.now();
      if ($('wCmp').classList.contains('open') && now - last > 120) { last = now; if (cFollow) cPage = off >> 9; renderCmp(); renderSegs(); }
    } };
  jobProgress(label, lo, hi);
  try {
    const r = Uint8Array.from(await call({ op: 'read', device: S.chip.key }));
    return r.length ? r : data;
  } finally {
    dataFn = null; S.live = null; S.page = startPage; job.liveAct = false;
    if (S.cmp?.live) { S.cmp.live = false; S.cmp.labelB = `${S.chip.name} · relecture interrompue`; }
  }
}
let cFollow = true;   // la fenêtre suit la relecture tant que l'utilisateur ne change pas de page
function finishCompare(back, steps, i) {
  S.lastRead = back.slice(); cFollow = true;
  S.cmp = { kind: 'chip', a: S.buf, b: back, labelA: S.bufName || tr('tampon'), labelB: `${S.chip.name} · ${new Date().toLocaleTimeString('fr-FR')}`, diffs: diffList(S.buf, back) };
  const n = S.cmp.diffs.length;
  if (n) {
    const f = S.cmp.diffs[0]; stepUpdate(i, 'fail');
    jobSet('bad', `Vérification : ${n} divergence${n > 1 ? 's' : ''}`, `${elapsed()} · première à 0x${h4(f)} · lu ${h2(back[f])}, attendu ${h2(S.buf[f])}${job.contact ? ' · ' + job.contact : ''}`, 1);
    jobAction('Voir la comparaison', 'bad', () => openWnd('wCmp'));
    log('err', `Vérification : ${n} octet(s) différent(s), premier à 0x${h4(f)} (lu ${h2(back[f])}, attendu ${h2(S.buf[f])})`);
    if (A().autoCompare) openWnd('wCmp');
  } else if (!contactWarn(i, 'Vérification non fiable')) {
    stepUpdate(i, 'done'); jobSet('ok', 'Vérification OK', `${elapsed()} · identique octet pour octet · ${sumStr(back)}`, 1);
    jobAction('Comparaison', 'ok', () => openWnd('wCmp'));
    log('ok', `Vérification OK : identique octet pour octet (${sumStr(back)})`);
  }
  if ($('wCmp').classList.contains('open')) { di = 0; cPage = n ? Math.floor(S.cmp.diffs[0] / PAGE) : cPage; renderCmp(); }
}
/** Résultat d'un contrôle vierge, seul ou après un effacement ; `i` : rang de l'étape. Rend vrai si la puce est sûrement vierge. */
function blankResult(d, i) {
  const vide = GCFile.blank(d.length), gal = GCFile.jedecSize(d.length);
  S.lastRead = d.slice(); S.cmp = null;
  if (contactWarn(i, 'Contrôle non fiable')) return false;
  let n = 0, first = -1; for (let k = 0; k < d.length; k++) if (d[k] !== vide[k]) { n++; if (first < 0) first = k; }
  if (n) { stepUpdate(i, 'fail'); jobSet('bad', 'Puce non vierge', `${n} octet(s) ≠ FF, premier à 0x${h4(first)}`, 1); log('warn', `Puce non vierge : ${n} octet(s) différent(s) de FF, premier à 0x${h4(first)}`); }
  else { stepUpdate(i, 'done'); jobSet('ok', 'Puce vierge', gal ? `${elapsed()} · tous les fusibles à 1` : `${elapsed()} · tout à FF`, 1); log('ok', gal ? 'Puce vierge ✓ (tous les fusibles à 1)' : 'Puce vierge ✓ (tout à FF)'); }
  jobAction('', '', null);
  return !n;
}

/* ===================== opérations ===================== */
const cmdRead = () => run('Lecture', [['now', 'Lecture']], async () => {
  log('info', `Lecture de ${S.chip.name} (${S.size} octets)…`);
  const before = S.buf.slice();
  let d; try { d = await readChip('buf', 'Lecture', 0, 1); } catch (e) { S.buf.set(before); throw e; }
  record(0, before, d, `lecture de ${S.chip.name}`); S.buf.set(d); S.lastRead = d.slice(); S.bufName = ''; S.bufPath = null; S.modified = false; S.cmp = null; if (S.found) findAll(S.found.pat, S.found.text, true);
  if (contactWarn(0, 'Lecture non fiable')) return;
  stepUpdate(0, 'done'); jobSet('ok', 'Lecture terminée', `${elapsed()} · ${sumStr(d)}`, 1); jobAction('', '', null);
  log('ok', `Lecture terminée en ${elapsed()} - ${sumStr(d)}`);
});
const cmdBlank = () => run('Contrôle vierge', [['now', 'Lecture'], ['', 'Contrôle']], async () => {
  const d = await readChip('other', 'Contrôle vierge', 0, 1); stepUpdate(0, 'done'); blankResult(d, 1);
});
const cmdVerify = () => run('Vérification', [['now', 'Lecture'], ['', 'Comparaison']], async () => {
  log('info', 'Vérification par relecture…');
  cFollow = true; const d = await readChip('other', 'Vérification', 0, 1, true); stepUpdate(0, 'done'); stepUpdate(1, 'now'); finishCompare(d, job.steps, 1);
});
/** Écrit le tampon (ou des adresses) ; `full` écrit tout même si une lecture récente existe. Renvoie vrai si tout s'est bien passé.
    « N'écrire que les octets modifiés » : la puce est toujours relue juste avant, car elle a pu être remplacée depuis la dernière lecture. */
async function runProgram({ addrs = null, verify = A().verify, label = 'Programmation', erase = false, full = false, noConfirm = false } = {}) {
  if (!(await leaveEdit())) return false;
  const size = S.size, target = erase ? GCFile.blank(size) : GCFile.trim(S.buf);
  let list = addrs || Array.from({ length: size }, (_, i) => i);
  const diffOnly = !addrs && !full && A().onlyDiff && !!S.lastRead && !erase;
  if (!noConfirm && !(await confirmOp(erase ? 'Effacer la puce ?' : label + ' ?', `${diffOnly ? "La puce est d'abord relue, puis seuls les octets différents sont écrits dans" : `${erase ? 'Écrire FF dans' : 'Écrire'} <b>${list.length.toLocaleString('fr-FR')}</b> octet(s) dans`} <b>${esc(S.chip.name)}</b>.<br>Le contenu actuel de la puce sera remplacé.`, erase ? 'Effacer' : 'Programmer'))) return false;
  const steps = [['now', erase ? 'Effacement' : diffOnly ? 'Écriture' : `Écriture ${list.length.toLocaleString('fr-FR')} o`]]; if (verify) steps.push(['', 'Vérification']);
  const w = diffOnly ? 1 : 0; if (diffOnly) { steps[0][0] = ''; steps.unshift(['now', 'Lecture']); }   // w : rang de l'étape d'écriture
  let same = false, vide = false;
  const ok = await run(label, steps, async () => {
    if (diffOnly) {
      const now = await readChip('other', 'Lecture', 0, 0.2);
      if (job.contact) throw new Error(`${job.contact} : opération arrêtée, nettoie les broches et replace la puce`);
      list = list.filter(a => now[a] !== target[a]); stepUpdate(0, 'done');
      if (!list.length) { same = true; S.lastRead = now.slice(); S.cmp = null; job.steps.forEach((_, i) => stepUpdate(i, 'done')); jobSet('ok', 'Rien à écrire', 'la puce contient déjà ces données', 1); jobAction('', '', null); log('ok', 'La puce contient déjà ces données : rien à écrire'); return; }
      stepUpdate(w, 'now');
    }
    S.lastRead = null;   // contenu inconnu tant que l'écriture n'est pas allée au bout
    log('info', `${label} de ${list.length} octet(s)…`);
    jobProgress(label, diffOnly ? 0.2 : 0, verify ? 0.75 : 1);
    if (erase && list.length === size) await call({ op: 'erase', device: S.chip.key });
    else await call({ op: 'write', device: S.chip.key, addrs: list.length === size ? [] : list, params: { wait: A().wait } }, target);
    stepUpdate(w, 'done'); log('ok', `${erase ? 'Effacement terminé' : 'Écriture terminée'} en ${elapsed()}`);
    if (erase) closeWnd('wCmp');   // l'effacement ne touche ni au tampon ni à son fichier
    if (erase && verify) { stepUpdate(w + 1, 'now'); vide = blankResult(await readChip('other', 'Vérification', 0.75, 1), w + 1); }
    else if (verify) { stepUpdate(w + 1, 'now'); cFollow = true; const back = await readChip('other', 'Vérification', 0.75, 1, true); finishCompare(back, job.steps, w + 1); }
    else { S.lastRead = target.slice(); S.cmp = null; jobSet('ok', label + ' terminée', `${elapsed()} · ${list.length} octet(s)`, 1); jobAction('', '', null); }
  });
  return ok && !job.contact && (erase && verify ? vide : same || !verify || !S.cmp?.diffs.length);
}

/* ===================== rapport de programmation d'une puce non testée ===================== */
const rep = { d: null, vus: new Set(), envoi: false };
const REP_CODES = {
  envoye: 'Rapport envoyé, merci !', deja: 'Ce rapport a déjà été envoyé, merci !',
  limite: "Trop de rapports envoyés pour l'instant. Réessaie plus tard ou prépare l'e-mail.",
  lien: "Enlève l'adresse web de ce que tu as saisi, puis recommence.",
  taille: "Le rapport est trop long pour l'envoi direct. Prépare l'e-mail.",
  reseau: "Le site ne répond pas : le rapport n'est pas parti. Réessaie plus tard ou prépare l'e-mail.",
};
/** Rapports déjà envoyés et puces ignorées, gardés dans les réglages : { "pilote/puce": ['+', '-', 'ignore'] }. */
const repCle = c => `${S.drv.id}/${c.key}`, repSuivi = c => S.settings.rapports[repCle(c)] || [];
function repNote(c, quoi, oui = true) {
  const l = repSuivi(c).filter(x => x !== quoi); if (oui) l.push(quoi);
  if (l.length) S.settings.rapports[repCle(c)] = l; else delete S.settings.rapports[repCle(c)];
  saveSettings();
}
const repMemoire = () => Object.keys(S.settings.rapports).length;
/** Programme la puce puis, si elle n'est pas encore validée, propose le rapport, sauf s'il est déjà parti ou si la puce est ignorée. */
async function programReport(opts = {}) {
  if (S.busy || !S.chip) return false;
  const last = S.log.at(-1), chip = S.chip; job.state = '';
  const ok = await runProgram(opts);
  if (!job.state || job.state === 'Rien à écrire') return ok;   // refusé à la confirmation, ou aucune écriture
  const cle = chip.key + (ok ? '+' : '-');
  if (GCRapport.proposer({ option: A().report, status: chip.status, ok, suivi: repSuivi(chip), annule: job.state === 'Opération annulée' || !!job.contact, deja: rep.vus.has(cle) })) {
    rep.vus.add(cle);
    openReport({ chip, op: opts.label || 'Programmation', ok, detail: job.meta, log: S.log.slice(S.log.indexOf(last) + 1) });
  }
  return ok;
}
function openReport(d) {
  rep.d = { ...d, app: appVer(), driver: `${S.drv.name} ${V(S.drv.version)}`, firmware: S.ident?.version || '', os: navigator.userAgent.match(/Windows NT [\d.]+/)?.[0] || '', date: new Date().toLocaleString('fr-FR') };
  $('repChip').textContent = d.chip.name; $('repMark').value = $('repNote').value = $('repNom').value = ''; $('repIgn').checked = false;
  repEtat(''); $('repSend').disabled = rep.envoi; renderReport(); openWnd('wRep'); $('repMark').focus();
}
/** Message sous le rapport : `ok`, `bad` ou neutre ; `mail` montre la consigne de l'e-mail. */
function repEtat(texte, etat = '', mail = false) {
  $('repState').textContent = texte; $('repState').className = 'repok ' + etat; $('repState').style.display = texte ? '' : 'none';
  $('repDone').style.display = mail ? '' : 'none';
}
const repArgs = () => [{ ...rep.d, marquage: $('repMark').value, remarque: $('repNote').value, nom: $('repNom').value }, tr, window.GC_I18N.code === 'fr' ? ' : ' : ': '];
const renderReport = () => { $('repText').textContent = GCRapport.texte(...repArgs()); };
$('repMark').oninput = $('repNote').oninput = $('repNom').oninput = () => { renderReport(); $('repSend').disabled = rep.envoi; };
const repSave = () => saveOut('save_file', { name: GCRapport.nom(rep.d), bytes: Array.from(new TextEncoder().encode('\ufeff' + GCRapport.texte(...repArgs()))), kind: 'txt' }).catch(e => log('err', e));
$('repIgn').onchange = e => repNote(rep.d.chip, 'ignore', e.target.checked);
$('repSave').onclick = async () => { const p = await repSave(); if (p) log('ok', 'Rapport enregistré : ' + p); };
$('repCopy').onclick = async () => { await navigator.clipboard.writeText(GCRapport.texte(...repArgs())).catch(() => {}); log('info', 'Rapport copié'); };
$('repMail').onclick = async () => {
  const d = rep.d, p = await repSave(); if (!p) return;
  repNote(d.chip, d.ok ? '+' : '-');
  log('ok', 'Rapport enregistré : ' + p); repEtat('', '', true);
  invoke('open_path', { target: GCRapport.mail(AB.contact, ...repArgs()) }).catch(e => log('err', e));
};
/** Envoi direct, seulement sur ce clic : le texte transmis est celui qui est affiché. */
$('repSend').onclick = async () => {
  if (rep.envoi) return;
  const d = rep.d; rep.envoi = true; $('repSend').disabled = true; repEtat('Envoi en cours…');
  const code = await invoke('send_report', { report: GCRapport.envoi(...repArgs()) }).catch(() => 'reseau');
  rep.envoi = false;
  const fait = code === 'envoye' || code === 'deja', m = REP_CODES[code] || "Le site a refusé le rapport. Prépare plutôt l'e-mail.";
  log(fait ? 'ok' : 'err', m);
  if (fait) repNote(d.chip, d.ok ? '+' : '-');
  if (rep.d === d) { repEtat(m, fait ? 'ok' : 'bad'); $('repSend').disabled = fait; } else $('repSend').disabled = false;
};
const cmdIdentify = () => run('Identification', [['now', 'Recherche I²C']], async () => {
  jobProgress('Identification');
  const r = JSON.parse(new TextDecoder().decode(Uint8Array.from(await call({ op: 'detect', family: 'i2c' }))));
  stepUpdate(0, r.found ? 'done' : 'fail');
  jobSet(r.found ? 'ok' : 'bad', r.found ? 'Puce détectée' : 'Aucune puce détectée', r.detail, 1); jobAction('', '', null);
  log(r.found ? 'ok' : 'err', r.detail + (r.acks?.length ? ` (adresses : ${r.acks.join(' ')})` : ''));
  if (r.candidates?.length === 1) pickChip(S.byKey.get(r.candidates[0]));
  else if (r.candidates?.length > 1) { const c = S.byKey.get(r.candidates[0]); $('q').value = shortName(c).replace(/^[A-Z]+(?=\d)/, ''); refreshLib(); }
});

const CMDS = {
  ranger: cmdRanger, equations: () => window.GC_ATELIERS.va('gal'), open: cmdOpen, save: cmdSave, saveAs: cmdSaveAs, saveImage: cmdSaveImage, saveProject: () => saveProject(false), saveProjectAs: () => saveProject(true), closeProject, compareFile: cmdCompareFile, fill: cmdFill, find: cmdFind,
  goto: () => { $('gotoAddr').focus(); $('gotoAddr').select(); },
  identify: cmdIdentify, read: cmdRead, blank: cmdBlank, verify: cmdVerify,
  erase: () => runProgram({ erase: true, label: 'Effacement' }),
  program: () => programReport(), pasapas: () => window.GC_PASAPAS.ouvre(), serial: () => openSerial(),
};
document.querySelector('.toolbar').addEventListener('click', e => {
  if (e.target.closest('#saveMore')) { $('saveMenu').classList.toggle('open'); e.stopPropagation(); return; }
  const b = e.target.closest('[data-cmd]'); $('saveMenu').classList.remove('open'); if (b && !b.disabled) CMDS[b.dataset.cmd](); });
document.addEventListener('click', e => { if (!e.target.closest('.tbsplit')) $('saveMenu').classList.remove('open'); });

/* ===================== inspecteur : les octets sous le curseur lus de plusieurs façons ===================== */
const INSP = [
  ['8 bits', [['u8', 'Non signé', 1], ['i8', 'Signé', 1], ['bin', 'Binaire', 1], ['chr', 'Caractère', 1]]],
  ['16 bits · octet faible d\'abord (Z80, 8051, x86, AVR)', [['u16l', 'Non signé', 2], ['i16l', 'Signé', 2]]],
  ['16 bits · octet fort d\'abord (68000, 6809)', [['u16b', 'Non signé', 2], ['i16b', 'Signé', 2]]],
  ['32 bits · octet faible d\'abord', [['u32l', 'Non signé', 4], ['i32l', 'Signé', 4], ['f32l', 'Flottant', 4]]],
  ['32 bits · octet fort d\'abord', [['u32b', 'Non signé', 4], ['i32b', 'Signé', 4], ['f32b', 'Flottant', 4]]],
];
/** Lit (ou écrit si `v` est donné) le type `t` à l'adresse `a`. */
function inspGet(t, a) {
  const dv = new DataView(S.buf.buffer, S.buf.byteOffset + a), le = t.endsWith('l');
  switch (t) {
    case 'u8': return dv.getUint8(0); case 'i8': return dv.getInt8(0);
    case 'bin': return dv.getUint8(0).toString(2).padStart(8, '0').replace(/(....)/, '$1 ');
    case 'chr': { const v = dv.getUint8(0); return v >= 32 && v < 127 ? String.fromCharCode(v) : v < 32 ? '^' + String.fromCharCode(v + 64) : '·'; }
    case 'u16l': case 'u16b': return dv.getUint16(0, le); case 'i16l': case 'i16b': return dv.getInt16(0, le);
    case 'u32l': case 'u32b': return dv.getUint32(0, le); case 'i32l': case 'i32b': return dv.getInt32(0, le);
    case 'f32l': case 'f32b': { const f = dv.getFloat32(0, le); return Number.isFinite(f) ? +f.toPrecision(7) : String(f); }
  }
}
function inspEncode(t, txt) {
  const n = /16/.test(t) ? 2 : /32/.test(t) ? 4 : 1, out = new Uint8Array(n), dv = new DataView(out.buffer), le = t.endsWith('l');
  txt = String(txt).trim().replace(/\s+/g, '').replace(',', '.');
  const num = /^[-+]?0x[0-9a-f]+$/i.test(txt) ? parseInt(txt, 16) : Number(txt);
  const range = (lo, hi) => { if (!Number.isInteger(num) || num < lo || num > hi) throw new Error(`valeur entre ${lo} et ${hi} attendue`); };
  switch (t) {
    case 'u8': range(0, 255); dv.setUint8(0, num); break; case 'i8': range(-128, 127); dv.setInt8(0, num); break;
    case 'bin': if (!/^[01]{1,8}$/.test(txt)) throw new Error('8 chiffres binaires attendus'); out[0] = parseInt(txt, 2); break;
    case 'chr': if (txt.length !== 1 || txt.charCodeAt(0) > 255) throw new Error('un caractère attendu'); out[0] = txt.charCodeAt(0); break;
    case 'u16l': case 'u16b': range(0, 65535); dv.setUint16(0, num, le); break; case 'i16l': case 'i16b': range(-32768, 32767); dv.setInt16(0, num, le); break;
    case 'u32l': case 'u32b': range(0, 4294967295); dv.setUint32(0, num, le); break; case 'i32l': case 'i32b': range(-2147483648, 2147483647); dv.setInt32(0, num, le); break;
    case 'f32l': case 'f32b': if (!Number.isFinite(num)) throw new Error('nombre attendu'); dv.setFloat32(0, num, le); break;
  }
  return out;
}
function renderInsp() {
  if (!$('wInsp').classList.contains('open') || $('inspBody').contains(document.activeElement)) return;
  if (!S.size) { $('inspBody').innerHTML = '<div class="empty">Choisis une puce.</div>'; return; }
  const a = S.cur, left = S.size - a;
  $('inspSub').textContent = `0x${h4(a)}`;
  $('inspBody').innerHTML = `<div class="ihead"><span>Adresse <b class="mono">0x${h4(a)}</b></span><span class="mono dim">${Array.from(S.buf.subarray(a, a + 4), h2).join(' ')}</span></div>` +
    INSP.map(([g, rows]) => `<div class="igrp">${esc(g)}</div>` + rows.map(([t, l, n]) => {
      if (n > left) return `<div class="irow"><span>${esc(l)}</span><span class="dim">fin de la puce</span><span></span></div>`;
      const v = inspGet(t, a), hx = n > 1 ? '0x' + Array.from(S.buf.subarray(a, a + n), h2)[t.endsWith('l') ? 'reverse' : 'slice']().join('') : '0x' + h2(S.buf[a]);
      return `<div class="irow"><span>${esc(l)}</span><input class="mono" data-t="${t}" value="${esc(v)}" title="Taper une valeur puis Entrée pour l'écrire (annulable)"><span class="mono dim">${t.startsWith('f') || t === 'chr' || t === 'bin' ? '' : hx}</span></div>`;
    }).join('')).join('') +
    `<p class="hint" style="padding:8px 14px">Valeurs lues à partir du curseur. Taper une valeur puis ${kb('Entrée')} écrit les octets correspondants (${kb('Ctrl Z')} pour annuler). Décimal ou 0x… pour l'hexadécimal.</p>`;
}
const openInsp = () => { openWnd('wInsp'); const w = $('wInsp'); w.style.left = Math.max(0, innerWidth - w.offsetWidth - 30) + 'px'; w.style.top = '150px'; renderInsp(); };
$('inspBtn').onclick = () => $('wInsp').classList.contains('open') ? closeWnd('wInsp') : openInsp();
$('inspBody').onkeydown = e => {
  const i = e.target.closest('input[data-t]'); if (!i) return;
  if (e.key === 'Escape') { e.stopPropagation(); i.blur(); renderInsp(); return; }
  if (e.key !== 'Enter') return;
  try { const d = inspEncode(i.dataset.t, i.value); change(S.cur, d, `inspecteur : ${d.length} octet${d.length > 1 ? 's' : ''} en 0x${h4(S.cur)}`); log('info', `Inspecteur : ${Array.from(d, h2).join(' ')} écrit en 0x${h4(S.cur)}`); i.blur(); renderInsp(); }
  catch (er) { log('warn', `Inspecteur : ${er.message}`); i.select(); }
};
$('inspBody').addEventListener('focusout', () => setTimeout(renderInsp, 0));

/* ===================== programmation en série : un numéro différent dans chaque puce ===================== */
const SER = { on: false, stop: false, hist: [] };
const serCfg = () => (A().serial ??= structuredClone(DEFAULTS.app.serial));
const SER_FMT = { le: 'Binaire, octet faible d\'abord (Z80, 8051, AVR, x86)', be: 'Binaire, octet fort d\'abord (68000, 6809)', bcd: 'BCD (2 chiffres par octet)', ascii: 'Texte décimal (ASCII)', hex: 'Texte hexadécimal (ASCII)' };
const serMax = c => c.fmt === 'ascii' ? 10n ** BigInt(c.len) - 1n : c.fmt === 'bcd' ? 10n ** BigInt(2 * c.len) - 1n : 256n ** BigInt(c.len) - 1n;
/** Numéro → octets à écrire, selon le format choisi. */
function serBytes(n, c) {
  const v = BigInt(n), out = new Uint8Array(c.len);
  if (v < 0n || v > serMax(c)) throw new Error(`n° ${n} trop grand pour ${c.len} ${c.fmt === 'ascii' || c.fmt === 'hex' ? 'caractère' : 'octet'}${c.len > 1 ? 's' : ''}`);
  if (c.fmt === 'le' || c.fmt === 'be') { for (let i = 0; i < c.len; i++) out[i] = Number((v >> BigInt(8 * i)) & 255n); if (c.fmt === 'be') out.reverse(); }
  else if (c.fmt === 'bcd') { const s = v.toString().padStart(2 * c.len, '0'); for (let i = 0; i < c.len; i++) out[i] = (+s[2 * i] << 4) | +s[2 * i + 1]; }
  else out.set(new TextEncoder().encode((c.fmt === 'hex' ? v.toString(16).toUpperCase() : v.toString()).padStart(c.len, '0')));
  return out;
}
const serName = (n, c = serCfg()) => c.fmt === 'ascii' || c.fmt === 'bcd' ? String(n).padStart(c.fmt === 'ascii' ? c.len : 2 * c.len, '0') : c.fmt === 'hex' ? Number(n).toString(16).toUpperCase().padStart(c.len, '0') : `${n} (0x${Number(n).toString(16).toUpperCase().padStart(2 * c.len, '0')})`;
function serCheck(c) {
  if (!S.chip || !S.size) return 'Choisis d\'abord une puce.';
  if (!S.chip.ops.includes('write')) return `${S.chip.name} n'est pas encore programmable.`;
  if (!(c.len >= 1 && c.len <= 16)) return 'Taille entre 1 et 16.';
  if (c.addr < 0 || c.addr + c.len > S.size) return `La zone 0x${h4(Math.max(0, c.addr))}-0x${h4(Math.max(0, c.addr + c.len - 1))} dépasse la taille de la puce.`;
  try { serBytes(c.next, c); } catch (e) { return e.message; }
  return '';
}
function renderSerial() {
  if (!$('wSerial').classList.contains('open')) return;
  const c = serCfg(), err = serCheck(c);
  let prev = ''; if (!err) prev = Array.from(serBytes(c.next, c), h2).join(' ');
  $('serSub').textContent = SER.on ? 'en cours' : S.chip ? S.chip.name : '';
  const dis = SER.on ? ' disabled' : '';
  $('serBody').innerHTML = `<div class="sgrid">
      <div class="form">
        <label>Adresse</label><div class="frow"><span class="field">0x<input id="serAddr" value="${h4(c.addr)}"${dis}></span><button class="ghost" id="serCur"${dis}>= curseur (0x${h4(S.cur)})</button></div>
        <label>Format</label><select id="serFmt"${dis}>${Object.entries(SER_FMT).map(([k, l]) => `<option value="${k}"${k === c.fmt ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <label>Taille</label><div class="frow"><input id="serLen" type="number" min="1" max="16" value="${c.len}"${dis}><span class="hint">${c.fmt === 'ascii' || c.fmt === 'hex' ? 'caractères' : 'octets'} · jusqu'à ${serMax(c).toLocaleString('fr-FR')}</span></div>
        <label>Premier n°</label><input id="serStart" type="number" min="0" value="${c.start}"${dis}>
        <label>Pas</label><input id="serStep" type="number" min="1" value="${c.step}"${dis}>
        <label>Prochain n°</label><div class="frow"><input id="serNext" type="number" min="0" value="${c.next}"${dis}><button class="ghost" id="serReset"${dis}>Revenir au premier</button></div>
        <span></span><label class="chk"><input type="checkbox" id="serDetect"${c.detect ? ' checked' : ''}${dis}> Détecter le changement de puce (EEPROM I²C seulement)</label>
      </div>
      <div class="sprev">${err ? `<div class="bad">${esc(err)}</div>` : `<div class="hint">Prochaine puce</div><div class="big">n° ${esc(serName(c.next, c))}</div><div class="hint">écrit en 0x${h4(c.addr)} :</div><div class="mono big2">${prev}</div>`}
        <div class="hint" style="margin-top:12px">Chaque puce est entièrement écrite puis vérifiée. Le tampon garde le reste du contenu ; seule cette zone change d'une puce à l'autre.</div></div>
    </div>
    <div class="mbar">${SER.on ? `<button class="ghost" id="serStop"${SER.stop ? ' disabled' : ''}>${SER.stop ? 'Arrêt après cette puce…' : 'Arrêter après cette puce'}</button>`
      : `<button class="prim" id="serGo"${err || !S.conn ? ' disabled' : ''}><svg class="ico" style="width:14px"><use href="#i-serial"/></svg>Démarrer la série</button>${S.conn ? '' : '<span class="hint">programmateur non connecté</span>'}`}
      <span class="grow"></span>${SER.hist.length ? `<span class="hint">${SER.hist.filter(h => h.ok).length} réussie(s) · ${SER.hist.filter(h => !h.ok).length} échec(s)</span><button class="ghost" id="serCopy">Copier l'historique</button>` : ''}</div>
    ${SER.hist.length ? `<div class="mlist">${SER.hist.map(h => `<div class="mrow"><i style="background:${h.ok ? 'var(--ok)' : 'var(--err)'}"></i><span class="mono">n° ${esc(h.name)}</span><span class="mono dim">${h.at}</span><span class="lab">${h.ok ? 'programmée et vérifiée' : 'échec'}</span><span class="mono dim">${esc(h.sum)}</span></div>`).join('')}</div>` : ''}`;
}
const openSerial = () => { openWnd('wSerial'); renderSerial(); };
$('serBody').onchange = e => {
  const c = serCfg(), id = e.target.id, v = e.target.value;
  if (id === 'serAddr') c.addr = parseInt(v, 16) || 0;
  if (id === 'serFmt') c.fmt = v;
  if (id === 'serLen') c.len = Math.max(1, Math.min(16, parseInt(v, 10) || 1));
  if (id === 'serStart') c.start = Math.max(0, parseInt(v, 10) || 0);
  if (id === 'serStep') c.step = Math.max(1, parseInt(v, 10) || 1);
  if (id === 'serNext') c.next = Math.max(0, parseInt(v, 10) || 0);
  if (id === 'serDetect') c.detect = e.target.checked;
  saveSettings(); renderSerial();
};
$('serBody').onclick = e => {
  const c = serCfg();
  if (e.target.closest('#serCur')) { c.addr = S.cur; saveSettings(); renderSerial(); }
  if (e.target.closest('#serReset')) { c.next = c.start; saveSettings(); renderSerial(); }
  if (e.target.closest('#serGo')) serialRun();
  if (e.target.closest('#serStop')) { SER.stop = true; log('info', 'Série : arrêt après cette puce'); renderSerial(); }
  if (e.target.closest('#serCopy')) { navigator.clipboard.writeText(SER.hist.slice().reverse().map(h => `${h.at}\tn° ${h.name}\t${h.ok ? 'OK' : 'ÉCHEC'}\t${h.sum}`).join('\r\n')).catch(() => {}); log('info', 'Historique de la série copié'); }
};
async function serialRun() {
  const c = serCfg(), err = serCheck(c);
  if (err) return log('warn', 'Série : ' + err);
  if (!S.conn) return log('warn', 'Série : programmateur non connecté');
  if ((await dialog({ title: 'Programmer en série ?', message: `Chaque puce <b>${esc(S.chip.name)}</b> sera entièrement écrite puis vérifiée, avec son propre numéro en 0x${h4(c.addr)} (${esc(SER_FMT[c.fmt].toLowerCase())}, ${c.len} ${c.fmt === 'ascii' || c.fmt === 'hex' ? 'caractères' : 'octets'}).<br>Premier numéro : <b>${esc(serName(c.next, c))}</b>. Entre deux puces, GravéoCraft attend que tu changes de puce.`, buttons: [['Annuler', null], ['Démarrer', true]] })) !== true) return;
  const keep = S.buf.slice(c.addr, c.addr + c.len); let done = 0, bad = 0;
  SER.on = true; SER.stop = false; renderSerial(); log('info', `Série démarrée à partir du n° ${serName(c.next, c)}`);
  try {
    while (!SER.stop) {
      const n = c.next; S.buf.set(serBytes(n, c), c.addr); renderAll();
      const ok = await runProgram({ full: true, verify: true, noConfirm: true, label: `Série n° ${serName(n, c)}` });
      SER.hist.unshift({ n, name: serName(n, c), ok, at: new Date().toLocaleTimeString('fr-FR'), sum: sumStr(S.buf) });
      log(ok ? 'ok' : 'err', ok ? `Série : puce n° ${serName(n, c)} programmée et vérifiée` : `Série : échec sur la puce n° ${serName(n, c)}`);
      if (ok) { done++; c.next = n + c.step; saveSettings(); } else bad++;
      renderSerial();
      if (SER.stop) break;
      if (ok) { try { serBytes(c.next, c); } catch (e) { log('warn', `Série : ${e.message}, fin de la série`); break; } }
      const r = await serWait(ok, n, c);
      if (r === 'skip') { c.next = n + c.step; saveSettings(); }
      if (r === 'stop') break;
    }
  } finally {
    S.buf.set(keep, c.addr); S.cmp = null; S.lastRead = null;   // le tampon ne correspond plus à la dernière puce (son numéro)
    SER.on = false; SER.stop = false; renderAll(); renderSerial();
    log('info', `Série terminée : ${done} puce${done > 1 ? 's' : ''} programmée${done > 1 ? 's' : ''}${bad ? `, ${bad} échec${bad > 1 ? 's' : ''}` : ''} · prochain n° ${serName(c.next, c)}`);
  }
}
/** Attend le changement de puce : Entrée, bouton, ou détection I²C (puce retirée puis remise). */
async function serWait(ok, n, c) {
  let open = true;
  const p = dialog(ok
    ? { title: `Puce n° ${serName(n, c)} programmée ✓`, message: `Retire-la, mets la puce suivante (n° <b>${esc(serName(c.next, c))}</b>) et ferme le levier, puis ${kb('Entrée')}.${c.detect ? '<br><span class="hint">Détection I²C active : la nouvelle puce sera vue toute seule.</span>' : ''}`, buttons: [['Arrêter la série', 'stop'], ['Puce suivante', 'next']] }
    : { title: `Échec sur la puce n° ${serName(n, c)}`, message: 'Vérifie qu\'elle est bien en place (encoche, levier) ou mets-en une autre.<br>« Refaire » reprogramme le même numéro.', buttons: [['Arrêter la série', 'stop'], ['Passer ce numéro', 'skip'], ['Refaire', 'retry']] });
  if (ok && c.detect) (async () => {
    let gone = false;
    while (open) {
      await new Promise(r => setTimeout(r, 700)); if (!open) break;
      let found; try { found = JSON.parse(new TextDecoder().decode(Uint8Array.from(await call({ op: 'detect', family: 'i2c' })))).found; } catch (e) { continue; }
      if (!found) gone = true; else if (gone && open) { log('info', 'Série : nouvelle puce détectée'); dialog.close?.('next'); break; }
    }
  })();
  const r = await p; open = false;
  return r ?? 'stop';
}

/* ===================== fenêtres ===================== */
function openWnd(id) {
  const w = $(id); w.classList.add('open');
  if (id !== 'wJob' || !w.style.left) {   // la fenêtre de progression reste où on l'a mise
    w.style.left = Math.max(0, (innerWidth - w.offsetWidth) / 2) + 'px'; w.style.top = Math.max(0, (innerHeight - w.offsetHeight) / 2) + 'px'; }
  document.querySelectorAll('.wnd').forEach(x => x.style.zIndex = 70); w.style.zIndex = 75;
  if (id === 'wCmp') { if (!S.cmp) { closeWnd(id); return log('info', 'Rien à comparer : lance une vérification ou « Comparer » avec un fichier.'); } di = 0; cPage = S.cmp.diffs.length ? Math.floor(S.cmp.diffs[0] / PAGE) : 0; renderCmp(); }
  if (id === 'wLog') { renderLog(); const jt = $('jtable'); jt.scrollTop = jt.scrollHeight; }
}
/** Une fenêtre flottante garde toujours sa barre de titre dans l'appli, même quand on la rétrécit. */
const keepIn = w => { w.style.left = Math.max(0, Math.min(w.offsetLeft, innerWidth - w.offsetWidth)) + 'px'; w.style.top = Math.max(0, Math.min(w.offsetTop, innerHeight - w.offsetHeight)) + 'px'; };
addEventListener('resize', () => document.querySelectorAll('.wnd.open').forEach(keepIn));
const closeWnd = id => $(id).classList.remove('open');
document.addEventListener('click', e => { const o = e.target.closest('[data-open]'); if (o) openWnd(o.dataset.open); const c = e.target.closest('[data-close]'); if (c) closeWnd(c.closest('.wnd').id); });
document.querySelectorAll('.wnd').forEach(w => {
  w.addEventListener('mousedown', () => { document.querySelectorAll('.wnd').forEach(x => x.style.zIndex = 70); w.style.zIndex = 75; });
  w.querySelector('.wt').addEventListener('mousedown', e => { if (e.target.closest('button')) return; const sx = e.clientX - w.offsetLeft, sy = e.clientY - w.offsetTop;
    const mv = ev => { w.style.left = Math.max(80 - w.offsetWidth, Math.min(ev.clientX - sx, innerWidth - 80)) + 'px'; w.style.top = Math.max(0, Math.min(ev.clientY - sy, innerHeight - 40)) + 'px'; };
    const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); }; addEventListener('mousemove', mv); addEventListener('mouseup', up); });
});

/* ===================== options ===================== */
const tog = (k, l, d) => ({ t: 'bool', k, l, d }), num = (k, l, d, u, min, max) => ({ t: 'number', k, l, d, u, min, max });
const OPT = {
  general: { g: 'Application', n: 'Général', i: 'i-gear', d: "Comportement général de l'application.", tabs: {
    'Interface': [{ t: 'theme', l: 'Thème', d: "Aussi accessible par le bouton soleil, à droite de la barre d'icônes." }, tog('autoConnect', 'Se connecter au programmateur au démarrage', 'Si un programmateur est branché.'), { t: 'sel', k: 'lang', l: 'Langue', d: "Prise en compte tout de suite. On peut ajouter une langue : un fichier .json dans le dossier langues, à côté de l'application.", choices: LANGS }],
    ...(window.GC_ABOUT?.updateUrl && { 'Mises à jour': [tog('updateAuto', 'Vérifier au démarrage', 'Lit un petit fichier de version sur le site.')] }),
  } },
  ops: { g: 'Application', n: 'Opérations', i: 'i-write', d: 'Lecture, écriture et vérification.', tabs: {
    'Écriture': [tog('verify', 'Vérifier après écriture', 'Relit la puce et compare avec le tampon.'), tog('onlyDiff', "N'écrire que les octets modifiés", "Quand la puce a déjà été lue : elle est relue juste avant l'écriture, puis seules les différences sont écrites."), num('wait', "Temps d'écriture par octet", 'Valeur de TopWin6 : 10 ms.', 'ms', 1, 50)],
    'Vérification': [tog('autoCompare', 'Ouvrir la comparaison automatiquement', "Dès qu'une divergence est trouvée.")],
    'Progression': [tog('jobClose', 'Fermer la fenêtre de progression après une réussite', 'Le résultat reste affiché dans la barre du bas.')],
    'Rapport': [tog('report', 'Proposer un rapport après une puce non testée', "Le rapport s'affiche avant tout envoi, et c'est toi qui l'envoies. Il aide à valider la puce dans la liste."), { t: 'repIgn' }],
    'Sécurité': [tog('confirm', "Confirmer avant d'effacer ou de programmer", '')],
  } },
  view: { g: 'Application', n: 'Affichage', i: 'i-panel', d: 'Tampon hexadécimal et ZIF.', tabs: {
    'Tampon': [tog('ascii', 'Colonne ASCII', 'Texte à droite des octets.'),
      tog('oneScroll', 'Un seul ascenseur', "Tout le tampon défile d'un bout à l'autre, sans la barre des pages. Sans la coche, il y a deux ascenseurs : les lignes de la page, et les pages à droite."),
      { t: 'sel', k: 'bpl', l: 'Octets par ligne', d: 'Aussi dans la barre du tampon.', int: 1, choices: [[16, '16'], [32, '32']] },
      { t: 'sel', k: 'group', l: 'Regroupement des octets', d: 'Espace tous les 2 ou 4 octets (mots de 16 ou 32 bits).', int: 1, choices: [[1, 'aucun'], [2, 'par 2'], [4, 'par 4']] },
      { t: 'sel', k: 'sumType', l: 'Somme de contrôle', d: 'Affichée dans le bandeau et le journal (somme 16 bits = « Sum » de TopWin6).', choices: Object.entries(GCFile.SUMS).map(([k, v]) => [k, v[0]]) },
      tog('heat', 'Carte de chaleur', 'Fine bande à côté des pages : gris vide, violet zéros, bleu → rouge du plus régulier au plus aléatoire.')],
    'Datasheet': [tog('dsInternal', 'Ouvrir les datasheets PDF dans GravéoCraft', 'Sinon avec le lecteur PDF de Windows. Les pages web s\'ouvrent toujours dans le navigateur.')],
    'ZIF': [tog('leverTop', 'Levier en haut', 'Retourne le dessin d\'un demi-tour. Sans la coche, le levier est en bas, comme sur le TOP853 posé devant soi, prise USB au fond.'),
      tog('zifNums', 'Numéros des broches du ZIF', ''), tog('pinColors', 'Couleur des broches selon leur fonction', 'Blanc adresse, bleu masse, rouge alim, vert bus/données, jaune NC, violet contrôle.')],
  } },
  files: { g: 'Application', n: 'Fichiers et dossiers', i: 'i-open', d: 'Emplacements et fichiers de configuration de GravéoCraft.', tabs: { 'Dossiers': [{ t: 'paths' }], 'Configuration': [{ t: 'cfg' }] } },
  log: { g: 'Application', n: 'Journal', i: 'i-panel', d: 'Conservation du journal.', tabs: { 'Journal': [num('logMax', 'Lignes conservées', 'Les plus anciennes sont oubliées au-delà.', 'lignes', 500, 100000)] } },
  keys: { g: 'Application', n: 'Raccourcis', i: 'i-cmd', d: 'Touches du clavier.', tabs: { 'Clavier': [{ t: 'keys' }] } },
  about: { g: 'Aide', n: 'À propos', i: 'i-help', d: '', tabs: { 'Le logiciel': [{ t: 'ab-soft' }], "L'Auteur": [{ t: 'ab-author' }], "Droits d'auteur": [{ t: 'ab-rights' }], 'RGPD': [{ t: 'ab-rgpd' }], 'Sources': [{ t: 'ab-sources' }], 'Mises à jour': [{ t: 'ab-update' }], 'Contact': [{ t: 'ab-contact' }] } },
};
let oCur = 'general', oTab = null, oSnap = null, oDirty = false; // oDirty : un réglage a été touché depuis l'ouverture
function optPages() {
  const { about, ...rest } = OPT, p = { ...rest };
  for (const d of S.boot.drivers) p['drv:' + d.id] = { g: 'Programmateurs', n: d.name, i: 'i-usb', dll: d.path.split(/[\\/]/).pop(), drv: d.id, d: `Réglages propres au ${d.name} (pilote ${d.version}).` };
  p.about = about;
  return p;
}
function rowHtml(r, val) {
  const ctl = r.t === 'bool' ? `<span class="tog${val ? ' on' : ''}" data-k="${r.k}"><i></i></span>`
    : r.t === 'number' ? `<span class="num"><input data-k="${r.k}" data-num="1" value="${String(val ?? '').replace('.', ',')}"><span style="color:var(--muted)">${esc(r.u || '')}</span></span>`
    : r.t === 'choice' ? `<select data-k="${r.k}">${r.choices.map(x => `<option${x === val ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`
    : r.t === 'sel' ? `<select data-k="${r.k}"${r.int ? ' data-int="1"' : ''}>${r.choices.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`
    : `<input type="text" data-k="${r.k}" value="${esc(val ?? '')}">`;
  return `<div class="orow"><div class="l"><b>${esc(r.l)}</b>${r.d ? `<small>${esc(r.d)}</small>` : ''}</div>${ctl}</div>`;
}
async function renderOpt() {
  const P = optPages(); let h = '', g = '';
  for (const [k, o] of Object.entries(P)) {
    if (o.g !== g) { g = o.g; h += `<div class="grp">${g}</div>`; }
    h += `<button data-o="${k}" class="${k === oCur ? 'on' : ''}"><svg class="ico"><use href="#${o.i}"/></svg>${esc(o.n)}${o.dll ? '<span class="dll">DLL</span>' : ''}</button>`;
  }
  $('onav').innerHTML = h;
  const o = P[oCur] || P.general;
  $('oTitle').textContent = o.n; $('oDesc').textContent = o.d; $('oDesc').style.display = o.d ? '' : 'none';
  $('oBanner').innerHTML = o.dll ? `<div class="banner"><svg class="ico" style="color:var(--acc)"><use href="#i-usb"/></svg>Page fournie par <b class="mono">${esc(o.dll)}</b> : le pilote décrit ses réglages, GravéoCraft les affiche.</div>` : '';
  let tabsDef;
  if (o.drv) {
    const sh = o.drv === S.drv?.id ? S.sheet : await invoke('driver_sheet', { driverId: o.drv });
    const vals = (S.settings.drivers[o.drv] ??= structuredClone(sh.defaults || {}));
    tabsDef = Object.fromEntries((sh.settings.tabs || []).map(t => [t.title, t.fields.map(f => ({ t: f.kind, k: f.key, l: f.label, d: f.help, u: f.unit, choices: f.choices, drv: o.drv, val: vals[f.key] ?? f.default }))]));
    if (!Object.keys(tabsDef).length) tabsDef = { 'Réglages': [] };
  } else tabsDef = o.tabs;
  const tabs = Object.keys(tabsDef); if (!tabs.includes(oTab)) oTab = tabs[0];
  $('otabs').innerHTML = tabs.length > 1 ? tabs.map(t => `<button data-t="${esc(t)}" class="${t === oTab ? 'on' : ''}">${esc(t)}</button>`).join('') : '';
  $('otabs').style.display = tabs.length > 1 ? '' : 'none';
  const P2 = S.boot.paths;
  $('obody').innerHTML = tabsDef[oTab].map(r => {
    if (r.t === 'theme') return `<div class="orow"><div class="l"><b>Thème</b><small>${esc(r.d)}</small></div><select data-theme="1"><option value="dark"${S.settings.theme === 'dark' ? ' selected' : ''}>Sombre</option><option value="light"${S.settings.theme === 'light' ? ' selected' : ''}>Clair</option></select></div>`;
    if (r.t === 'paths') return [['Pilotes de programmateurs', 'Un sous-dossier par programmateur.', P2.drivers[0]], ['Bibliothèque commune', 'Brochages, fiches, boîtiers, datasheets.', P2.library || '(introuvable)'], ['Bibliothèque personnelle', 'Prioritaire sur la commune.', P2.user_library], ['Réglages et favoris', 'settings.json', P2.user], ['Journaux enregistrés', '', P2.logs], ['Lectures (.bin / .hex)', 'Dossier proposé à l\'enregistrement.', P2.documents]]
      .map(([l, d, p]) => `<div class="orow"><div class="l"><b>${esc(l)}</b><small>${esc(d)}</small><small class="mono" style="display:block;color:var(--ink2)">${esc(p)}</small></div><button class="ghost" data-path="${esc(p)}">Ouvrir le dossier</button></div>`).join('');
    if (r.t === 'keys') return `<div class="keys3">${KEYS.map(([k, l]) => `<div class="orow"><div class="l"><b>${l}</b></div>${kb(k)}</div>`).join('')}</div>`;
    if (r.t === 'cfg') return cfgHtml();
    if (r.t === 'repIgn') return `<div class="orow"><div class="l"><b>Rapports envoyés et puces ignorées</b><small>Le rapport n'est plus proposé pour ces puces. Remettre à zéro le propose de nouveau pour toutes.</small></div><button class="ghost" id="repReset"${repMemoire() ? '' : ' disabled'}>Remettre à zéro</button></div>`;
    if (r.t.startsWith('ab-')) return aboutPart(r.t.slice(3));
    return rowHtml(r, r.drv ? r.val : A()[r.k]);
  }).join('') || '<div style="padding:16px 0;color:var(--muted)">Ce programmateur n\'a pas de réglages.</div>';
  $('obody').dataset.drv = o.drv || '';
  // « À propos » n'a rien à régler : un seul bouton « Fermer », sauf si des réglages attendent d'être appliqués
  const about = o === OPT.about, pending = oDirty;
  $('obody').classList.toggle('ab', about); if (about) $('obody').scrollTop = 0;
  $('oReset').style.display = about ? 'none' : ''; $('oApply').style.display = about && !pending ? 'none' : '';
  $('oCancel').textContent = about && !pending ? 'Fermer' : 'Annuler';
}
const AB = window.GC_ABOUT || {}, COM = window.GC_COMMUN || {};
const KEYS = [['F1', 'Aide'], ['F2', 'Identifier'], ['F5', 'Lire'], ['F6', 'Vierge ?'], ['F7', 'Effacer'], ['F8', 'Programmer'], ['F9', 'Vérifier'], ['F10', 'Pas à pas'], ['Ctrl O', 'Ouvrir'],
  ['Ctrl S', 'Enregistrer'], ['Ctrl Maj S', 'Enregistrer sous'], ['Ctrl Z', 'Annuler la dernière modification'], ['Ctrl Y', 'Rétablir'], ['Ctrl C', 'Copier la sélection'], ['Ctrl V', 'Coller'], ['Ctrl A', 'Tout sélectionner'],
  ['Maj ←→↑↓', 'Étendre la sélection'], ['Ctrl B', 'Ajouter un signet'], ['Ctrl I', 'Inspecteur'], ['Ctrl G', 'Aller à'], ['Ctrl F', 'Chercher'], ['F3', 'Occurrence suivante'], ['Maj F3', 'Occurrence précédente'], ['Ctrl K', 'Rechercher une puce'],
  ['Pg↑', 'Page précédente'], ['Pg↓', 'Page suivante'], ['Début', 'Première page'], ['Fin', 'Dernière page'], ['Échap', 'Fermer, désélectionner']];
function aboutText() {
  return [`GravéoCraft ${appVer()}`, `Pilotes : ${S.boot.drivers.map(d => `${d.name} ${V(d.version)} (${d.path})`).join(', ') || 'aucun'}`,
    `Bibliothèque : ${S.boot.paths.library || 'introuvable'} (${S.boot.library.pinouts.length} brochages, ${S.boot.library.chips.length} fiches)`, `Réglages : ${S.boot.paths.user}`,
    S.conn ? `Programmateur : ${S.conn.name} sur ${S.conn.port}, firmware ${S.ident?.version || '?'}` : 'Programmateur : non connecté', `Windows : ${navigator.userAgent.match(/Windows NT [\d.]+/)?.[0] || navigator.platform}`].join('\r\n');
}
/** Texte avec liens [libellé](adresse), l'adresse étant dans l'infobulle. */
const richText = s => esc(s).replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, l, u) => `<span class="lnk" data-url="${u}" title="${u}">${l}</span>`);
const crateVer = n => (COM.versions || []).find(v => v[0] === n)?.[1] || '';
const copyBtn = () => '<button class="ghost" id="copyAbout"><svg class="ico" style="width:13px"><use href="#i-copy"/></svg>Copier les informations de version</button>';
function aboutPart(part) {
  const b = S.boot, name = esc(AB.nom), link = (label, i, url, tip) => `<button class="ablink" data-url="${esc(url)}" title="${esc(label)} : ${esc(tip || url.replace(/^https?:\/\/(www\.)?|\/$/g, ''))}" aria-label="${esc(label)}"><svg class="ico"><use href="#${i}"/></svg></button>`, mail = 'mailto:' + AB.contact + '?subject=' + encodeURIComponent(AB.nom);
  if (part === 'soft') {
    const com = Object.fromEntries(COM.liens || []), able = S.devices.filter(d => d.ops?.length).length;
    return `<div class="absoft"><img src="img/icon-192.png" alt="">
      <div><div class="abhead"><h2>${name}</h2><span class="abpill">${appVer()}</span><span class="grow"></span>
        <span class="ablinks">${link('Contact', 'i-mail', mail, AB.contact)}${link('Site', 'i-web', AB.site)}${com.Facebook ? link('Facebook', 'i-people', com.Facebook) : ''}${com.Patreon ? link('Patreon', 'i-heart', com.Patreon) : ''}${link('GitHub', 'i-code', AB.github)}</span></div>
      <dl class="kv"><dt>Auteur</dt><dd>${esc(AB.author)}</dd><dt>Droits</dt><dd>${esc(AB.copyright)}</dd><dt>Licence</dt><dd>${esc(AB.license)}</dd>
        <dt>RGPD</dt><dd title="Déclaration RGPD FeBe : version ${esc(COM.rgpdVersion)}">${esc(COM.rgpdReference)}</dd><dt>Bibliothèque</dt><dd>Tauri ${esc(crateVer('tauri'))}</dd></dl></div></div>
    <b class="abacc">${esc(AB.accroche)}</b>
    <div class="txtbox abfill">${esc(AB.presentation)}</div>
    <div class="abfoot"><span>${b.drivers.map(d => `<span>${esc(d.name)} ${V(d.version)}</span>${d.id === S.drv?.id ? `<span> · ${able} / ${S.devices.length}</span> <span>puces prises en charge</span>` : ''}`).join(', ') || 'aucun pilote chargé'}</span><span class="grow"></span>${copyBtn()}</div>`;
  }
  if (part === 'author') return `<div class="abauthor"><img src="img/auteur.jpg" alt="${esc(AB.author)}"><div><h2>${esc(AB.author)}</h2><div class="txtbox abfill">${richText(AB.bio || COM.bio || '')}\n\n${esc(AB.origine)}</div></div></div>`;
  if (part === 'rights') return `<div class="abfix"><b>${name}</b><span>${esc(AB.copyright)}</span><span class="grow"></span><span><span>Texte intégral : fichier LICENSE</span> · <span class="lnk" data-url="https://www.gnu.org/licenses/gpl-3.0.html" title="https://www.gnu.org/licenses/gpl-3.0.html">gnu.org/licenses/gpl-3.0</span></span></div><div class="txtbox abfill">${esc(AB.rights)}</div>`;
  if (part === 'rgpd') return `<div class="abfix"><span><span>Règlement</span> <b>${esc(COM.rgpdReference)}</b></span><span class="grow"></span><span><span>Déclaration FeBe, version</span> <b>${esc(COM.rgpdVersion)}</b></span></div><div class="txtbox abfill">${esc((AB.rgpdCommun || COM.rgpd || '').replace(...AB.rgpdSauf))}\n\n${esc(AB.rgpd)}</div>`;
  if (part === 'sources') return `<div class="abscroll"><div class="srcs">${(AB.sources || []).map(([t, crate, d, u]) => `<div class="src"><b>${esc(t)}${crateVer(crate) ? ` <small>${esc(crateVer(crate))}</small>` : ''}</b><span>${esc(d)}</span><span class="lnk" data-url="${esc(u)}" title="${esc(u)}">${esc(u.replace(/^https?:\/\/(www\.)?/, '').split('/')[0])}</span></div>`).join('')}</div><h3>Remerciements</h3><div class="txtbox" style="max-height:none">${esc(AB.thanks)}</div></div>`;
  if (part === 'update') {
    const badge = (n, v) => `<span class="abbadge"><span>${esc(n)}</span><b>${esc(v)}</b></span>`;
    return `<div class="abscroll"><div class="abhead"><h2>${name}</h2><span class="abpill">${appVer()}</span></div>
      ${updSrc() ? `<div class="upd" id="updBox">${updateHtml(S.update)}</div><div style="margin-top:10px"><button class="prim" id="updCheck"><svg class="ico" style="width:14px"><use href="#i-web"/></svg>Vérifier maintenant</button></div>` : `<div class="upd">${esc(AB.maj)}</div>`}
      <h3>Pilotes de programmateurs</h3><div class="abbadges">${b.drivers.map(d => badge(d.name, V(d.version))).join('') || 'aucun'}</div>
      <h3>Versions des sources utilisées</h3><div class="abbadges">${(COM.versions || []).map(([n, v]) => badge(n, v)).join('')}</div><p style="color:var(--muted)">Lues dans Cargo.lock à la compilation.</p></div>`;
  }
  if (part === 'contact') return `<div class="abscroll"><div class="upd">${esc(AB.texteContact)}</div><div class="abbtns"><button class="prim" data-url="${mail}"><svg class="ico" style="width:14px"><use href="#i-mail"/></svg>${AB.contact}</button><button class="ghost" data-url="mailto:${AB.contactFebe}"><svg class="ico" style="width:13px"><use href="#i-mail"/></svg>${AB.contactFebe}</button></div>
    <div class="abbtns">${copyBtn()}<button class="ghost" id="copyLog50"><svg class="ico" style="width:13px"><use href="#i-copy"/></svg>Copier les 50 dernières lignes du journal</button></div></div>`;
  return '';
}
function updateHtml(u) {
  if (!u) return '<span style="color:var(--muted)">Pas encore vérifié.</span>';
  if (u.error) return `<span style="color:var(--err)">Impossible de joindre le site : ${esc(u.error)}</span>`;
  const lines = [];
  const app = u.data?.app;
  lines.push(app && newer(app.version, S.boot.version) ? `<b style="color:var(--acc)">GravéoCraft ${V(app.version)} disponible</b>${app.date ? ' (' + esc(app.date) + ')' : ''} - ${esc(app.notes || '')} ${app.url ? `<span class="lnk" data-url="${esc(app.url)}">télécharger</span>` : ''}` : `<span style="color:var(--ok)">GravéoCraft est à jour</span>`);
  for (const d of S.boot.drivers) { const r = u.data?.drivers?.[d.id]; if (r && newer(r.version, d.version)) lines.push(`<b style="color:var(--acc)">Pilote ${esc(d.name)} ${V(r.version)} disponible</b> - ${esc(r.notes || '')} ${r.url ? `<span class="lnk" data-url="${esc(r.url)}">télécharger</span>` : ''}`); }
  return lines.join('<br>') + `<div style="color:var(--dim);font-size:11.5px;margin-top:4px">vérifié à ${u.at}</div>`;
}
const updSrc = () => AB.updateUrl;
async function checkUpdate(manual) {
  if (!updSrc()) { if (manual) log('info', AB.maj); return; }
  try { S.update = { data: await invoke('check_update', { url: updSrc() }), at: new Date().toLocaleTimeString('fr-FR') }; }
  catch (e) { S.update = { error: String(e), at: new Date().toLocaleTimeString('fr-FR') }; if (manual) log('warn', 'Mises à jour : ' + e); return; }
  const app = S.update.data?.app;
  if (app && newer(app.version, S.boot.version)) log('warn', `Nouvelle version de GravéoCraft disponible : ${V(app.version)} (options › À propos › Mises à jour)`);
  else if (manual) log('ok', 'GravéoCraft est à jour');
  for (const d of S.boot.drivers) { const r = S.update.data?.drivers?.[d.id]; if (r && newer(r.version, d.version)) log('warn', `Nouveau pilote ${d.name} disponible : ${V(r.version)}`); }
}
function cfgHtml() {
  const P2 = S.boot.paths;
  return `<div class="orow"><div class="l"><b>Réglages de l'application</b><small>Thème, options, favoris, récents.</small><small class="mono" style="display:block;color:var(--ink2)">${esc(P2.user)}\\settings.json</small></div><button class="ghost" data-path="${esc(P2.user)}">Ouvrir le dossier</button></div>
    <div class="orow"><div class="l"><b>Configuration des programmateurs</b><small>Un fichier par programmateur.</small><small class="mono" style="display:block;color:var(--ink2)">${S.boot.drivers.map(d => esc(P2.user + '\\drivers\\' + d.id + '.json')).join('<br>')}</small></div><button class="ghost" data-path="${esc(P2.user + '\\drivers')}">Ouvrir le dossier</button></div>
    <div class="orow"><div class="l"><b>Exporter la configuration</b><small>Tout dans un seul fichier .json (sauvegarde, autre PC).</small></div><button class="ghost" id="cfgExport">Exporter…</button></div>
    <div class="orow"><div class="l"><b>Importer une configuration</b><small>Remplace les réglages actuels puis redémarre l'interface.</small></div><button class="ghost" id="cfgImport">Importer…</button></div>`;
}
function openOpt(k) { oSnap = structuredClone(S.settings); oDirty = false; if (k) oCur = k; renderOpt(); openWnd('wOpt'); }
$('onav').onclick = e => { const b = e.target.closest('[data-o]'); if (b) { oCur = b.dataset.o; oTab = null; renderOpt(); } };
$('otabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { oTab = b.dataset.t; renderOpt(); } };
const optTarget = () => { const d = $('obody').dataset.drv; return d ? (S.settings.drivers[d] ??= {}) : A(); };
$('obody').onclick = async e => {
  if (e.target.closest('#copyAbout')) { navigator.clipboard.writeText(aboutText()).catch(() => {}); log('info', 'Informations de version copiées'); return; }
  if (e.target.closest('#updCheck')) { $('updBox').innerHTML = 'Vérification…'; await checkUpdate(true); $('updBox').innerHTML = updateHtml(S.update); return; }
  if (e.target.closest('#copyLog50')) { navigator.clipboard.writeText(S.log.slice(-50).map(([t, k, m]) => `${t} ${k.toUpperCase()} ${tr(m)}`).join('\r\n')).catch(() => {}); log('info', 'Journal copié'); return; }
  if (e.target.closest('#repReset')) { S.settings.rapports = {}; rep.vus.clear(); oDirty = true; return renderOpt(); }
  if (e.target.closest('#cfgExport')) { const p = await saveOut('save_file', { name: 'graveocraft-configuration.json', bytes: Array.from(new TextEncoder().encode(JSON.stringify(S.settings, null, 2))), kind: 'json' }).catch(er => log('err', er)); if (p) log('ok', 'Configuration exportée : ' + p); return; }
  if (e.target.closest('#cfgImport')) {
    await openWith('Importer une configuration GravéoCraft', async (f, bytes) => {
      try { const cfg = JSON.parse(new TextDecoder().decode(bytes)); S.settings = merge(structuredClone(DEFAULTS), cfg); await invoke('save_settings', { settings: S.settings }); location.reload(); }
      catch (er) { return refuse('err', 'Configuration illisible : ' + er); }
    }); return;
  }
  const t = e.target.closest('.tog'); if (t) { oDirty = true; t.classList.toggle('on'); optTarget()[t.dataset.k] = t.classList.contains('on'); } const p = e.target.closest('[data-path]'); if (p) invoke('open_path', { target: p.dataset.path }); };
$('obody').onchange = e => { const el = e.target; oDirty = true;
  if (el.dataset.theme) { setTheme(el.value); return; }
  if (!el.dataset.k) return;
  optTarget()[el.dataset.k] = el.dataset.num ? parseFloat(el.value.replace(',', '.')) : el.dataset.int ? parseInt(el.value, 10) : el.value; };
$('oApply').onclick = async () => {
  saveSettings(); closeWnd('wOpt'); applyView();
  if (syncLang()) { log('info', 'Langue changée : redémarrage de l\'interface'); setTimeout(() => location.reload(), 500); return; }
  if (S.conn && S.drv) await call({ op: 'configure', values: drvSet() }).catch(e => log('err', e));
  log('ok', 'Options enregistrées');
};
$('oCancel').onclick = () => { S.settings = oSnap; setTheme(S.settings.theme); closeWnd('wOpt'); };
$('optX').addEventListener('click', () => { if (oSnap) { S.settings = oSnap; setTheme(S.settings.theme); } });
$('oReset').onclick = () => { oDirty = true; const d = $('obody').dataset.drv; if (d) S.settings.drivers[d] = structuredClone(d === S.drv?.id ? S.sheet.defaults : {}); else S.settings.app = structuredClone(DEFAULTS.app); renderOpt(); };
$('optBtn').onclick = () => openOpt();
/** La langue est lue par i18n.js avant le démarrage : on la recopie dans le stockage du navigateur. Vrai si elle a changé. */
function syncLang() { const l = A().lang || 'fr'; let cur = 'fr'; try { cur = localStorage.getItem('gc-lang') || 'fr'; if (cur !== l) localStorage.setItem('gc-lang', l); } catch (e) { return false; } return cur !== l; }
function applyView() {
  S.view = A().ascii ? 'ascii' : 'hex'; document.querySelectorAll('#viewSeg button').forEach(x => x.classList.toggle('on', x.dataset.v === S.view));
  document.querySelectorAll('#bplSeg button').forEach(x => x.classList.toggle('on', +x.dataset.n === BPL()));
  document.querySelectorAll('#grpSeg button').forEach(x => x.classList.toggle('on', +x.dataset.n === GRP()));
  renderZif(); renderPage(); renderStats();
}
function setTheme(t) { S.settings.theme = t; document.documentElement.dataset.theme = t; renderSegs(); }
$('themeBtn').onclick = () => { setTheme(S.settings.theme === 'dark' ? 'light' : 'dark'); saveSettings(); };

/* ===================== programmateur : connexion et fiche ===================== */
function renderConn() {
  const p = $('connPill'), c = S.conn;
  p.className = 'pill' + (c ? '' : ' off');
  p.innerHTML = c ? `<span class="dot on"></span><b>${esc(c.name)}</b><span style="color:var(--muted)">${esc(c.port)}${S.ident?.version ? ' · ' + esc(S.ident.version.replace(/^\S+\s*/, '')) : ''}</span>`
    : `<span class="dot"></span><b>${esc(S.drv?.name || 'Programmateur')}</b><span class="cta">Se connecter</span>`;
  $('sbConn').innerHTML = c ? `<span class="dot on"></span><b>${esc(c.name)}</b> connecté · ${esc(c.port)}${S.ident?.version ? ' · ' + esc(S.ident.version) : ''}` : '<span class="dot"></span>non connecté';
  $('sbDriver').innerHTML = S.drv ? `Pilote <b>${esc(S.drv.name)}</b> ${V(S.drv.version)} · ${S.devices.length.toLocaleString('fr-FR')} puces` : '<span style="color:var(--err)">aucun pilote chargé</span>';
  updateButtons(); if ($('progSheet').classList.contains('open')) renderSheet();
}
async function connect() {
  if (!S.drv || S.busy) return;
  try {
    log('info', `Recherche du ${S.drv.name}…`);
    const set = drvSet();
    S.conn = await invoke('connect', { driverId: S.drv.id, port: set.port || null, settings: set });
    log('ok', `${S.conn.name} ouvert sur ${S.conn.port}`);
    const r = JSON.parse(new TextDecoder().decode(Uint8Array.from(await call({ op: 'identify' }))));
    S.ident = r; log(r.ok ? 'ok' : 'warn', r.ok ? `Identification conforme ✓ (${r.version})` : `État inattendu du programmateur (${r.version})`);
  } catch (e) { S.conn = null; log('err', 'Connexion : ' + e); }
  renderConn();
}
async function disconnect() { await invoke('disconnect').catch(() => {}); log('info', `${S.conn?.name || 'Programmateur'} fermé`); S.conn = null; S.ident = null; S.tension = null; renderConn(); }
$('connPill').onclick = () => S.conn ? openSheet() : connect();
$('shTabs').onclick = e => { const b = e.target.closest('[data-st]'); if (b) { S.shTab = b.dataset.st; renderSheet(); } };
$('shBody').onclick = async e => { if (e.target.closest('#shUpdBtn')) { $('shUpd').innerHTML = 'Vérification…'; await checkUpdate(true); $('shUpd').innerHTML = updateHtml(S.update); } };
function renderSheet() {
  const sh = S.sheet?.sheet; if (!sh) return;
  $('shPhoto').src = S.sheet.photo || 'img/icon-192.png';
  $('shModel').textContent = sh.model; $('shDesc').textContent = sh.description;
  $('shBadges').innerHTML = (S.conn ? `<span class="badge s0">● Connecté · ${esc(S.conn.port)}</span>` : '<span class="badge s2">○ Non connecté</span>') + `<span class="badge s2">Pilote ${V(S.drv.version)}</span>`;
  const nv = S.devices.filter(d => d.status === 'validee').length;
  // ces trois lignes viennent de GravéoCraft (pas de la DLL) : état réel du programmateur branché
  $('shLive').innerHTML = `<dt>Puces connues</dt><dd>${S.devices.length.toLocaleString('fr-FR')} · ${nv} validées</dd><dt>Firmware lu</dt><dd>${esc(S.ident?.version || (S.conn ? '-' : 'non connecté'))}</dd><dt>Pilote</dt><dd>${esc(S.drv.path.split(/[\\/]/).pop())} ${V(S.drv.version)}</dd>`;
  const order = ['Matériel', 'Fabricant', 'Fournisseur'];
  const groups = [...sh.groups].sort((x, y) => (order.indexOf(x.title) + 1 || 99) - (order.indexOf(y.title) + 1 || 99));
  const tabs = [...groups.map(g => g.title), 'Mises à jour'];
  if (!tabs.includes(S.shTab)) S.shTab = tabs[0];
  $('shTabs').innerHTML = tabs.map(t => `<button class="${t === S.shTab ? 'on' : ''}" data-st="${esc(t)}">${esc(t)}</button>`).join('');
  const g = groups.find(x => x.title === S.shTab);
  $('shBody').innerHTML = g ? `<dl class="kv">${g.rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${linkify(b)}</dd>`).join('')}</dl>`
    : `<dl class="kv"><dt>Pilote installé</dt><dd>${esc(S.drv.name)} ${V(S.drv.version)}</dd><dt>Fichier</dt><dd class="mono" style="font-size:11.5px">${esc(S.drv.path)}</dd>
        <dt>Firmware lu</dt><dd>${esc(S.ident?.version || (S.conn ? '-' : 'non connecté'))}</dd><dt>Configuration</dt><dd class="mono" style="font-size:11.5px">${esc(S.boot.paths.user + '\\drivers\\' + S.drv.id + '.json')}</dd></dl>
       ${updSrc() ? `<div class="upd" id="shUpd">${updateHtml(S.update)}</div><div style="margin-top:10px"><button class="ghost" id="shUpdBtn"><svg class="ico" style="width:13px"><use href="#i-web"/></svg>Vérifier les mises à jour</button></div>` : '<div class="upd">Le pilote se met à jour avec GravéoCraft. Un pilote reçu à part se copie dans le dossier drivers\\.</div>'}
       <p style="color:var(--muted);margin-top:10px">Le firmware du ${esc(sh.model)} n'est pas mis à jour par GravéoCraft : il reste celui d'origine.</p>`;
  $('shConn').textContent = S.conn ? 'Déconnecter' : 'Se connecter';
  $('cfgProgL').textContent = `Configurer le ${sh.model}…`;
}
/** Texte avec adresses web cliquables (ouvertes dans le navigateur). */
const linkify = t => esc(t).replace(/(https?:\/\/[^\s<)]+|\b[a-z0-9-]+\.(?:com|net|fr|org)\b(?:\/[^\s<)]*)?)/gi, u => `<span class="lnk" data-url="${/^http/i.test(u) ? u : 'http://' + u}" title="${u}">${u.replace(/^https?:\/\//, '').replace(/[?#].*$/, '').slice(0, 40)}${u.replace(/^https?:\/\//, '').length > 40 ? '…' : ''}</span>`);
document.addEventListener('click', e => { const l = e.target.closest('[data-url]'); if (l) invoke('open_path', { target: l.dataset.url }).catch(err => log('err', err)); });
const sheetOpen = on => { $('progSheet').classList.toggle('open', on); $('backdrop').classList.toggle('open', on); };
function openSheet() { renderSheet(); sheetOpen(true); }
$('progSwitch').onclick = openSheet;
$('backdrop').onclick = () => sheetOpen(false); $('closeSheet').onclick = () => sheetOpen(false);
$('shConn').onclick = async () => { S.conn ? await disconnect() : await connect(); renderSheet(); };
$('cfgProg').onclick = () => { sheetOpen(false); openOpt('drv:' + S.drv.id); };

/* ===================== aide (F1) ===================== */
const HELP = {
  demarrage: ['Premiers pas', `<p>1. Branche le programmateur : GravéoCraft s'y connecte au démarrage (pastille à droite de la barre d'icônes).<br>2. Choisis la puce dans la <b>bibliothèque</b> à gauche (ou ${kb('Ctrl K')}).<br>3. Place-la dans le <b>ZIF</b> comme indiqué à droite, encoche vers le levier, puis ferme le levier.<br>4. <b>Lire</b> copie la puce dans le tampon ; <b>Programmer</b> écrit le tampon dans la puce.</p><p>Appuie sur ${kb('F1')} au-dessus d'une zone pour avoir l'aide de cette zone.</p>`],
  barre: ['Barre d\'outils', `<table>
    <tr><td>Ouvrir ${kb('Ctrl O')}</td><td>Charge un fichier .bin, .hex (Intel) ou .jed (JEDEC, pour les GAL) dans le tampon, à la taille de la puce.</td></tr>
    <tr><td>Enregistrer ${kb('Ctrl S')}</td><td>Réécrit le fichier ouvert. La petite flèche à droite : enregistrer sous (.bin, .hex, ou .jed pour une GAL), image GravéoCraft (.gci : puce, programmateur, signets et données dans un seul fichier), projet (.gcp).</td></tr>
    <tr><td>Ouvrir ${kb('Ctrl O')}</td><td>Accepte aussi les images .gci et les projets .gcp.</td></tr>
    <tr><td>Comparer</td><td>Compare le tampon avec un fichier, dans une fenêtre.</td></tr>
    <tr><td>Identifier ${kb('F2')}</td><td>Cherche la puce présente (EEPROM I²C pour l'instant).</td></tr>
    <tr><td>Lire ${kb('F5')}</td><td>Puce → tampon, affiché en direct.</td></tr>
    <tr><td>Vierge ? ${kb('F6')}</td><td>Vérifie que la puce ne contient que des FF.</td></tr>
    <tr><td>Effacer ${kb('F7')}</td><td>Écrit FF partout (EEPROM) ; une EPROM s'efface aux UV, sauf la W27C512, effacée par le programmateur. Le tampon ne change pas.</td></tr>
    <tr><td>Programmer ${kb('F8')}</td><td>Tampon → puce, puis vérification si l'option est cochée.</td></tr>
    <tr><td>Vérifier ${kb('F9')}</td><td>Relit la puce et la compare au tampon.</td></tr>
    <tr><td>Pas à pas ${kb('F10')}</td><td>L'assistant guide l'effacement, le contrôle vierge, l'écriture et la vérification, dans l'ordre qui convient à la puce. Il n'avance que si l'étape est réussie, et garde tes données pendant l'effacement.</td></tr>
    <tr><td>Remplir, Aller à ${kb('Ctrl G')}, Chercher ${kb('Ctrl F')}</td><td>Outils du tampon. Chercher accepte des octets (DE AD) ou un texte entre guillemets.</td></tr></table>
    <p>Les boutons grisés ne sont pas disponibles : programmateur non connecté, ou opération pas encore prise en charge pour cette puce.</p>`],
  operations: ['Opération en cours', `<p>Une fenêtre s'ouvre pendant la lecture, l'écriture ou l'effacement : étapes, pourcentage, temps restant et bouton <b>Annuler</b>. Le reste de l'application continue de répondre. On peut déplacer cette fenêtre ou la masquer avec ✕, l'opération continue : un clic sur l'état affiché dans la barre du bas la rouvre.</p><p>En cas de divergence après une vérification, « Voir la comparaison » ouvre la fenêtre de comparaison.</p>`],
  bibliotheque: ['Bibliothèque de puces', `<p>Deux onglets : <b>Favoris · récents</b>, et <b>Bibliothèque</b> où l'on descend catégorie → marque → puce (flèche ‹ pour remonter).</p>
    <p>Pastille verte : validée sur le matériel · jaune : même famille qu'une validée · grise : à venir. L'étoile ajoute ou retire un favori.</p>
    <p>La recherche (${kb('Ctrl K')} ou ${kb('/')}) cherche dans toutes les puces ; ${kb('Entrée')} choisit la première.</p><p>La liste des puces est fournie par la DLL du programmateur (devices.csv).</p>`],
  zif: ['ZIF et datasheet', `<p>Le ZIF montre où placer la puce : broche 1 en face du numéro indiqué, encoche vers le levier. Survole une broche pour connaître sa fonction.</p>
    <table><tr><td style="color:#888">blanc</td><td>adresse (A0…)</td></tr><tr><td style="color:#4C9AFF">bleu</td><td>masse (GND, VSS)</td></tr><tr><td style="color:#FF5A4E">rouge</td><td>alimentation (VCC, VPP)</td></tr><tr><td style="color:#3FD58A">vert</td><td>bus et données (SDA, SCL, D0…)</td></tr><tr><td style="color:#C9A000">jaune</td><td>non connectée (NC)</td></tr><tr><td style="color:#B48CFF">violet</td><td>contrôle (/CE, /OE, WP…)</td></tr></table>
    <p><b>Datasheet ›</b> affiche la fiche de la puce et son brochage ; l'icône à côté du nom ouvre ton PDF, sinon la page du fabricant ou une recherche en ligne.</p><p><b>Ajouter ma datasheet</b> copie un PDF dans ta bibliothèque personnelle, sous le nom de la puce. Le bouton dossier ouvre cet emplacement : on peut y déposer des PDF nommés comme la puce, par exemple 24C65.pdf.</p><p>Pour ajouter un brochage, crée un fichier pinouts.json dans %APPDATA%\\GraveoCraft\\library, sur le modèle de celui de library\\, puis relance GravéoCraft.</p>`],
  tampon: ['Tampon', `<p>Le tampon a la taille de la puce choisie et s'affiche par pages de 512 octets : ${kb('«')} ${kb('‹')} liste des pages ${kb('›')} ${kb('»')}, ou ${kb('Pg↑')} ${kb('Pg↓')}. La barre verticale résume toutes les pages (rouge : divergence, gris : vierge). Pour parcourir tout le tampon avec un seul ascenseur : Options, Affichage, « Un seul ascenseur ».</p>
    <p>Il est en <b>lecture seule</b>. Le bouton <b>Édition</b> permet de cliquer un octet puis de taper sa valeur en hexadécimal (flèches pour se déplacer). En sortant de l'édition, GravéoCraft demande de valider ou d'annuler les modifications.</p>
    <p><b>Sélection</b> : glisser à la souris, ${kb('Maj')} + clic ou ${kb('Maj')} + flèches, ${kb('Ctrl A')} pour tout. Le clic droit copie (hexadécimal, tableau C, Base64, texte), exporte, colle, remplit ou pose un signet. ${kb('Ctrl Z')} / ${kb('Ctrl Y')} annulent et rétablissent toute modification du tampon (saisie, collage, remplissage, ouverture, lecture).</p>
    <p><b>Chercher</b> ${kb('Ctrl F')} surligne toutes les occurrences ; ${kb('F3')} et ${kb('Maj F3')} les parcourent. <b>16 / 32</b> octets par ligne et le <b>regroupement</b> par 2 ou 4 se règlent dans la barre du tampon.</p>
    <p>La <b>carte de chaleur</b> (bande fine à gauche des pages) résume le contenu : gris vide, violet zéros, du bleu (régulier : texte, tables) au rouge (aléatoire ou compressé). Survol : détails ; clic : y aller.</p>
    <p>Le bandeau du haut donne la somme choisie dans les options (somme 16 bits comme TopWin6, CRC-16, CRC-32 ou MD5) ; un clic la copie.</p>`],
  signets: ['Signets, recherche, structure', `<p>Bouton <b>Signets</b> de la barre du tampon. Trois onglets :</p><p><b>Signets</b> : des repères nommés sur une adresse ou une plage (${kb('Ctrl B')}), soulignés en couleur dans le tampon. Ils sont gardés dans les projets et les images .gci.</p><p><b>Recherche</b> : la liste des occurrences, avec les octets autour.</p><p><b>Structure</b> : un modèle décode les zones connues d'une ROM (vecteurs Z80, 8051, 6502, 68000, en-tête MSX, ROM d'extension PC…) et vérifie les valeurs attendues. Les modèles sont dans library\\templates.json : on peut en ajouter.</p>`],
  inspecteur: ['Inspecteur', `<p>Bouton à droite des flèches annuler / rétablir, ou ${kb('Ctrl I')}. La fenêtre montre les octets à partir du curseur lus de plusieurs façons : sur 8 bits (non signé, signé, binaire, caractère), puis sur 16 et 32 bits, octet faible d'abord (Z80, 8051, x86, AVR) ou octet fort d'abord (68000), en entier ou en flottant.</p><p>Exemple : <span class="mono">00 C0</span> se lit <span class="mono">C000</span> octet faible d'abord, une adresse de saut Z80.</p><p>Taper une valeur puis ${kb('Entrée')} écrit les octets correspondants ; ${kb('Ctrl Z')} annule.</p>`],
  serie: ['Programmation en série', `<p>Bouton <b>Série</b> de la barre d'outils. Pour programmer plusieurs puces identiques, chacune avec son numéro de série : adresse dans le tampon, format (binaire octet faible ou fort d'abord, BCD, texte décimal ou hexadécimal), taille, premier numéro et pas.</p><p>Pour chaque puce : GravéoCraft place le numéro dans le tampon, écrit toute la puce, vérifie, puis passe au numéro suivant et attend la puce suivante (${kb('Entrée')}). Pour les EEPROM I²C, il peut détecter tout seul qu'une puce a été retirée puis remise.</p><p>En cas d'échec : refaire le même numéro, le passer, ou arrêter. Le prochain numéro est gardé dans les réglages et dans le projet, pour reprendre plus tard. La zone du numéro reprend son contenu d'origine à la fin.</p>`],
  ateliers: ['Les ateliers', `<p>Le gros bouton en haut à gauche dit dans quel atelier tu travailles. Un clic dessus montre les autres. Chacun a son ruban et son écran, et retrouve son travail quand tu y reviens.</p><table>
    <tr><td>Programmation</td><td>L'écran de départ : choisir une puce, la lire, l'effacer, la programmer, la vérifier.</td></tr>
    <tr><td>Mémoire</td><td>Travailler sur les lectures, sans programmateur branché.</td></tr>
    <tr><td>GAL ${kb('Ctrl E')}</td><td>Écrire des équations en LogiGAL et fabriquer le .jed.</td></tr></table>`],
  memoire: ['Atelier Mémoire', `<p>Ici, chaque fichier garde sa vraie taille, quelle que soit la puce choisie dans Programmation. Chaque emplacement est un menu : clique dessus pour prendre une lecture ou ouvrir un fichier. On peut aussi y déposer un fichier.</p><table>
    <tr><td>Comparer</td><td>Les octets différents sont en couleur, à gauche ceux de A, à droite ceux de B. ${kb('Alt ↑')} et ${kb('Alt ↓')} passent d'une zone à l'autre. Les pistes données à droite sont des indices, à vérifier sur la puce.</td></tr>
    <tr><td>Pair / impair</td><td>Sépare un fichier 16 ou 32 bits en deux ou quatre puces de 8 bits, ou les recombine. Le texte s'affiche dans les deux ordres : garde celui qui se lit.</td></tr>
    <tr><td>Grosse puce</td><td>Met plusieurs ROM dans une seule puce et donne les niveaux à câbler sur les adresses hautes pour choisir celle qui démarre.</td></tr>
    <tr><td>Mes lectures</td><td>Les images .gci du dossier Documents\\GraveoCraft, avec leur fiche : machine, repère, puce, date, notes. La fiche s'enregistre toute seule.</td></tr>
    <tr><td>Enregistrer ${kb('Ctrl S')}</td><td>Écrit un .bin dans ce même dossier, sans jamais remplacer un autre fichier. La flèche permet de choisir le nom, l'endroit et le format.</td></tr>
    <tr><td>Ranger</td><td>Garde la lecture et sa fiche en .gci. Le même bouton existe dans Programmation, pour le tampon.</td></tr></table>`],
  equations: ['Équations GAL', `<p>Atelier <b>GAL</b>, ou ${kb('Ctrl E')}. Cet écran remplace la programmation : on y écrit les équations d'une GAL en langage LogiGAL, on les essaie à l'écran, puis on en tire le fichier .jed.</p><p>La liste de gauche dit ce que GravéoCraft sait faire de chaque puce : vert, il la programme ; orange, le TOP853 le peut mais le pilote n'est pas encore écrit ; rouge, le TOP853 ne la connaît pas. Le .jed des 16V8, 20V8, 22V10 et 20RA10 se crée quelle que soit la couleur, pour servir avec un autre programmateur.</p><p><b>Vers puce</b> place le .jed dans le tampon et revient à la programmation. Rien n'est écrit dans la puce tant que tu ne cliques pas sur <b>Programmer</b>.</p><p><b>Relire .jed</b> fait le chemin inverse : à partir d'un fichier .jed, ou d'une GAL lue dans le tampon, il réécrit les équations. Les noms des signaux et les remarques ne sont pas dans la puce, les signaux prennent donc le nom de leur broche : E2 pour une entrée, S19 pour une sortie, Q19 pour une mémoire. Une GAL protégée contre la lecture ne donne rien.</p><p><b>Analyser</b> s'en passe : GravéoCraft fait travailler l'ATF16V8B sous 5 V, essaie toutes les combinaisons de ses entrées et retrouve les équations d'après ses sorties. Son contenu n'est ni lu ni modifié. Les GAL à mémoires (compteurs, registres) sont refusées pour l'instant. Contrôle toujours le résultat avant de le mettre dans une autre puce.</p><p><b>Rapport</b> enregistre un PDF avec le brochage, la table de vérité et les équations. Après une analyse, il en donne aussi les conditions et dit si les équations ont changé depuis.</p><p>Pour renommer un signal partout, double-clique sur son nom dans le code, ou place le curseur dessus et appuie sur ${kb('F2')}. L'onglet <b>Variables</b> montre tous les noms dans un tableau, où ils se changent aussi. Les remarques ne sont pas modifiées, et ${kb('Ctrl Z')} revient en arrière.</p><p>Une <b>machine à états</b> décrit un montage qui avance par étapes, comme un feu tricolore : chaque état a un nom, et on écrit sous chacun où aller et à quelle condition. L'état en cours s'affiche sous le brochage. L'exemple « Feu tricolore » montre tout.</p><p>Le langage est résumé dans l'onglet <b>LogiGAL</b> de la fenêtre (${kb('F1')}), et ${kb('Ctrl Espace')} propose la suite pendant que tu écris. Les équations s'enregistrent dans un fichier .lgl.</p>`],
  rapport: ['Rapport de programmation', `<p>Après la programmation d'une puce marquée « Même famille », GravéoCraft propose un rapport : puce, résultat, versions et dernières lignes du journal. Tu peux y ajouter le marquage lu sur la puce et une remarque. Si tu veux être cité dans les remerciements, ajoute ton nom ou un pseudo : c'est facultatif.</p><p>Il ne contient ni les données de la puce, ni tes dossiers. <b>Envoyer</b> le transmet à FeBe par le site graveocraft.fe-be.fr. Sans connexion, <b>Préparer l'e-mail</b> enregistre le fichier puis ouvre ta messagerie : joins le fichier et envoie-le. Rien ne part tout seul.</p><p>Un rapport déjà envoyé n'est plus proposé pour la même puce, sauf une réussite après un échec. Coche <b>Ignorer cette puce</b> pour ne plus en avoir pour ce modèle, ou décoche l'option dans Options › Opérations › Rapport.</p>`],
  projets: ['Projets', `<p>Un projet (.gcp) garde ensemble la puce, le fichier source (son chemin, pas une copie), les options du tampon et des opérations, les réglages du programmateur, les signets et le modèle de structure.</p><p>À l'ouverture, GravéoCraft choisit la puce, recharge le fichier (même s'il a été recompilé entre-temps) et remet les options. Si le tampon n'a pas de fichier (lecture d'une puce), ses données sont gardées dans le projet.</p><p>Menu de la flèche à droite d'Enregistrer : Enregistrer le projet, Enregistrer le projet sous, Fermer le projet.</p>`],
  comparaison: ['Comparaison', `<p>Source à gauche, puce (ou fichier) à droite, différences en rouge, liste des adresses à droite. Précédente / Suivante parcourent les divergences.</p><p>« Reprogrammer les octets différents » réécrit seulement ces octets puis vérifie.</p>`],
  journal: ['Journal', `<p>Les dernières lignes sont en bas de l'écran ; un clic ouvre le journal complet : recherche, filtres par type (trames USB comprises), copier, enregistrer, effacer.</p>`],
  programmateur: ['Programmateur', `<p>Un clic sur le nom du programmateur (à gauche ou en haut) ouvre sa fiche : connexion, firmware, fabricant, fournisseur. « Configurer » ouvre ses réglages, décrits par sa DLL.</p><p>Chaque programmateur est une DLL dans drivers\\&lt;modèle&gt;\\ : en ajouter un ne demande pas de modifier GravéoCraft.</p>`],
  options: ['Options', `<p>Catégories à gauche, onglets en haut quand une catégorie a plusieurs pages. « Appliquer » enregistre dans %APPDATA%\\GraveoCraft\\settings.json.</p>`],
  raccourcis: ['Raccourcis clavier', `<div class="keys3">${KEYS.map(([k, l]) => `<div class="orow"><div class="l"><b>${l}</b></div>${kb(k)}</div>`).join('')}</div>`],
};
let helpCur = 'demarrage', mouseX = 0, mouseY = 0;
/** Dans l'aide traduite, [[F1]] devient une touche et [[keys]] le tableau des raccourcis. */
const id2help = h => h.replace(/\[\[keys\]\]/g, HELP.raccourcis[1]).replace(/\[\[([^\]]+)\]\]/g, (_, k) => kb(k));
addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY; }, { passive: true });
function openHelp(k) {
  helpCur = HELP[k] ? k : 'demarrage';
  const HX = window.GC_I18N?.help || {}, hp = id => HX[id] || HELP[id];   // aide traduite si le fichier de langue la donne
  $('helpNav').innerHTML = Object.keys(HELP).map(id => `<button data-h="${id}" class="${id === helpCur ? 'on' : ''}">${hp(id)[0]}</button>`).join('');
  $('helpBody').innerHTML = `<h2>${hp(helpCur)[0]}</h2>${id2help(hp(helpCur)[1])}`;
  if (!$('wHelp').classList.contains('open')) openWnd('wHelp');
}
$('helpNav').onclick = e => { const b = e.target.closest('[data-h]'); if (b) openHelp(b.dataset.h); };
$('helpBtn').onclick = () => { const a = window.GC_ATELIERS.actuel(); if (a === 'gal') window.GC_LOGIGAL.aide(); else openHelp(a === 'memoire' ? 'memoire' : 'demarrage'); };
function contextHelp() {
  const el = document.elementFromPoint(mouseX, mouseY);
  const w = el?.closest('.wnd'); if (w) return { wCmp: 'comparaison', wLog: 'journal', wOpt: 'options', wHelp: helpCur, wMarks: 'signets', wInsp: 'inspecteur', wSerial: 'serie' }[w.id];
  if (el?.closest('#progSheet,.prog-switch,#connPill')) return 'programmateur';
  return el?.closest('[data-help]')?.dataset.help || 'demarrage';
}

/* ===================== clavier ===================== */
addEventListener('keydown', e => {
  if ($('dlg').classList.contains('open')) return;
  if (window.GC_PASAPAS?.actif && window.GC_PASAPAS.touche(e)) return;
  if (window.GC_LOGIGAL?.actif) return window.GC_LOGIGAL.touche(e);
  if (window.GC_MEMOIRE?.actif && window.GC_MEMOIRE.touche(e)) return;
  if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e') { e.preventDefault(); CMDS.equations(); return; }
  if (e.key === 'F1') { e.preventDefault(); openHelp(contextHelp()); return; }
  const inField = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
  const fk = { F2: 'identify', F5: 'read', F6: 'blank', F7: 'erase', F8: 'program', F9: 'verify', F10: 'pasapas' }[e.key];
  if (fk) { e.preventDefault(); const b = document.querySelector(`[data-cmd="${fk}"]`); if (b && !b.disabled) CMDS[fk](); return; }
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); CMDS.saveAs(); return; }
  if (e.key === 'F3') { e.preventDefault(); findNext(e.shiftKey ? -1 : 1); return; }
  if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'b') { e.preventDefault(); addMark(); return; }
  if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'i') { e.preventDefault(); $('inspBtn').click(); return; }
  if (e.ctrlKey && !inField && /^[zy]$/i.test(e.key)) { e.preventDefault(); (e.key.toLowerCase() === 'y' || e.shiftKey ? redo : undo)(); return; }
  if (e.ctrlKey && !e.shiftKey) {
    const k = { o: 'open', s: 'save', g: 'goto', f: 'find' }[e.key.toLowerCase()];
    if (k) { e.preventDefault(); CMDS[k](); return; }
    if (e.key.toLowerCase() === 'k') { e.preventDefault(); focusSearch(); return; }
  }
  if (e.key === 'Escape') { sheetOpen(false); const w = [...document.querySelectorAll('.wnd.open')].filter(x => x.id !== 'wJob' || !S.busy).sort((a, b) => b.style.zIndex - a.style.zIndex)[0]; if (w) closeWnd(w.id); return; }
  if (inField) return;
  if (e.key === '/') { e.preventDefault(); focusSearch(); }
  if (e.key === 'PageDown') { e.preventDefault(); S.page++; renderPage(); }
  if (e.key === 'PageUp') { e.preventDefault(); S.page--; renderPage(); }
  if (e.key === 'Home' && document.activeElement !== $('hex')) { e.preventDefault(); S.page = 0; renderPage(); }
  if (e.key === 'End' && document.activeElement !== $('hex')) { e.preventDefault(); S.page = pages() - 1; renderPage(); }
});

/* ===================== ce que les autres ateliers utilisent (logigal.js, memoire.js, ateliers.js) ===================== */
window.GC_APP = {
  invoke, listen, esc, tr, log, dialog, openHelp, saveOut, openWith, pickChip, loadIntoBuffer, saveSettings,
  reglages: A, puces: () => S.devices, occupe: () => S.busy,
  version: () => S.boot.version, puce: () => S.chip, puceCle: k => S.byKey.get(k),
  /** La fiche du fichier ouvert dans le tampon a changé : le prochain enregistrement garde la nouvelle. */
  ficheChangee: (path, fiche, notes) => { if (S.bufPath === path) S.fiche = { de: S.bufName, fiche, notes }; },
  /** GAL présente dans le tampon, sous forme de .jed, sinon null. */
  jedTampon: () => S.chip && GCFile.jedecSize(S.size) ? { nom: S.chip.name, jed: GCFile.toJed(S.buf, S.chip.name), fichier: S.bufName, lue: !S.bufName && !!S.lastRead?.length && S.lastRead.every((v, i) => v === S.buf[i]) } : null,
  /** Le tampon va être remplacé : on prévient s'il contient des changements. */
  quitteTampon: async () => await leaveEdit() && (!S.modified || confirmOp('Tampon modifié', 'Les changements du tampon ne sont pas enregistrés. Le remplacer ?', 'Remplacer')),
  /** Nom de l'appli et du programmateur, pour un rapport. */
  appli: appVer, programmateur: () => S.conn ? `${S.conn.name}${S.ident?.version ? ', ' + S.ident.version : ''}` : '',
  connecte: async () => { if (!S.conn) await connect(); return !!S.conn; },
  /** Relève une GAL par ses broches. `suite` reçoit la réponse du pilote ; rend vrai si tout s'est bien passé. */
  analyseGal: (c, suite) => run('Analyse', [['now', 'Mesures'], ['', 'Équations']], async () => {
    $('jobChip').textContent = c.name; jobProgress('Analyse', 0, 0.98);
    const r = JSON.parse(new TextDecoder().decode(Uint8Array.from(await call({ op: 'analyze', device: c.key }))));
    stepUpdate(0, 'done'); stepUpdate(1, 'now'); await suite(r); stepUpdate(1, 'done');
    jobSet('ok', 'Analyse terminée', `${elapsed()} · ${r.samples.toLocaleString('fr-FR')} mesures`, 1); jobAction('', '', null);
    log('ok', `Analyse de la ${c.name} : ${r.samples} mesures, sorties ${r.outputs.join(', ')}`);
  }),
  retour: () => { renderAll(); $('hex').focus({ preventScroll: true }); },
  /* --- assistant « Pas à pas » (pasapas.js) --- */
  /** Une opération sans la fenêtre de progression : `prog(part)` et `bloc(adresse, octets)` suivent le pilote. */
  operation: async ({ prog = null, bloc = null }, fn) => {
    if (S.busy) throw new Error('une opération est déjà en cours');
    S.busy = true; job.contact = ''; updateButtons(); progFn = prog; dataFn = bloc;
    try { return await fn(call); } finally { S.busy = false; progFn = null; dataFn = null; updateButtons(); }
  },
  annuler: () => invoke('cancel').catch(() => {}),
  connecte: () => !!S.conn, connecter: connect, deconnecter: disconnect, sousTension: () => !!S.tension,
  quitteSaisie: leaveEdit, ouvrir: cmdOpen, somme: sumStr,
  fermeFenetres: () => { sheetOpen(false); document.querySelectorAll('.wnd.open').forEach(w => closeWnd(w.id)); },
  /** Copie des données du tampon, et leur origine. */
  tampon: () => ({ data: GCFile.trim(S.buf.slice()), nom: S.bufName, lue: !S.bufName && !!S.lastRead?.length && S.lastRead.every((v, i) => v === S.buf[i]) }),
  /** Contenu connu de la puce, ou null quand une écriture l'a changé. */
  luSurPuce: d => { S.lastRead = d && d.slice(); S.cmp = null; },
  /** Ligne du journal à partir de laquelle `depuis` relit. */
  repere: () => S.log.at(-1), depuis: l => S.log.slice(S.log.indexOf(l) + 1),
  /** Range l'ancien contenu de la puce dans l'atelier Mémoire, sans quitter Programmation. */
  copieAncien: async data => {
    const c = S.chip, date = new Date().toLocaleDateString('sv'), nom = `${c.name} ${tr('ancien contenu')} ${date}`;
    const r = await invoke('lecture_ranger', { nom, texte: GCFile.makeImage({ ...imageMeta(''), source: null, notes: '', marks: [], fiche: { nom, puce: c.name, date, avec: S.drv?.name || '' } }, data) });
    log('ok', 'Lecture rangée : ' + r.chemin); return r;
  },
  compare: (a, b) => { S.cmp = { kind: 'chip', a, b, labelA: S.bufName || tr('tampon'), labelB: `${S.chip.name} · ${new Date().toLocaleTimeString('fr-FR')}`, diffs: diffList(a, b) }; di = 0; cPage = S.cmp.diffs.length ? Math.floor(S.cmp.diffs[0] / PAGE) : 0; openWnd('wCmp'); renderCmp(); },
  /** Propose le rapport d'une puce pas encore validée, comme après « Programmer ». */
  rapport: (cle, { ok, detail }, debut) => {
    const chip = S.byKey.get(cle), vu = chip.key + (ok ? '+' : '-');
    if (!GCRapport.proposer({ option: A().report, status: chip.status, ok, suivi: repSuivi(chip), annule: detail === 'Opération annulée' || !!job.contact, deja: rep.vus.has(vu) })) return;
    rep.vus.add(vu); openReport({ chip, op: 'Pas à pas', ok, detail, log: S.log.slice(S.log.indexOf(debut) + 1) });
  },
};

/* ===================== démarrage ===================== */
(async () => {
  try {
    S.boot = await invoke('boot');
    S.settings = merge(structuredClone(DEFAULTS), S.boot.settings || {});
    if (syncLang()) { location.reload(); return; }
    setTheme(S.settings.theme); $('sbVer').textContent = appVer(); renderTitle();
    for (const e of S.boot.errors) log('err', 'Pilote : ' + e);
    if (!S.boot.library.pinouts.length) log('warn', 'Bibliothèque commune introuvable (dossier library\\) : broches sans couleur.');
    S.drv = S.boot.drivers.find(d => d.id === S.settings.driver) || S.boot.drivers[0] || null;
    if (!S.drv) { log('err', 'Aucun pilote trouvé : place gc_driver_<modèle>.dll dans drivers\\<modèle>\\ à côté de GraveoCraft.exe.'); renderConn(); renderAll(); return; }
    S.settings.driver = S.drv.id;
    [S.devices, S.sheet] = await Promise.all([invoke('devices', { driverId: S.drv.id }), invoke('driver_sheet', { driverId: S.drv.id })]);
    S.byKey = new Map(S.devices.map(d => [d.key, d]));
    drvSet();
    $('progName').textContent = S.drv.name;
    $('libCount').textContent = `${S.devices.length.toLocaleString('fr-FR')} puces · ${S.devices.filter(d => d.status === 'validee').length} validées`;
    log('info', `Pilote ${S.drv.name} ${V(S.drv.version)} chargé : ${S.devices.length} puces (${S.devices.filter(d => d.ops.length).length} programmables)`);
    applyView();
    const last = S.byKey.get(S.settings.lastChip[S.drv.id]) || S.devices.find(d => d.status === 'validee') || S.devices[0];
    if (last) pickChip(last, true); else { renderAll(); refreshLib(); }
    renderConn(); renderLogBar();
    if (A().autoConnect) connect();
    if (A().updateAuto && updSrc()) setTimeout(() => checkUpdate(false), 2500);
  } catch (e) {
    document.body.insertAdjacentHTML('afterbegin', `<div class="lib-err" style="position:fixed;z-index:99;left:20px;right:20px;top:60px">Démarrage impossible : ${esc(e?.message || e)}</div>`);
  }
})();
})();
