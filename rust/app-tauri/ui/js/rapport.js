/* GravéoCraft : rapport de programmation d'une puce non testée.
   Texte seul, montré à l'utilisateur, qui l'envoie lui-même (bouton « Envoyer » ou e-mail). Il ne contient ni les données
   de la puce, ni chemin de fichier, ni trame USB.
   `d` : { chip, app, driver, firmware, os, date, op, ok, detail, log, marquage, remarque, nom }. */
window.GCRapport = (() => {
  const CHEMIN = /[A-Za-z]:[\\/]|\\\\|\/\/|%[A-Z]+%/;
  const MAIL_MAX = 1900;   // au-delà, Windows ou la messagerie coupe l'adresse
  const id = s => s;

  /** Faut-il proposer le rapport après cette opération ? `suivi` : ce qui est déjà noté pour cette puce, '+' réussite envoyée,
      '-' échec envoyé, 'ignore'. Après un échec envoyé, une réussite est encore proposée : c'est elle qui valide la puce. */
  const proposer = ({ option, status, ok = true, suivi = [], serie = false, annule = false, deja = false }) => !!option && status !== 'validee' && !serie && !annule && !deja
    && !suivi.includes('ignore') && !suivi.includes('+') && !suivi.includes(ok ? '+' : '-');

  function resume(d, t, sep) {
    const c = d.chip, l = (k, v) => v === '' || v == null ? null : t(k) + sep + v;
    return [
      l('Puce', c.name), l('Fabricant', c.maker), l('Référence dans la liste', c.key), l('Marquage lu sur la puce', (d.marquage || '').trim()),
      l('Boîtier', c.package), l('Taille', c.size ? `${c.size} ${t('octets')}` : ''), l('Algorithme', c.algo), l('Broche 1 en face de', c.pin1 ? 'ZIF ' + c.pin1 : ''),
      '', l('Opération', t(d.op)), l('Résultat', t(d.ok ? 'Réussie' : 'Échec')), l('Détail', t(d.detail || '')), l('Date', d.date), l('Remarque', (d.remarque || '').trim()),
      l('À citer dans les remerciements', (d.nom || '').trim()),
      '', l('GravéoCraft', d.app), l('Programmateur', d.driver), l('Firmware', d.firmware), l('Windows', d.os),
    ].filter(x => x != null);
  }
  function texte(d, t = id, sep = ' : ') {
    const j = (d.log || []).filter(([, k, m]) => k !== 'tx' && k !== 'rx' && !CHEMIN.test(m)).slice(-40).map(([h, k, m]) => `${h.slice(0, 8)}  ${k.toUpperCase().padEnd(4)}  ${t(m)}`);
    return [t('Rapport de programmation GravéoCraft'), '', ...resume(d, t, sep), '', t('Journal'), ...j].join('\r\n') + '\r\n';
  }
  /** rapport_SST39SF010_20261227_0905.txt */
  function nom(d, le = new Date()) {
    const z = n => String(n).padStart(2, '0');
    return `rapport_${d.chip.name.replace(/[^\w.-]+/g, '_')}_${le.getFullYear()}${z(le.getMonth() + 1)}${z(le.getDate())}_${z(le.getHours())}${z(le.getMinutes())}.txt`;
  }
  /** Adresse mailto: avec l'objet et le résumé (le journal reste dans le fichier à joindre). */
  function mail(adresse, d, t = id, sep = ' : ') {
    const enc = s => encodeURIComponent(s).replace(/'/g, '%27');
    const debut = `mailto:${adresse}?subject=${enc(`${t('Rapport de programmation')} - ${d.chip.name} - ${t(d.ok ? 'Réussie' : 'Échec')}`)}&body=`;
    let corps = '';
    for (const l of resume(d, t, sep)) { const e = enc(l + '\r\n'); if (debut.length + corps.length + e.length < MAIL_MAX) corps += e; }
    return debut + corps;
  }
  /** Ce qui part avec le bouton « Envoyer » : le texte affiché, la référence de la puce et le résultat. */
  const envoi = (d, t = id, sep = ' : ') => ({ v: 1, puce: d.chip.key, ok: !!d.ok, texte: texte(d, t, sep) });
  return { proposer, texte, nom, mail, envoi };
})();
