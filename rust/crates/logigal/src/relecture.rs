//! Relecture d'un .jed : les fusibles redeviennent des équations LogiGAL.
//! Les noms de signaux ne sont pas dans la puce. On les remplace par E2 (entrée), S19 (sortie), Q19 (sortie à mémoire), numéro de broche compris.
use crate::puces::{self, Famille};
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

/// Un produit : (broche, niveau demandé dans la matrice). `None` : toujours faux.
type Ligne = Option<Vec<(u8, bool)>>;

struct Macro {
    b: u8,
    reg: bool,
    /// sortie active à 1, d'après le fusible de polarité
    haut: bool,
    somme: Vec<Ligne>,
    /// commandes, déjà dans le sens de LogiGAL ; `None` si la puce n'en a pas à cet endroit
    valide: Option<Ligne>,
    horloge: Option<Ligne>,
    raz: Option<Ligne>,
    rau: Option<Ligne>,
}

fn vrai(l: &Ligne) -> bool {
    l.as_ref().is_some_and(|l| l.is_empty())
}

/// Fusibles d'un fichier JEDEC. La somme de contrôle est laissée de côté : TopWin6 en écrit une incomplète.
fn fusibles(t: &str) -> Result<Vec<bool>, String> {
    let t = &t[t.find('\x02').map_or(0, |i| i + 1)..];
    let t = &t[..t.find('\x03').unwrap_or(t.len())];
    let champs: Vec<&str> = t.split('*').map(str::trim).collect();
    // certains en-têtes ne finissent pas par une étoile : le premier champ est alors sur leur dernière ligne
    let cherche = |p: &str| champs.iter().filter_map(|c| c.lines().next_back()).find_map(|c| c.trim().strip_prefix(p));
    let mut lus: Vec<(usize, bool)> = vec![];
    for c in &champs {
        let Some((p, v)) = c.strip_prefix('L').and_then(|c| c.split_once(char::is_whitespace)) else { continue };
        let Ok(p) = p.parse::<usize>() else { continue };
        lus.extend(v.chars().filter(|x| matches!(x, '0' | '1')).enumerate().map(|(i, x)| (p.saturating_add(i), x == '1')));
    }
    let annonce: Option<usize> = cherche("QF").and_then(|x| x.trim().parse().ok());
    // TopWin6 n'annonce pas le nombre de fusibles : il s'arrête au dernier écrit
    let Some(n) = annonce.or(lus.iter().map(|x| x.0.saturating_add(1)).max()).filter(|n| *n < 100_000) else {
        return Err("Ce n'est pas un fichier .jed.".into());
    };
    if lus.is_empty() {
        return Err("Aucun fusible dans ce fichier.".into());
    }
    let mut f = vec![cherche("F").is_some_and(|x| x.trim() == "1"); n];
    for (i, x) in lus {
        *f.get_mut(i).ok_or("Ce .jed contient plus de fusibles qu'il n'en annonce.")? = x;
    }
    Ok(f)
}

fn mele(a: impl IntoIterator<Item = u8>, b: impl IntoIterator<Item = u8>) -> Vec<u8> {
    a.into_iter().zip(b).flat_map(|(x, y)| [x, y]).collect()
}

/// La matrice : `w` fusibles par ligne, une broche pour deux colonnes (directe, inversée).
struct Matrice<'a> {
    f: &'a [bool],
    w: usize,
    cols: Vec<u8>,
}
impl Matrice<'_> {
    fn ligne(&self, r: usize) -> Ligne {
        let l = &self.f[r * self.w..(r + 1) * self.w];
        let mut p = vec![];
        for (k, b) in l.chunks(2).zip(&self.cols) {
            match (k[0], k[1]) {
                (true, true) => {}
                (false, true) => p.push((*b, true)),
                (true, false) => p.push((*b, false)),
                (false, false) => return None,
            }
        }
        p.sort_unstable();
        Some(p)
    }
    fn lignes(&self, r: Range<usize>) -> Vec<Ligne> {
        r.map(|r| self.ligne(r)).collect()
    }
    /// Vierge ou protégée : la lecture rend partout la même valeur.
    fn uniforme(&self, lignes: usize) -> bool {
        self.f[..lignes * self.w].iter().all(|x| *x == self.f[0])
    }
}

const VIERGE: &str = "Tous les fusibles sont identiques : la GAL est vierge, ou protégée contre la lecture.";

/// 16V8 et 20V8, dans leurs trois modes.
fn v8(f: &[bool], fa: &Famille) -> Result<Vec<Macro>, String> {
    let grande = fa.n == 24;
    let w = if grande { 40 } else { 32 };
    let z = w * 64;
    let (xor, ac1, ptd, syn, ac0) = (&f[z..z + 8], &f[z + 72..z + 80], &f[z + 80..z + 144], f[z + 144], f[z + 145]);
    let o: Vec<u8> = fa.termes.iter().rev().map(|t| t.0).collect();
    let simple = match (syn, ac0) {
        (true, false) => true,
        (true, true) | (false, true) => false,
        _ => return Err("Les fusibles de réglage de cette GAL ne correspondent à aucun mode connu.".into()),
    };
    let registre = !syn;
    let retour = match (grande, simple, registre) {
        (false, _, true) => o.clone(),
        (false, false, _) => [&[1], &o[1..7], &[11]].concat(),
        (false, true, _) => [&[1], &o[..3], &o[5..], &[11]].concat(),
        (true, _, true) => [&[23], &o[..], &[14]].concat(),
        (true, false, _) => [&[1, 23], &o[1..7], &[14, 13]].concat(),
        (true, true, _) => [&[1, 23], &o[..3], &o[5..], &[14, 13]].concat(),
    };
    let m = Matrice { f, w, cols: mele(2.., retour) };
    if m.uniforme(64) {
        return Err(VIERGE.into());
    }
    // un terme peut être mis hors service par son propre fusible
    let ligne = |r: usize| if ptd[r] { m.ligne(r) } else { None };
    Ok(o.iter().enumerate().filter(|(i, _)| !(simple && ac1[*i])).map(|(i, b)| {
        let (reg, r) = (registre && !ac1[i], i * 8);
        let directe = !simple && !reg;
        Macro { b: *b, reg, haut: xor[i], somme: (r + directe as usize..r + 8).map(ligne).collect(), valide: directe.then(|| ligne(r)), horloge: None, raz: None, rau: None }
    }).collect())
}

fn v22v10(f: &[bool], fa: &Famille) -> Result<Vec<Macro>, String> {
    let retour: Vec<u8> = (14..=23).rev().chain([13]).collect();
    let m = Matrice { f, w: 44, cols: mele(1..=11, retour) };
    if m.uniforme(132) {
        return Err(VIERGE.into());
    }
    let mut r = 1;
    Ok(fa.termes.iter().rev().enumerate().map(|(i, (b, n))| {
        let (oe, n) = (r, *n as usize);
        r += n + 1;
        let reg = !f[5809 + 2 * i];
        Macro { b: *b, reg, haut: f[5808 + 2 * i], somme: m.lignes(oe + 1..oe + 1 + n), valide: Some(m.ligne(oe)), horloge: None, raz: reg.then(|| m.ligne(0)), rau: reg.then(|| m.ligne(131)) }
    }).collect())
}

fn v20ra10(f: &[bool], fa: &Famille) -> Result<Vec<Macro>, String> {
    let m = Matrice { f, w: 40, cols: mele(2..=11, (14..=23).rev()) };
    if m.uniforme(80) {
        return Err(VIERGE.into());
    }
    Ok(fa.termes.iter().rev().enumerate().map(|(i, (b, _))| {
        let (r, haut) = (i * 8, f[3200 + i]);
        let (zero, un) = (m.ligne(r + 2), m.ligne(r + 3));
        // les deux remises toujours actives : la bascule est traversée, c'est une sortie directe
        let reg = !(vrai(&zero) && vrai(&un));
        // la bascule est suivie d'un inverseur : la remettre à 0 met la broche à 1
        let (raz, rau) = if haut { (un, zero) } else { (zero, un) };
        Macro { b: *b, reg, haut, somme: m.lignes(r + 4..r + 8), valide: Some(m.ligne(r)), horloge: reg.then(|| m.ligne(r + 1)), raz: reg.then_some(raz), rau: reg.then_some(rau) }
    }).collect())
}

/// Texte LogiGAL qui décrit ces fusibles, en français ou en anglais. `source` : d'où ils viennent, cité en remarque.
pub fn relit(jed: &str, source: &str, francais: bool) -> Result<String, String> {
    let f = fusibles(jed)?;
    let mot = |fr: &'static str, en: &'static str| if francais { fr } else { en };
    let (nom, lit): (_, fn(&[bool], &Famille) -> _) = match f.len() {
        2194 | 2195 => ("16V8", v8),
        2706 | 2707 => ("20V8", v8),
        5828..=5893 => ("22V10", v22v10),
        3210..=3274 => ("20RA10", v20ra10),
        n => return Err(format!("Ce .jed a {n} fusibles : je sais relire les 16V8, 20V8, 22V10 et 20RA10.")),
    };
    let fa = puces::famille(nom);
    let mut m = lit(&f, fa)?;

    // termes jamais vrais, en double ou contenus dans un autre : rien à écrire
    for x in &mut m {
        let l: BTreeSet<Vec<(u8, bool)>> = x.somme.iter().flatten().cloned().collect();
        x.somme = l.iter().filter(|a| !l.iter().any(|b| b != *a && b.iter().all(|k| a.contains(k)))).cloned().map(Some).collect();
    }
    let lus_par = |m: &[Macro]| -> BTreeSet<u8> { m.iter().flat_map(|x| x.somme.iter().chain(x.valide.iter()).chain(x.horloge.iter()).chain(x.raz.iter()).chain(x.rau.iter())).flatten().flatten().map(|k| k.0).collect() };
    // une sortie toujours coupée est une entrée, sauf si la puce relit sa mémoire par l'intérieur
    loop {
        let (n, lus) = (m.len(), lus_par(&m));
        m.retain(|x| x.valide != Some(None) || x.reg && nom == "22V10" && lus.contains(&x.b));
        if m.len() == n {
            break;
        }
    }
    if m.is_empty() {
        return Err("Aucune sortie n'est utilisée dans ces fusibles.".into());
    }

    // noms : (préfixe, barre)
    let reg = m.iter().any(|x| x.reg);
    let mut noms: BTreeMap<u8, (String, bool)> = lus_par(&m).into_iter().map(|b| (b, (format!("{}{b}", mot("E", "I")), false))).collect();
    if reg && fa.clk > 0 {
        noms.insert(fa.clk, (mot("H", "CLK").into(), false));
    }
    if fa.v8 && reg || fa.horloge_propre() {
        noms.insert(fa.oe, ("OE".into(), true));
    }
    for x in &m {
        noms.insert(x.b, (format!("{}{}", if x.reg { "Q" } else { mot("S", "Y") }, x.b), !x.haut));
    }
    let ecrit = |l: &Ligne| -> String {
        let Some(l) = l else { return "0".into() };
        if l.is_empty() {
            return "1".into();
        }
        l.iter().map(|(b, v)| {
            let (n, bas) = &noms[b];
            // la 22V10 relit l'inverse de la mémoire, avant l'inverseur de sortie
            let vrai = if nom == "22V10" && m.iter().any(|x| x.b == *b && x.reg) { !v } else { *v != *bas };
            if vrai { n.clone() } else { format!("{} {n}", mot("non", "not")) }
        }).collect::<Vec<_>>().join(mot(" et ", " and "))
    };

    let source = source.split_whitespace().collect::<Vec<_>>().join(" ");
    // référence citée dans l'en-tête, sinon la première de la famille
    let entete = jed.split('*').next().unwrap_or("").to_uppercase();
    let puce = puces::references().into_iter().filter(|r| r.f == nom && entete.contains(r.nom)).max_by_key(|r| r.nom.len()).or_else(|| puces::cherche(nom)).map_or(nom, |r| r.nom);
    let mut t = if francais {
        format!("puce {puce}\n\n# Équations retrouvées dans les fusibles. Les noms d'origine n'y sont pas :\n# E entrée, S sortie, Q mémoire, puis le numéro de broche\n# Source : {source}\n\n")
    } else {
        format!("chip {puce}\n\n# Equations recovered from the fuses. The original names are not there:\n# I input, Y output, Q register, then the pin number\n# Source: {source}\n\n")
    };

    // broches qui se suivent, même préfixe et même barre : une seule ligne
    let l: Vec<(u8, &str, bool)> = noms.iter().map(|(b, (n, bas))| (*b, n.as_str(), *bas)).collect();
    let genre = |x: &(u8, &str, bool)| x.1.strip_suffix(&x.0.to_string()).map(|p| (p.to_string(), x.2));
    let mut i = 0;
    while i < l.len() {
        let mut j = i;
        while j + 1 < l.len() && l[j + 1].0 == l[j].0 + 1 && genre(&l[i]).is_some() && genre(&l[j + 1]) == genre(&l[i]) {
            j += 1;
        }
        let (a, z, barre) = (l[i], l[j], if l[i].2 { "/" } else { "" });
        t += &if j > i { format!("{} {}..{} = {barre}{}..{}\n", mot("broche", "pin"), a.0, z.0, a.1, z.1) } else { format!("{} {} = {barre}{}\n", mot("broche", "pin"), a.0, a.1) };
        i = j + 1;
    }

    t.push('\n');
    for x in &m {
        let s = x.somme.iter().map(&ecrit).collect::<Vec<_>>();
        let nom = &noms[&x.b].0;
        let suite = format!("\n{}{} ", " ".repeat(nom.chars().count() + 1), mot("ou", "or"));
        t += &format!("{nom} {} {}\n", if x.reg { ":=" } else { "=" }, if s.is_empty() { "0".into() } else { s.join(&suite) });
    }

    // commandes : les sorties qui ont la même tiennent sur une ligne
    type Acces = fn(&Macro) -> &Option<Ligne>;
    let mut cmd = String::new();
    for (quoi, lit) in [(mot("valide", "enable"), (|x| &x.valide) as Acces), (mot("horloge", "clock"), |x| &x.horloge), (mot("raz", "reset"), |x| &x.raz), (mot("rau", "preset"), |x| &x.rau)] {
        let mut par: Vec<(&Ligne, Vec<&str>)> = vec![];
        for x in &m {
            let Some(k) = lit(x) else { continue };
            // sans effet : sortie toujours ouverte, remise jamais demandée
            if quoi == mot("valide", "enable") && vrai(k) || k.is_none() && (quoi == mot("raz", "reset") || quoi == mot("rau", "preset")) {
                continue;
            }
            let n = noms[&x.b].0.as_str();
            match par.iter_mut().find(|p| p.0 == k) {
                Some(p) => p.1.push(n),
                None => par.push((k, vec![n])),
            }
        }
        for (k, n) in par {
            cmd += &format!("{}.{quoi} = {}\n", n.join(", "), ecrit(k));
        }
    }
    if !cmd.is_empty() {
        t += &format!("\n{cmd}");
    }
    Ok(t)
}
