/* GravéoCraft : rapport d'analyse d'une GAL, en PDF. Petit écrivain de PDF sans bibliothèque : texte, traits et aplats,
   avec les polices que tout lecteur connaît (Helvetica, Courier). Les pages sont au format A4, en points.
   `d` : voir `rapport()`. Rien ne part d'ici : l'interface enregistre les octets où l'utilisateur le demande. */
window.GCRapportGal = (() => {
  const L = 595, H = 842, M = 40, UTILE = L - 2 * M, BAS = 52;
  // largeurs en millièmes, codes 32 à 126 ; un accent ne change pas la largeur de sa lettre
  const LARG = {
    N: [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584],
    G: [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584],
  };
  const PLUS = { '€': 128, '…': 133, 'Œ': 140, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, 'œ': 156, 'Ÿ': 159 };
  /** Texte en codage Windows-1252, un caractère par octet. Ce qui n'y existe pas (lettre grecque...) devient « ? ». */
  const code = s => [...String(s).normalize('NFC').replace(/[\u00a0\u202f\u2009]/g, ' ')].map(c => { const n = c.codePointAt(0); return PLUS[c] ? String.fromCharCode(PLUS[c]) : n >= 32 && n < 127 || n >= 161 && n < 256 ? c : '?'; }).join('');
  const large = (s, t, p) => { if (p === 'C' || p === 'D') return code(s).length * t * 0.6;
    return [...String(s).normalize('NFC')].reduce((w, c) => { const b = c === 'œ' ? 'm' : c === 'Œ' ? 'M' : c.normalize('NFD')[0], n = b.charCodeAt(0) - 32; return w + (LARG[p][n] ?? 556); }, 0) * t / 1000; };
  const couleur = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const n2 = x => +x.toFixed(2);

  class Doc {
    constructor(pied) { this.pages = []; this.pied = pied; this.page(); }
    page() { this.o = []; this.pages.push(this.o); this.y = H - M; }
    /** Garde `h` points d'un seul tenant, sinon passe à la page suivante. Vrai si la page a changé. */
    place(h) { if (this.y - h >= BAS) return false; this.page(); return true; }
    /** Polices : N normale, G grasse, C machine, D machine grasse. `a` : 0 à gauche, 1 à droite, 0.5 centré. */
    texte(x, y, s, { t = 9.5, p = 'N', c = '#1D2430', a = 0, debout = false } = {}) {
      const w = a ? large(s, t, p) * a : 0, ech = code(s).replace(/[\\()]/g, '\\$&');
      this.o.push(`BT /${p} ${t} Tf ${couleur(c)} rg ${debout ? `0 1 -1 0 ${n2(x)} ${n2(y - w)}` : `1 0 0 1 ${n2(x - w)} ${n2(y)}`} Tm (${ech}) Tj ET`);
    }
    aplat(x, y, w, h, c) { this.o.push(`${couleur(c)} rg ${n2(x)} ${n2(y)} ${n2(w)} ${n2(h)} re f`); }
    trait(x, y, x2, y2, c = '#D5DAE1', e = 0.6) { this.o.push(`${couleur(c)} RG ${e} w ${n2(x)} ${n2(y)} m ${n2(x2)} ${n2(y2)} l S`); }
    /** Coupe un texte entre les mots, ou dans un mot trop long. */
    coupe(s, w, t, p) {
      const out = [], marge = /^ */.exec(s)[0]; let l = marge;
      for (let m of String(s).slice(marge.length).split(' ')) {
        if (l.trim() && large(l + ' ' + m, t, p) > w) { out.push(l); l = marge; } else if (l.trim()) m = ' ' + m;
        while (large(l + m, t, p) > w && (l + m).length > 1) { let i = (l + m).length - 1; while (i > 1 && large((l + m).slice(0, i), t, p) > w) i--; out.push((l + m).slice(0, i)); m = (l + m).slice(i); l = ''; }
        l += m;
      }
      out.push(l); return out;
    }
    para(s, { t = 9.5, p = 'N', c = '#1D2430', inter = 1.4 } = {}) { for (const l of this.coupe(s, UTILE, t, p)) { this.place(t * inter); this.y -= t * inter; this.texte(M, this.y, l, { t, p, c }); } }
    titre(s, suite = 60) { this.place(34 + suite); this.y -= 30; this.texte(M, this.y, s, { t: 13, p: 'G' }); this.y -= 7; this.trait(M, this.y, L - M, this.y, '#F5A300', 1.4); this.y -= 4; }
    octets() {
      const obj = [], N = this.pages.length, pied = i => { const o = this.o; this.o = this.pages[i]; this.trait(M, 40, L - M, 40); this.texte(M, 28, this.pied, { t: 8, c: '#687282' }); this.texte(L - M, 28, `${i + 1} / ${N}`, { t: 8, c: '#687282', a: 1 }); this.o = o; };
      const police = f => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`;
      obj.push('<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${N} /Kids [${this.pages.map((_, i) => `${8 + 2 * i} 0 R`).join(' ')}] >>`, police('Helvetica'), police('Helvetica-Bold'), police('Courier'), police('Courier-Bold'),
        `<< /Title (${code(this.pied).replace(/[\\()]/g, '\\$&')}) /Producer (GraveoCraft) >>`);
      this.pages.forEach((o, i) => { pied(i); const s = o.join('\n');
        obj.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${L} ${H}] /Contents ${9 + 2 * i} 0 R /Resources << /Font << /N 3 0 R /G 4 0 R /C 5 0 R /D 6 0 R >> >> >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`); });
      let t = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const de = obj.map((x, i) => { const p = t.length; t += `${i + 1} 0 obj\n${x}\nendobj\n`; return p; }), x = t.length;
      t += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${de.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${x}\n%%EOF\n`;
      return Uint8Array.from(t, c => c.charCodeAt(0));
    }
  }

  const GRIS = '#687282', nom = s => (s.bas ? '/' : '') + s.nom;

  /** Les broches autour du boîtier, comme sur l'écran. */
  function brochage(doc, d, t) {
    const n = d.boitier.n, m = n / 2, pas = 15, h = m * pas + 10, lw = 92, x = L / 2 - lw / 2;
    doc.titre(t('Brochage'), h + 10); doc.y -= 12; const haut = doc.y; doc.aplat(x, haut - h, lw, h, '#2A2D33'); doc.aplat(L / 2 - 9, haut - 7, 18, 7, '#FFFFFF');
    doc.texte(L / 2, haut - h / 2 + 2, d.puce, { t: 11, p: 'G', c: '#FFFFFF', a: 0.5 }); doc.texte(L / 2, haut - h / 2 - 10, t('vu de dessus'), { t: 7.5, c: '#B9C0CA', a: 0.5 });
    for (let b = 1; b <= n; b++) {
      const g = b <= m, y = haut - 5 - pas * ((g ? b - 1 : n - b) + 0.5) - 3, s = d.signaux.find(s => s.b === b), o = d.sorties.find(o => o.b === b), bord = g ? x : x + lw, sens = g ? -1 : 1;
      const role = b === d.boitier.vcc ? '+5 V' : b === d.boitier.gnd ? t('masse') : !s ? t('libre') : o ? t(o.reg ? 'sortie à mémoire' : 'sortie') : b === d.horloge ? t('horloge') : b === d.oe ? t('validation') : t('entrée');
      doc.aplat(g ? x - 9 : x + lw, y - 1, 9, 7, '#C9CED6'); doc.texte(bord - sens * 5, y, String(b), { t: 7.5, c: '#B9C0CA', a: g ? 0 : 1 });
      const f = { t: 9, p: 'D', c: o ? '#0B7A4B' : '#1D2430', a: g ? 1 : 0 }, X = bord + sens * 15;
      if (s) { doc.texte(X, y, nom(s), f); doc.texte(X + sens * (large(nom(s), 9, 'D') + 8), y, role, { t: 8, c: GRIS, a: g ? 1 : 0 }); } else doc.texte(X, y, role, { t: 8, c: GRIS, a: g ? 1 : 0 });
    }
    doc.y = haut - h - 2;
  }

  function table(doc, d, T, t) {
    const ent = T.entrees.map(i => d.signaux[i]), so = T.sorties.map(i => d.signaux[i]), mem = s => d.sorties.some(o => o.b === s.b && o.reg), hex = !T.groupee && ent.length > 1;
    const tete = [...(hex ? [t('Hexa')] : []), ...ent.map(nom), ...so.map(s => nom(s) + (mem(s) ? ' +' : ''))], k = +hex, col = Math.min(46, UTILE / tete.length), debout = tete.some(x => large(x, 7.5, 'D') > col - 3);
    const ht = debout ? Math.max(...tete.map(x => large(x, 7.5, 'D'))) + 8 : 14, w = col * tete.length, h = 12, coupure = M + col * (k + ent.length);
    const entete = () => { doc.y -= ht; doc.aplat(M, doc.y, w, ht, '#EEF1F5');
      tete.forEach((x, i) => { const o = { t: 7.5, p: 'D', c: i >= k + ent.length ? '#0B7A4B' : '#1D2430' }, cx = M + col * (i + 0.5); if (debout) doc.texte(cx + 2.5, doc.y + 4, x, { ...o, debout }); else doc.texte(cx, doc.y + 4, x, { ...o, a: 0.5 }); }); };
    doc.place(ht + 4 * h); entete();
    T.lignes.forEach(([e, s], i) => {
      if (doc.place(h)) entete(); doc.y -= h; if (i % 2) doc.aplat(M, doc.y, w, h, '#F8F9FB');
      const v = [...(hex ? [i.toString(16).toUpperCase().padStart(Math.ceil(ent.length / 4), '0')] : []), ...e, ...s];
      v.forEach((c, j) => doc.texte(M + col * (j + 0.5), doc.y + 3.2, c, { t: 8.5, a: 0.5, p: c === '1' ? 'D' : 'C', c: j < k ? '#2463B4' : c !== '1' ? '#8A93A1' : j >= k + ent.length ? '#0B7A4B' : '#1D2430' }));
      doc.trait(coupure, doc.y, coupure, doc.y + h, '#9AA3B0', 0.9);
    });
    doc.trait(M, doc.y, M + w, doc.y);
    if (T.lignes.length < T.total) { doc.y -= 4; doc.para(t(`Les ${T.lignes.length} premières lignes sur ${T.total} sont affichées.`), { t: 8, c: GRIS }); }
  }

  /** `d` : { puce, fichier, app, date, somme, mode, boitier: { n, vcc, gnd }, signaux, sorties, horloge, oe, texte, tables,
      analyse: { date, mesures, duree, programmateur, etats, possibles, somme } ou null } ; `t` traduit. */
  function rapport(d, t = s => s) {
    const a = d.analyse, titre = t(a ? "Rapport d'analyse d'une GAL" : "Rapport sur les équations d'une GAL"), doc = new Doc(`${titre} - ${d.puce} - ${d.date}`);
    doc.aplat(0, H - 74, L, 74, '#1B1E24'); doc.aplat(0, H - 77, L, 3, '#F5A300');
    doc.texte(M, H - 36, titre, { t: 18, p: 'G', c: '#FFFFFF' }); doc.texte(M, H - 56, `${d.puce} - ${d.date}`, { t: 10, c: '#C9CED6' }); doc.texte(L - M, H - 36, 'GravéoCraft', { t: 11, p: 'G', c: '#F5A300', a: 1 }); doc.texte(L - M, H - 56, d.app, { t: 9, c: '#C9CED6', a: 1 });
    doc.y = H - 92;
    const vus = d.signaux.filter(s => !d.sorties.some(o => o.b === s.b) && s.vu).length, mems = d.sorties.filter(o => o.reg).length;
    const lignes = [['Puce', d.puce], ['Fichier', d.fichier], ['Entrées utilisées', vus], ['Sorties', mems ? t(`${d.sorties.length}, dont ${mems} à mémoire`) : d.sorties.length], ['Mode', d.mode && t(d.mode)], ['Somme des fusibles', d.somme],
      ...(a ? [['Analyse faite le', a.date], ['Programmateur', a.programmateur], ['Mesures', `${a.mesures} · ${a.duree} s`], ['États des mémoires vus', a.possibles ? `${a.etats} / ${a.possibles}` : ''],
        ['Équations', a.somme && a.somme === d.somme ? t("identiques à celles de l'analyse") : t("modifiées depuis l'analyse")]] : [])].filter(x => x[1] !== '' && x[1] != null);
    for (const [k, v] of lignes) { const l = doc.coupe(String(v), UTILE - 150, 9.5, 'G'); l.forEach((x, i) => { doc.y -= 14; if (!i) doc.texte(M, doc.y, t(k), { c: GRIS }); doc.texte(M + 150, doc.y, x, { p: 'G' }); }); }
    brochage(doc, d, t);

    doc.titre(t('Table de vérité')); doc.y -= 3;
    const tout = d.tables.map(T => T.lignes.map(l => l.join('')).join('')).join('');
    doc.para([t('0 et 1 sont les niveaux sur les broches.'), tout.includes('-') && t("Tiret : l'entrée ne change rien."), tout.includes('Z') && t('Z : sortie coupée.'), tout.includes('?') && t("? : la sortie dépend de son état d'avant, ou oscille."), mems && t("Le signe + marque une mémoire : sa valeur après le front d'horloge.")].filter(Boolean).join(' '), { t: 8.5, c: GRIS });
    for (const T of d.tables) {
      doc.y -= 8;
      if (T.trop) doc.para(t(`${nom(d.signaux[T.sorties[0]])} dépend de ${T.entrees.length} entrées : table trop longue, voir les équations.`)); else table(doc, d, T, t);
    }

    doc.titre(t('Équations')); doc.y -= 4;
    for (const l of d.texte.replace(/\s+$/, '').split('\n')) for (const x of doc.coupe(l.replace(/\t/g, '  '), UTILE, 8, 'C')) { doc.place(11); doc.y -= 11; doc.texte(M, doc.y, x, { t: 8, p: 'C', c: /^\s*#/.test(l) ? GRIS : '#1D2430' }); }

    if (a) {
      doc.titre(t('Ce que vaut ce relevé')); doc.y -= 3;
      doc.para(t("La GAL a été alimentée en 5 V et seules ses broches ont été lues. Ses fusibles n'ont été ni lus ni modifiés : les équations font la même chose qu'elle, sans être forcément écrites comme à l'origine."));
      doc.y -= 4; doc.para(t("Une broche annoncée libre peut aussi être une sortie qui reste toujours à 1. Le relevé ne dit rien des temps de réponse."));
      if (a.etats < a.possibles) { doc.y -= 4; doc.para(t("Certains états des mémoires n'ont jamais été atteints pendant l'analyse. La GAL refaite peut s'y comporter autrement.")); }
    }
    return doc.octets();
  }
  /** rapport_ATF16V8B_20261227_1930.pdf */
  function fichier(puce, le = new Date()) {
    const z = n => String(n).padStart(2, '0');
    return `rapport_${puce.replace(/[^\w.-]+/g, '_')}_${le.getFullYear()}${z(le.getMonth() + 1)}${z(le.getDate())}_${z(le.getHours())}${z(le.getMinutes())}.pdf`;
  }
  return { rapport, fichier };
})();
