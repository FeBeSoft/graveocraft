/* GraveoCraft - traductions.
   Le français est la langue du code. Chaque fichier ui/lang/<code>.json associe un texte
   français à sa traduction :
     "strings"  : texte exact → traduction ;
     "patterns" : texte avec des parties variables {0}, {1}… → traduction (les {n} sont recopiés) ;
     "help"     : pages de l'aide F1 (identifiant → [titre, html]) ;
     "about"    : textes de la page À propos (bio, thanks, rights).
   L'anglais est dans l'application. Une autre langue s'ajoute sans recompiler : un fichier
   <code>.json au même format, avec en plus "name" (son nom dans la liste), dans langues\ à côté
   de l'exécutable ou dans %APPDATA%\GraveoCraft\langues. Un texte qui lui manque s'affiche en
   anglais, puis en français : on peut traduire petit à petit.
   ui/lang/index.json liste les langues fournies ; `node tools/langues.mjs` relève les textes sans traduction. */
(function () {
  const I = window.GC_I18N = { langs: [['fr', 'Français']], code: 'fr', help: null, t: s => s, apply: () => {} };
  let code = 'fr';
  try { code = localStorage.getItem('gc-lang') || 'fr'; } catch (e) { /* stockage indisponible : français */ }
  I.code = code; document.documentElement.lang = code;
  const SKIP = '#hex, #cmpL, #cmpR, #diffs, .ascii, .mono, [data-notr]';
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
  const added = Promise.resolve().then(() => window.__TAURI__.core.invoke('languages')).then(x => x || {}).catch(() => ({}));   // langues ajoutées par l'utilisateur
  I.ready = Promise.all([load('lang/index.json').catch(() => ({})), added]).then(([l, plus]) => {
    I.langs.length = 0; for (const x of l.langs || [{ code: 'fr', name: 'Français' }]) I.langs.push([x.code, x.name]);
    for (const [c, j] of Object.entries(plus)) if (!I.langs.some(x => x[0] === c)) I.langs.push([c, j.name || c]);
    return code === 'fr' ? null : load('lang/en.json').then(en => [plus[code] || {}, en]);
  }).then(files => {
    if (!files) return;
    const all = k => Object.assign({}, files[1][k], files[0][k]);   // la langue choisie, complétée par l'anglais
    dict = all('strings');
    pats = files.flatMap(j => Object.entries(j.patterns || {})).map(([k, v]) => [new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d+\}/g, '(.+?)') + '$', 's'), v]);
    I.help = all('help');
    if (window.GC_ABOUT) Object.assign(window.GC_ABOUT, all('about'));
    document.title = tr(document.title);
    node(document.body);
    new MutationObserver(ms => { for (const m of ms) {
      if (m.type === 'characterData') node(m.target);
      else if (m.type === 'attributes') node(m.target);
      else m.addedNodes.forEach(node);
    } }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }).catch(e => console.warn('Traduction indisponible : ' + code, e));
})();
