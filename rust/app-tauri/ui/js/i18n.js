/* GraveoCraft - traductions.
   Le français est la langue du code. Chaque fichier ui/lang/<code>.json associe un texte
   français à sa traduction :
     "strings"  : texte exact → traduction ;
     "patterns" : texte avec des parties variables {0}, {1}… → traduction (les {n} sont recopiés) ;
     "help"     : pages de l'aide F1 (identifiant → [titre, html]) ;
     "about"    : textes de la page À propos (bio, thanks, rights).
   Un texte absent du fichier reste en français : on peut traduire petit à petit.
   ui/lang/index.json donne la liste des langues proposées dans les options. */
(function () {
  const I = window.GC_I18N = { langs: [['fr', 'Français']], code: 'fr', help: null, t: s => s, apply: () => {} };
  let code = 'fr';
  try { code = localStorage.getItem('gc-lang') || 'fr'; } catch (e) { /* stockage indisponible : français */ }
  I.code = code; document.documentElement.lang = code;
  const SKIP = '#hex, #cmpL, #cmpR, #diffs, .ascii, .mono, kbd, [data-notr]';
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  let dict = null, pats = [];

  function tr(str) {
    if (!dict || str == null) return str;
    const t = String(str).trim(); if (!t || !/[A-Za-zÀ-ÿ]/.test(t)) return str;
    let r = dict[t];
    if (r == null) for (const [re, out] of pats) { const m = t.match(re); if (m) { r = out.replace(/\{(\d+)\}/g, (_, i) => tr(m[+i + 1])); break; } }
    return r == null ? str : String(str).replace(t, r);
  }
  function node(n) {
    if (n.nodeType === 3) { const p = n.parentElement; if (!p || p.closest(SKIP)) return; const v = tr(n.data); if (v !== n.data) n.data = v; return; }
    if (n.nodeType !== 1 || n.closest(SKIP)) return;
    for (const a of ATTRS) if (n.hasAttribute(a)) { const v = tr(n.getAttribute(a)); if (v !== n.getAttribute(a)) n.setAttribute(a, v); }
    if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.tagName === 'svg') return;
    for (const c of n.childNodes) node(c);
  }
  I.t = tr;
  I.apply = root => { if (dict) node(root || document.body); };

  const load = f => fetch(f).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  load('lang/index.json').then(l => { I.langs.length = 0; for (const x of l.langs || []) I.langs.push([x.code, x.name]); }).catch(() => {});
  if (code === 'fr') return;
  load(`lang/${code}.json`).then(j => {
    dict = j.strings || {};
    pats = Object.entries(j.patterns || {}).map(([k, v]) => [new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{(\d+)\\?\}/g, '(.+?)') + '$', 's'), v]);
    I.help = j.help || null;
    if (j.about && window.GC_ABOUT) Object.assign(window.GC_ABOUT, j.about);
    document.title = tr(document.title);
    node(document.body);
    new MutationObserver(ms => { for (const m of ms) {
      if (m.type === 'characterData') node(m.target);
      else if (m.type === 'attributes') node(m.target);
      else m.addedNodes.forEach(node);
    } }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }).catch(e => console.warn('Traduction indisponible : ' + code, e));
})();
