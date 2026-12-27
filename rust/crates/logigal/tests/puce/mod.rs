//! GAL simulée depuis ses fusibles, écrite d'après les fiches des fabricants. Sert aussi aux essais de `top853-core`.
#![allow(dead_code)]
use std::collections::BTreeMap;
pub struct Jed {
    pub f: Vec<bool>,
}
pub fn lit_jed(t: &str) -> Jed {
    lit(t, true)
}
/// `sommes` : contrôle aussi les deux sommes, que tous les logiciels n'écrivent pas pareil.
pub fn lit(t: &str, sommes: bool) -> Jed {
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
pub enum Genre {
    Entree,
    Directe,
    Registre,
}
pub struct Macro {
    b: usize,
    genre: Genre,
    haut: bool,
    somme: std::ops::Range<usize>,
    /// ligne qui valide la sortie
    oe: Option<usize>,
    /// 20RA10 : première des lignes horloge, remise à 0, remise à 1
    aux: usize,
}
pub struct Puce {
    pub f: Vec<bool>,
    w: usize,
    cols: Vec<usize>,
    m: Vec<Macro>,
    pub ra: bool,
    v10: bool,
    pub oe: usize,
    q: BTreeMap<usize, bool>,
    clk: BTreeMap<usize, bool>,
    /// faux si le montage oscille
    pub stable: bool,
}
impl Puce {
    pub fn neuve(j: Jed) -> Puce {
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
    pub fn broches(&self, ext: &[bool]) -> (Vec<bool>, Vec<bool>, Vec<bool>, bool) {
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
    pub fn pose(&mut self, ext: &[bool]) {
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
    pub fn front(&mut self, ext: &[bool]) {
        let v = self.broches(ext).2;
        let sp = self.v10 && self.ligne(131, &v);
        let n: Vec<_> = self.m.iter().filter(|x| x.genre == Genre::Registre).map(|x| (x.b, sp || self.d(x, &v))).collect();
        self.q.extend(n);
        self.pose(ext);
    }
}

