//! Le .jed relu fusible par fusible, par un simulateur écrit d'après les fiches des fabricants et sans rien reprendre du reste,
//! doit se comporter comme la simulation montrée à l'écran. Montages tirés au hasard sur les quatre familles.
use logigal::langage::{analyse, Analyse, Memoire};
use logigal::simulation::Etat;
use std::collections::BTreeMap;

struct Jed {
    f: Vec<bool>,
}
fn lit_jed(t: &str) -> Jed {
    lit(t, true)
}
/// `sommes` : contrôle aussi les deux sommes, que tous les logiciels n'écrivent pas pareil.
fn lit(t: &str, sommes: bool) -> Jed {
    let (a, b) = (t.find('\x02').unwrap_or(0), t.find('\x03').unwrap_or(t.len()));
    if sommes {
        let somme = t.as_bytes()[a..=b].iter().fold(0u16, |s, x| s.wrapping_add(*x as u16));
        assert_eq!(u16::from_str_radix(&t[b + 1..b + 5], 16).unwrap(), somme, "somme du fichier");
    }
    let champs: Vec<&str> = t[a..b].split('*').skip(1).map(str::trim).collect();
    let qf: usize = champs.iter().find_map(|c| c.strip_prefix("QF")).map_or(2194, |q| q.parse().unwrap());
    let mut f = vec![champs.contains(&"F1"); qf];
    for c in champs.iter().filter(|c| c.starts_with('L')) {
        let (p, v) = c[1..].split_once(char::is_whitespace).unwrap();
        let p: usize = p.parse().unwrap();
        for (i, x) in v.chars().filter(|x| !x.is_whitespace()).enumerate() {
            f[p + i] = x == '1';
        }
    }
    if sommes {
        let somme = f.chunks(8).fold(0u16, |s, o| s.wrapping_add(o.iter().enumerate().map(|(i, b)| (*b as u16) << i).sum()));
        let ecrite = champs.iter().find(|c| c.len() == 5 && c.starts_with('C')).unwrap();
        assert_eq!(u16::from_str_radix(&ecrite[1..], 16).unwrap(), somme, "somme des fusibles");
    }
    Jed { f }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Genre {
    Entree,
    Directe,
    Registre,
}
struct Macro {
    b: usize,
    genre: Genre,
    haut: bool,
    somme: std::ops::Range<usize>,
    /// ligne qui valide la sortie
    oe: Option<usize>,
    /// 20RA10 : première des lignes horloge, remise à 0, remise à 1
    aux: usize,
}
struct Puce {
    f: Vec<bool>,
    w: usize,
    cols: Vec<usize>,
    m: Vec<Macro>,
    ra: bool,
    v10: bool,
    oe: usize,
    q: BTreeMap<usize, bool>,
    clk: BTreeMap<usize, bool>,
    /// faux si le montage oscille
    stable: bool,
}
impl Puce {
    fn neuve(j: Jed) -> Puce {
        let mut f = j.f;
        let (mut cols, mut m) = (vec![], vec![]);
        let mele = |a: Vec<usize>, b: Vec<usize>| a.into_iter().zip(b).flat_map(|(x, y)| [x, y]).collect::<Vec<_>>();
        let (w, ra, v10, oe) = match f.len() {
            n @ (2194 | 2706) => {
                let p20 = n == 2706;
                let w = if p20 { 40 } else { 32 };
                let z = w * 64;
                // un terme mis hors service ne passe jamais
                for r in (0..64).filter(|r| !f[z + 80 + r]).collect::<Vec<_>>() {
                    f[r * w..(r + 1) * w].fill(false);
                }
                let (xor, ac1, syn, ac0) = (&f[z..z + 8], &f[z + 72..z + 80], f[z + 144], f[z + 145]);
                let o: Vec<usize> = if p20 { (15..=22).rev().collect() } else { (12..=19).rev().collect() };
                let mil = |a: usize, b: usize| o[a..b].to_vec();
                let mode = match (syn, ac0) { (true, false) => 's', (true, true) => 'c', (false, true) => 'r', _ => panic!("mode invalide") };
                let retour = match (p20, mode) {
                    (false, 'r') => o.clone(),
                    (false, 'c') => [vec![1], mil(1, 7), vec![11]].concat(),
                    (false, _) => [vec![1], mil(0, 3), mil(5, 8), vec![11]].concat(),
                    (true, 'r') => [vec![23], o.clone(), vec![14]].concat(),
                    (true, 'c') => [vec![1, 23], mil(1, 7), vec![14, 13]].concat(),
                    (true, _) => [vec![1, 23], mil(0, 3), mil(5, 8), vec![14, 13]].concat(),
                };
                cols = mele((2..2 + w / 4).collect(), retour);
                for (i, b) in o.iter().enumerate() {
                    let r = i * 8..i * 8 + 8;
                    let (genre, somme, oe) = match mode {
                        's' if ac1[i] => (Genre::Entree, r, None),
                        's' => (Genre::Directe, r, None),
                        'r' if !ac1[i] => (Genre::Registre, r, None),
                        _ => (Genre::Directe, r.start + 1..r.end, Some(r.start)),
                    };
                    m.push(Macro { b: *b, genre, haut: xor[i], somme, oe, aux: 0 });
                }
                (w, false, false, if mode == 'r' { if p20 { 13 } else { 11 } } else { 0 })
            }
            5892 => {
                let o: Vec<usize> = (14..=23).rev().collect();
                cols.extend(mele((1..=11).collect(), [o.clone(), vec![13]].concat()));
                let mut r = 1;
                for (i, (b, n)) in o.iter().zip([9, 11, 13, 15, 17, 17, 15, 13, 11, 9]).enumerate() {
                    let genre = if f[5808 + 2 * i + 1] { Genre::Directe } else { Genre::Registre };
                    m.push(Macro { b: *b, genre, haut: f[5808 + 2 * i], somme: r + 1..r + n, oe: Some(r), aux: 0 });
                    r += n;
                }
                (44, false, true, 0)
            }
            3274 => {
                let o: Vec<usize> = (14..=23).rev().collect();
                cols.extend(mele((2..=11).collect(), o.clone()));
                for (i, b) in o.iter().enumerate() {
                    let r = i * 8;
                    m.push(Macro { b: *b, genre: Genre::Registre, haut: f[3200 + i], somme: r + 4..r + 8, oe: Some(r), aux: r + 1 });
                }
                (40, true, false, 13)
            }
            n => panic!("{n} fusibles"),
        };
        let q = m.iter().map(|x| (x.b, false)).collect();
        Puce { f, w, cols, m, ra, v10, oe, q, clk: BTreeMap::new(), stable: true }
    }
    fn ligne(&self, r: usize, v: &[bool]) -> bool {
        let l = &self.f[r * self.w..(r + 1) * self.w];
        self.cols.iter().enumerate().all(|(i, p)| (l[2 * i] || v[*p]) && (l[2 * i + 1] || !v[*p]))
    }
    /// (niveaux des broches, sorties coupées, niveaux relus par la matrice, stable)
    fn broches(&self, ext: &[bool]) -> (Vec<bool>, Vec<bool>, Vec<bool>, bool) {
        let (mut v, mut z, mut relu) = (ext.to_vec(), vec![true; 30], ext.to_vec());
        for _ in 0..80 {
            let avant = relu.clone();
            for x in &self.m {
                let somme = x.somme.clone().any(|r| self.ligne(r, &avant));
                let transparent = self.ra && self.ligne(x.aux + 1, &avant) && self.ligne(x.aux + 2, &avant);
                let q = self.q[&x.b];
                let (niveau, retour) = match x.genre {
                    Genre::Entree => (ext[x.b], None),
                    Genre::Directe => (somme == x.haut, None),
                    Genre::Registre if self.ra => (if transparent { somme == x.haut } else { !q }, None),
                    // l'inverseur programmable vient après la bascule sur la 22V10, et la matrice relit /Q
                    Genre::Registre if self.v10 => (q == x.haut, Some(!q)),
                    Genre::Registre => (!q, Some(!q)),
                };
                let ouvre = match x.genre {
                    Genre::Entree => false,
                    Genre::Registre if !self.v10 => !ext[self.oe] && x.oe.is_none_or(|r| self.ligne(r, &avant)),
                    _ => x.oe.is_none_or(|r| self.ligne(r, &avant)),
                };
                v[x.b] = if ouvre { niveau } else { ext[x.b] };
                z[x.b] = !ouvre;
                relu[x.b] = retour.unwrap_or(v[x.b]);
            }
            if relu == avant {
                return (v, z, relu, true);
            }
        }
        (v, z, relu, false)
    }
    fn d(&self, x: &Macro, v: &[bool]) -> bool {
        let s = x.somme.clone().any(|r| self.ligne(r, v));
        // l'inverseur programmable est avant la bascule, sauf sur la 22V10
        if self.v10 { s } else { s != x.haut }
    }
    fn pose(&mut self, ext: &[bool]) {
        for _ in 0..80 {
            let (_, _, v, stable) = self.broches(ext);
            self.stable = stable;
            let mut q = self.q.clone();
            for x in self.m.iter().filter(|x| x.genre == Genre::Registre) {
                if self.v10 {
                    if self.ligne(0, &v) {
                        q.insert(x.b, false);
                    }
                } else if self.ra {
                    let c = self.ligne(x.aux, &v);
                    let avant = self.clk.insert(x.b, c).unwrap_or(true);
                    let monte = c && !avant;
                    match (self.ligne(x.aux + 1, &v), self.ligne(x.aux + 2, &v)) {
                        (true, false) => { q.insert(x.b, false); }
                        (false, true) => { q.insert(x.b, true); }
                        (false, false) if !monte => {}
                        _ => { q.insert(x.b, self.d(x, &v)); }
                    }
                }
            }
            if q == self.q {
                return;
            }
            self.q = q;
        }
        self.stable = false;
    }
    fn front(&mut self, ext: &[bool]) {
        let v = self.broches(ext).2;
        let sp = self.v10 && self.ligne(131, &v);
        let n: Vec<_> = self.m.iter().filter(|x| x.genre == Genre::Registre).map(|x| (x.b, sp || self.d(x, &v))).collect();
        self.q.extend(n);
        self.pose(ext);
    }
}

struct Hasard(u32);
impl Hasard {
    fn n(&mut self, k: usize) -> usize {
        self.0 = self.0.wrapping_mul(1103515245).wrapping_add(12345);
        (self.0 >> 16) as usize % k
    }
    fn expr(&mut self, noms: &[String], p: usize) -> String {
        if p == 0 {
            return format!("{}{}", ["", "", "non "][self.n(3)], noms[self.n(noms.len())]);
        }
        let (a, b) = (self.expr(noms, p - 1), self.expr(noms, p - 1));
        format!("({a} {} {b})", ["et", "ou", "oux", "et", "ou"][self.n(5)])
    }
    fn produit(&mut self, noms: &[String]) -> String {
        (0..1 + self.n(3)).map(|_| self.expr(noms, 0)).collect::<Vec<_>>().join(" et ")
    }
}

/// Texte au hasard. Chaque sortie ne relit que les entrées, les mémoires et les sorties écrites avant elle, pour ne pas osciller.
fn montage(h: &mut Hasard, f: &str) -> String {
    let p = logigal::puces::famille(f);
    let reg = f != "16V8" && f != "20V8" || h.n(2) == 0;
    let ra = p.horloge_propre();
    let mut t = format!("puce {f}\n");
    let libres: Vec<u8> = (1..p.n).filter(|b| p.sortie(*b).is_none() && *b != p.gnd && *b != p.clk && *b != p.oe && p.reservee(*b).is_none()).collect();
    let mut entrees = vec![];
    for b in libres {
        t += &format!("broche {b} = {}E{b}\n", ["", "/"][h.n(2)]);
        entrees.push(format!("E{b}"));
    }
    if ra || reg && p.oe > 0 {
        t += &format!("broche {} = {}OE\n", p.oe, ["", "/"][h.n(2)]);
    }
    let (mut noms, mut corps, mut cmd) = (entrees.clone(), String::new(), String::new());
    let mut regs = vec![];
    for (b, _) in p.termes {
        let s = format!("S{b}");
        match h.n(6) {
            0 => continue,
            1 => {
                t += &format!("broche {b} = {}{s}\n", ["", "/"][h.n(2)]);
                noms.push(s);
                continue;
            }
            _ => t += &format!("broche {b} = {}{s}\n", ["", "/"][h.n(2)]),
        }
        let mem = reg && h.n(2) == 0;
        let sig: Vec<String> = noms.clone().into_iter().chain(mem.then(|| s.clone())).collect();
        let prof = h.n(3);
        corps += &format!("{s} {} {}\n", if mem { ":=" } else { "=" }, h.expr(&sig, prof));
        if h.n(3) == 0 && !(mem && p.v8) {
            cmd += &format!("{s}.valide = {}\n", h.produit(&entrees));
        }
        if mem && ra {
            cmd += &format!("{s}.horloge = {}\n", h.expr(&entrees[..3], 0));
            for q in ["raz", "rau"] {
                if h.n(3) == 0 {
                    // jamais un signal d'horloge, sinon le résultat dépend de temps de passage que personne ne garantit
                    // et jamais les deux remises ensemble : la mémoire deviendrait transparente, avec le même défaut
                    cmd += &format!("{s}.{q} = {} et {}{}\n", h.produit(&entrees[4..]), if q == "raz" { "" } else { "non " }, entrees[3]);
                }
            }
        }
        if mem {
            regs.push(s.clone());
        }
        noms.push(s);
    }
    if f == "22V10" && !regs.is_empty() {
        for q in ["raz", "rau"] {
            if h.n(2) == 0 {
                cmd += &format!("{}.{q} = {}\n", regs.join(", "), h.produit(&entrees));
            }
        }
    }
    t + &corps + &cmd
}

fn compare(a: &Analyse, h: &mut Hasard, texte: &str) {
    let mut p = Puce::neuve(lit_jed(&logigal::jed::jed(a).unwrap()));
    let mut e = Etat::neuf(a);
    let oe = a.broche_oe();
    // broches sans nom : 1 pour la précharge de la 20RA10, 0 pour la validation, hasard pour le reste
    let mut ext: Vec<bool> = (0..30).map(|_| h.n(2) == 0).collect();
    if a.famille().horloge_propre() {
        ext[1] = true;
    }
    if oe > 0 {
        ext[oe as usize] = false;
    }
    let mut val: Vec<bool> = a.signaux.iter().map(|s| s.b == oe && s.bas).collect();
    let pose = |ext: &mut Vec<bool>, val: &[bool]| a.signaux.iter().zip(val).for_each(|(s, v)| ext[s.b as usize] = *v != s.bas);
    pose(&mut ext, &val);
    p.pose(&ext);
    for tour in 0..40 {
        // une mémoire rendue transparente (20RA10) peut osciller sur elle-même
        assert_eq!(e.vue.stable, p.stable, "{texte}");
        if !p.stable {
            return;
        }
        let (v, z, ..) = p.broches(&ext);
        for (i, s) in a.signaux.iter().enumerate() {
            let b = s.b as usize;
            if a.famille().sortie(s.b).is_some() {
                if s.sortie {
                    assert_eq!(e.vue.z[i], z[b], "tour {tour}, {} coupée ?\n{texte}", s.nom);
                } else {
                    assert!(z[b], "{} est une entrée, la puce ne doit pas la piloter\n{texte}", s.nom);
                }
            }
            assert_eq!(e.vue.v[i] != s.bas, v[b], "tour {tour}, {}\n{texte}", s.nom);
        }
        for (b, _) in a.famille().termes {
            if !a.signaux.iter().any(|s| s.b == *b) {
                assert!(z[*b as usize], "broche {b} libre mais pilotée\n{texte}");
            }
        }
        if a.horloge > 0 && h.n(3) == 0 {
            p.front(&ext);
            e.front(a);
        } else {
            let i = h.n(val.len());
            val[i] = !val[i];
            pose(&mut ext, &val);
            p.pose(&ext);
            e.impose(a, i, val[i]);
        }
    }
}

#[test]
fn le_jed_fait_ce_que_montre_la_simulation() {
    let mut h = Hasard(2026);
    let mut mem = Memoire::default();
    for f in ["16V8", "20V8", "22V10", "20RA10"] {
        let (mut bons, mut refus) = (0, BTreeMap::new());
        for _ in 0..500 {
            let t = montage(&mut h, f);
            let a = analyse(&t, &mut mem);
            if a.erreurs > 0 || a.sorties.is_empty() {
                a.diag.iter().take(1).for_each(|d| *refus.entry(d.msg.split('»').next_back().unwrap().to_string()).or_insert(0) += 1);
                continue;
            }
            compare(&a, &mut h, &t);
            bons += 1;
        }
        println!("{f} : {bons} montages, refusés {refus:?}");
        assert!(bons > 150, "{f} : {bons}");
    }
}

/// Le .jed relu en équations puis refabriqué doit donner une puce qui se comporte pareil, broche par broche.
fn memes_puces(a: &str, b: &str, h: &mut Hasard, texte: &str) {
    let (mut p, mut q) = (Puce::neuve(lit(a, false)), Puce::neuve(lit_jed(b)));
    let mut ext: Vec<bool> = (0..30).map(|_| h.n(2) == 0).collect();
    if p.ra {
        ext[1] = true;
    }
    if p.oe > 0 {
        ext[p.oe] = false;
    }
    // un premier passage relève les horloges de la 20RA10
    for tour in 0..80 {
        if tour > 0 {
            if h.n(3) == 0 && !p.ra {
                p.front(&ext);
                q.front(&ext);
            } else {
                let i = 2 + h.n(22);
                ext[i] = !ext[i];
            }
        }
        p.pose(&ext);
        q.pose(&ext);
        assert_eq!(p.stable, q.stable, "{texte}");
        if !p.stable {
            return;
        }
        let ((v, z, ..), (w, y, ..)) = (p.broches(&ext), q.broches(&ext));
        assert_eq!((v, z), (w, y), "tour {tour}\n{texte}");
    }
}

#[test]
fn un_jed_relu_redonne_la_meme_puce() {
    let mut h = Hasard(1789);
    let mut mem = Memoire::default();
    for f in ["16V8", "20V8", "22V10", "20RA10"] {
        let (mut bons, mut identiques) = (0, 0);
        for k in 0..500 {
            let t = montage(&mut h, f);
            let a = analyse(&t, &mut mem);
            if a.erreurs > 0 || a.sorties.is_empty() {
                continue;
            }
            let un = logigal::jed::jed(&a).unwrap();
            let relu = logigal::relecture::relit(&un, "essai", k % 2 == 0).unwrap_or_else(|e| panic!("{e}\n{t}"));
            let b = analyse(&relu, &mut mem);
            assert!(b.diag.is_empty(), "{:#?}\n{t}\n---\n{relu}", b.diag);
            let deux = logigal::jed::jed(&b).unwrap();
            memes_puces(&un, &deux, &mut h, &format!("{t}\n---\n{relu}"));
            bons += 1;
            identiques += (lit_jed(&un).f == lit_jed(&deux).f) as usize;
        }
        println!("{f} : {bons} relus, {identiques} fusible par fusible");
        assert!(bons > 150, "{f} : {bons}");
    }
}

/// Fichiers .jed venus d'ailleurs : LOGIGAL_JED=<dossier> cargo test -p logigal --test fusibles -- --ignored --nocapture
#[test]
#[ignore]
fn jed_d_un_autre_logiciel() {
    let (mut h, mut mem, mut n, mut bons) = (Hasard(1815), Memoire::default(), 0, 0);
    let mut dossiers = vec![std::path::PathBuf::from(std::env::var("LOGIGAL_JED").unwrap())];
    while let Some(d) = dossiers.pop() {
        for p in std::fs::read_dir(d).unwrap().map(|x| x.unwrap().path()) {
            if p.is_dir() {
                dossiers.push(p);
            } else if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("jed")) {
                n += 1;
                let brut = std::fs::read(&p).unwrap();
                let t: String = brut.iter().map(|b| *b as char).collect();
                let relu = match logigal::relecture::relit(&t, "essai", true) {
                    Ok(r) => r,
                    Err(e) => { println!("{} : {e}", p.display()); continue; }
                };
                let a = analyse(&relu, &mut mem);
                match logigal::jed::jed(&a) {
                    Err(_) => println!("{} : {:?}\n{relu}", p.display(), a.diag),
                    Ok(d) => { memes_puces(&t, &d, &mut h, &relu); bons += 1; }
                }
            }
        }
    }
    println!("{bons} sur {n}");
}
