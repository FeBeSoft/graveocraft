//! Le .jed relu fusible par fusible, par un simulateur écrit d'après les fiches des fabricants et sans rien reprendre du reste,
//! doit se comporter comme la simulation montrée à l'écran. Montages tirés au hasard sur les quatre familles.
use logigal::langage::{analyse, Analyse, Memoire};
use logigal::simulation::Etat;
use std::collections::BTreeMap;

mod puce;
use puce::{lit, lit_jed, Puce};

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
