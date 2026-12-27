/* GravéoCraft - les ateliers : un gros bouton à gauche du ruban déplie la liste, chaque atelier a son ruban et son centre.
   Un atelier est une <div class="app"> d'index.html et un objet { actif, ouvre(), ferme() } ; Programmation est l'écran de départ. */
(function () {
'use strict';
const G = window.GC_APP, d = i => document.getElementById(i), menu = d('atMenu');
const ico = n => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const ATELIERS = [
  { id: 'programmation', nom: 'Programmation', ic: 'write', c: 'acc', texte: 'Identifier, lire, effacer, programmer et vérifier une puce.', plus: 'Bibliothèque · Tampon · ZIF · Journal' },
  { id: 'memoire', nom: 'Mémoire', ic: 'mem', c: 'blue', texte: 'Travailler sur les lectures, sans programmateur branché.', plus: 'Comparer · Pair / impair · Grosse puce · Mes lectures', api: () => window.GC_MEMOIRE },
  { id: 'gal', nom: 'GAL', ic: 'gal', c: 'violet', texte: 'Écrire des équations en LogiGAL et fabriquer le .jed.', plus: 'Équations · Simulation · Fusibles', api: () => window.GC_LOGIGAL },
  { id: 'asm', nom: 'Assembleur', ic: 'code', c: 'dim', texte: 'Assembler et désassembler le programme d\'une puce.', bientot: true },
  { id: 'logique', nom: 'Testeur logique', ic: 'logi', c: 'dim', texte: 'Reconnaître et tester les circuits logiques 74 et 4000.', bientot: true }];
const actuel = () => ATELIERS.find(a => a.api?.()?.actif)?.id || 'programmation';

/** Passe à l'atelier `id`. */
async function va(id) {
  ferme(); const de = actuel(); if (de === id) return;
  const a = ATELIERS.find(x => x.id === id);
  ATELIERS.find(x => x.id === de).api?.().ferme();
  if (a.api) await a.api().ouvre();
  arrive();
}
/** L'aide, le thème, les options et le programmateur suivent l'atelier affiché. */
function arrive() { d(actuel()).querySelector('.toolbar').append(d('commun')); }

function ouvre(bouton) {
  const ici = actuel(), b = bouton.getBoundingClientRect();
  menu.innerHTML = '<h2>Ateliers</h2>' + ATELIERS.map(a => `<button class="at${a.id === ici ? ' on' : ''}" role="menuitem" data-at="${a.id}" style="--c:var(--${a.c})" ${a.bientot ? 'disabled' : ''}><span class="tuile">${ico(a.ic)}</span><span><b>${a.nom}</b><em>${a.id === ici ? 'actif' : a.bientot ? 'à venir' : 'disponible'}</em><span>${a.texte}</span>${a.plus ? `<i>${a.plus}</i>` : ''}</span></button>`).join('') + '<p>Les ateliers grisés arrivent dans une prochaine version.</p>';
  menu.style.top = b.bottom + 6 + 'px'; menu.hidden = false; bouton.setAttribute('aria-expanded', 'true'); menu.querySelector('.on').focus();
}
function ferme() { menu.hidden = true; document.querySelectorAll('.selat').forEach(b => b.setAttribute('aria-expanded', 'false')); }

for (const a of ATELIERS.filter(x => !x.bientot)) {
  const b = document.createElement('button'); b.className = 'selat'; b.title = 'Changer d\'atelier'; b.style.setProperty('--c', `var(--${a.c})`); b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
  b.innerHTML = `<span class="tuile">${ico(a.ic)}</span><b>${a.nom}</b><small><span>Atelier</span>${ico('down')}</small>`;
  b.onclick = () => menu.hidden ? ouvre(b) : ferme();
  d(a.id).querySelector('.toolbar').prepend(b);
}
menu.onclick = e => { const b = e.target.closest('[data-at]'); if (b) va(b.dataset.at); };
addEventListener('pointerdown', e => { if (!e.target.closest('#atMenu, .selat')) ferme(); });
/* le menu ouvert prend le clavier avant l'atelier */
addEventListener('keydown', e => {
  if (menu.hidden) return;
  if (e.key === 'Escape') { ferme(); d(actuel()).querySelector('.selat').focus(); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const l = [...menu.querySelectorAll('.at:not(:disabled)')], i = l.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1); l[(i + l.length) % l.length].focus(); }
  else return;
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
window.GC_ATELIERS = { va, actuel, arrive };
})();
