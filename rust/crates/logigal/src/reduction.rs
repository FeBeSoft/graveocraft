//! Réduction des équations en sommes de produits.
//! Jusqu'à 12 signaux : tous les implicants premiers, puis plus petite couverture. Au-delà : agrandissement des produits contre le complément.
use crate::langage::E;
use std::collections::BTreeSet;

/// Nombre de signaux traités par la méthode exacte.
pub const EXACT: usize = 12;
/// Au-delà de ce nombre de produits intermédiaires, on renonce.
const PLAFOND: usize = 6000;

/// Un produit : (signal, niveau logique attendu).
pub type Produit = Vec<(usize, bool)>;

#[derive(Clone, Debug, Default)]
pub struct Reduite {
    pub direct: Vec<Produit>,
    pub inverse: Vec<Produit>,
}

/// Produit compact : `soin` = signaux présents, `val` = leur niveau.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, PartialOrd, Ord)]
struct Cube {
    soin: u64,
    val: u64,
}
impl Cube {
    const TOUT: Cube = Cube { soin: 0, val: 0 };
    fn et(self, o: Cube) -> Option<Cube> {
        ((self.val ^ o.val) & self.soin & o.soin == 0).then_some(Cube { soin: self.soin | o.soin, val: self.val | o.val })
    }
    /// `self` contient `o`
    fn contient(self, o: Cube) -> bool {
        self.soin & !o.soin == 0 && (self.val ^ o.val) & self.soin == 0
    }
}

pub fn support(e: &E, s: &mut BTreeSet<usize>) {
    match e {
        E::K(_) => {}
        E::V(i) => {
            s.insert(*i);
        }
        E::Non(a) => support(a, s),
        E::Et(a, b) | E::Ou(a, b) | E::Oux(a, b) => {
            support(a, s);
            support(b, s)
        }
        E::Dans { sig, .. } => s.extend(sig),
        E::Tab { sig, .. } => s.extend(sig),
    }
}

pub fn calcule(e: &E, env: &dyn Fn(usize) -> bool) -> bool {
    match e {
        E::K(v) => *v,
        E::V(i) => env(*i),
        E::Non(a) => !calcule(a, env),
        E::Et(a, b) => calcule(a, env) && calcule(b, env),
        E::Ou(a, b) => calcule(a, env) || calcule(b, env),
        E::Oux(a, b) => calcule(a, env) != calcule(b, env),
        E::Dans { sig, poids, lo, hi } => {
            let v: u64 = sig.iter().zip(poids).filter(|(s, _)| env(**s)).map(|(_, w)| w).sum();
            (*lo..=*hi).contains(&v)
        }
        E::Tab { sig, val } => val[rang(sig, env)] == b'1',
    }
}
fn rang(sig: &[usize], env: &dyn Fn(usize) -> bool) -> usize {
    sig.iter().fold(0, |k, s| k * 2 + env(*s) as usize)
}

/// Nombre de termes de l'équation développée telle qu'elle est écrite.
pub fn compte(e: &E, nie: bool) -> f64 {
    let c = compte;
    match e {
        E::K(v) => (*v != nie) as u8 as f64,
        E::V(_) => 1.,
        E::Non(a) => c(a, !nie),
        E::Et(a, b) if nie => c(a, true) + c(b, true),
        E::Et(a, b) => c(a, false) * c(b, false),
        E::Ou(a, b) if nie => c(a, true) * c(b, true),
        E::Ou(a, b) => c(a, false) + c(b, false),
        E::Oux(a, b) if nie => c(a, false) * c(b, false) + c(a, true) * c(b, true),
        E::Oux(a, b) => c(a, false) * c(b, true) + c(a, true) * c(b, false),
        E::Dans { sig, poids, lo, hi } => {
            let n = dans_plage(sig, poids, *lo, *hi, true).map(|(_, k)| k).sum::<f64>();
            if nie { 2f64.powi(sig.len() as i32) - n } else { n }
        }
        E::Tab { val, .. } => val.iter().filter(|x| (**x == b'1') != nie).count() as f64,
    }
}

/// Découpe une plage en produits. Rend aussi le nombre de cas couverts par chacun.
fn dans_plage(sig: &[usize], poids: &[u64], lo: u64, hi: u64, dedans: bool) -> impl Iterator<Item = (Vec<(usize, bool)>, f64)> {
    let mut o: Vec<(u64, usize)> = poids.iter().copied().zip(sig.iter().copied()).collect();
    o.sort_unstable_by(|a, b| b.cmp(a));
    fn va(o: &[(u64, usize)], base: u64, lo: u64, hi: u64, dedans: bool, pre: &mut Vec<(usize, bool)>, out: &mut Vec<(Vec<(usize, bool)>, f64)>) {
        let max = base + o.iter().map(|x| x.0).sum::<u64>();
        let plein = base >= lo && max <= hi;
        if plein || max < lo || base > hi {
            if plein == dedans {
                out.push((pre.clone(), 2f64.powi(o.len() as i32)));
            }
            return;
        }
        // plage à cheval : il reste forcément un bit
        for v in [false, true] {
            pre.push((o[0].1, v));
            va(&o[1..], base + if v { o[0].0 } else { 0 }, lo, hi, dedans, pre, out);
            pre.pop();
        }
    }
    let mut out = vec![];
    va(&o, 0, lo, hi, dedans, &mut vec![], &mut out);
    out.into_iter()
}

/// `None` : équation trop compliquée.
pub fn reduit(e: &E) -> Option<Reduite> {
    let mut s = BTreeSet::new();
    support(e, &mut s);
    let vars: Vec<usize> = s.into_iter().collect();
    if vars.len() > 60 {
        return None;
    }
    let pos = |i: usize| vars.binary_search(&i).unwrap();
    let (a, b) = if vars.len() <= EXACT {
        let n = vars.len();
        let (mut on, mut dc) = (vec![false; 1 << n], vec![false; 1 << n]);
        for m in 0..1usize << n {
            let env = |i: usize| m >> pos(i) & 1 == 1;
            on[m] = calcule(e, &env);
            if let E::Tab { sig, val } = e {
                dc[m] = val[rang(sig, &env)] == b'-';
            }
        }
        let off: Vec<bool> = on.iter().zip(&dc).map(|(v, d)| !v && !d).collect();
        (couvre(n, &on, &dc), couvre(n, &off, &dc))
    } else {
        match (developpe(e, false, &pos), developpe(e, true, &pos)) {
            (Some(on), Some(off)) => (agrandit(&on, &off, vars.len()), agrandit(&off, &on, vars.len())),
            // un seul sens abordable : on le garde tel qu'il est écrit, et l'autre ne sera jamais le plus court
            (Some(on), None) => { let trop = vec![Cube::TOUT; on.len() + PLAFOND]; (on, trop) }
            (None, Some(off)) => { let trop = vec![Cube::TOUT; off.len() + PLAFOND]; (trop, off) }
            _ => return None,
        }
    };
    let rend = |l: Vec<Cube>| l.into_iter().map(|c| (0..vars.len()).filter(|i| c.soin >> i & 1 == 1).map(|i| (vars[i], c.val >> i & 1 == 1)).collect()).collect();
    Some(Reduite { direct: rend(a), inverse: rend(b) })
}

/* ---------- méthode exacte ---------- */

fn couvre(n: usize, on: &[bool], dc: &[bool]) -> Vec<Cube> {
    let mint: Vec<u64> = (0..on.len()).filter(|m| on[*m] && !dc[*m]).map(|m| m as u64).collect();
    if mint.is_empty() {
        return vec![];
    }
    // ok[c] : le cube c (chiffres en base 3, 2 = signal absent) ne touche que des cas permis
    let p3: Vec<usize> = (0..=n).map(|i| 3usize.pow(i as u32)).collect();
    let mut ok = vec![false; p3[n]];
    let mut ch = vec![0u8; n];
    let mut prem = vec![];
    for c in 0..p3[n] {
        chiffres(c, &mut ch);
        ok[c] = match ch.iter().rposition(|v| *v == 2) {
            Some(d) => ok[c - 2 * p3[d]] && ok[c - p3[d]],
            None => {
                let m = ch.iter().enumerate().fold(0, |m, (i, v)| m | (*v as usize) << i);
                on[m] || dc[m]
            }
        };
    }
    for c in 0..p3[n] {
        if ok[c] {
            chiffres(c, &mut ch);
            if !(0..n).any(|i| ch[i] < 2 && ok[c + (2 - ch[i] as usize) * p3[i]]) {
                prem.push(ch.iter().enumerate().fold(Cube::TOUT, |q, (i, v)| if *v < 2 { Cube { soin: q.soin | 1 << i, val: q.val | (*v as u64) << i } } else { q }));
            }
        }
    }
    let tout = (1u64 << n) - 1;
    let mut table: Vec<Vec<usize>> = mint.iter().map(|m| (0..prem.len()).filter(|i| prem[*i].contient(Cube { soin: tout, val: *m })).collect()).collect();
    table.sort_unstable();
    table.dedup();
    // une ligne qui contient une autre ligne est satisfaite d'office
    if table.len() <= 1500 {
        table.sort_unstable_by_key(|l| l.len());
        let mut garde: Vec<Vec<usize>> = vec![];
        for l in table {
            if !garde.iter().any(|g| g.iter().all(|x| l.binary_search(x).is_ok())) {
                garde.push(l);
            }
        }
        table = garde;
    }
    let cout = |i: usize| 1000 + prem[i].soin.count_ones();
    let mut pris: Vec<usize> = vec![];
    while let Some(c) = table.iter().find(|l| l.len() == 1).map(|l| l[0]) {
        pris.push(c);
        table.retain(|l| !l.contains(&c));
    }
    let mut best = pris.clone();
    let mut reste = table.clone();
    while !reste.is_empty() {
        let mut vu = vec![0u32; prem.len()];
        reste.iter().flatten().for_each(|i| vu[*i] += 100);
        let b = (0..prem.len()).filter(|i| vu[*i] > 0).max_by_key(|i| vu[*i] - prem[*i].soin.count_ones()).unwrap();
        best.push(b);
        reste.retain(|l| !l.contains(&b));
    }
    let mut budget = 20000;
    cherche(&table, &mut pris, &mut best, &cout, &mut budget);
    best.into_iter().map(|i| prem[i]).collect()
}
fn chiffres(mut c: usize, ch: &mut [u8]) {
    for x in ch {
        *x = (c % 3) as u8;
        c /= 3;
    }
}
fn cherche(reste: &[Vec<usize>], pris: &mut Vec<usize>, best: &mut Vec<usize>, cout: &dyn Fn(usize) -> u32, budget: &mut i32) {
    *budget -= 1;
    if *budget < 0 {
        return;
    }
    let total = |l: &[usize]| l.iter().map(|i| cout(*i)).sum::<u32>();
    let Some(l) = reste.iter().min_by_key(|l| l.len()) else {
        if total(pris) < total(best) {
            *best = pris.clone();
        }
        return;
    };
    if pris.len() + 1 > best.len() {
        return;
    }
    let mut choix = l.clone();
    choix.sort_by_key(|i| cout(*i));
    for c in choix {
        let r: Vec<Vec<usize>> = reste.iter().filter(|l| !l.contains(&c)).cloned().collect();
        pris.push(c);
        cherche(&r, pris, best, cout, budget);
        pris.pop();
    }
}

/* ---------- beaucoup de signaux ---------- */

fn absorbe(mut l: Vec<Cube>) -> Vec<Cube> {
    l.sort_unstable_by_key(|c| (c.soin.count_ones(), *c));
    l.dedup();
    let mut g: Vec<Cube> = vec![];
    for c in l {
        if !g.iter().any(|x| x.contient(c)) {
            g.push(c);
        }
    }
    g
}
fn developpe(e: &E, nie: bool, pos: &dyn Fn(usize) -> usize) -> Option<Vec<Cube>> {
    let ou = |mut a: Vec<Cube>, b: Vec<Cube>| {
        a.extend(b);
        let l = absorbe(a);
        (l.len() <= PLAFOND).then_some(l)
    };
    let et = |a: Vec<Cube>, b: Vec<Cube>| {
        if a.len() * b.len() > PLAFOND * 20 {
            return None;
        }
        let l = absorbe(a.iter().flat_map(|x| b.iter().filter_map(|y| x.et(*y))).collect());
        (l.len() <= PLAFOND).then_some(l)
    };
    let d = |x: &E, n: bool| developpe(x, n, pos);
    let un = |i: usize, v: bool| Cube { soin: 1 << pos(i), val: (v as u64) << pos(i) };
    let cube = |p: &[(usize, bool)]| p.iter().fold(Cube::TOUT, |c, (i, v)| c.et(un(*i, *v)).unwrap());
    match e {
        E::K(v) => Some(if *v != nie { vec![Cube::TOUT] } else { vec![] }),
        E::V(i) => Some(vec![un(*i, !nie)]),
        E::Non(a) => d(a, !nie),
        E::Et(a, b) if nie => ou(d(a, true)?, d(b, true)?),
        E::Et(a, b) => et(d(a, false)?, d(b, false)?),
        E::Ou(a, b) if nie => et(d(a, true)?, d(b, true)?),
        E::Ou(a, b) => ou(d(a, false)?, d(b, false)?),
        E::Oux(a, b) => ou(et(d(a, false)?, d(b, !nie)?)?, et(d(a, true)?, d(b, nie)?)?),
        E::Dans { sig, poids, lo, hi } => Some(dans_plage(sig, poids, *lo, *hi, !nie).map(|(p, _)| cube(&p)).collect()),
        E::Tab { sig, val } => {
            let n = sig.len();
            Some((0..val.len()).filter(|k| (val[*k] == b'1') != nie).map(|k| cube(&sig.iter().enumerate().map(|(i, s)| (*s, k >> (n - 1 - i) & 1 == 1)).collect::<Vec<_>>())).collect())
        }
    }
}
/// Retire de chaque produit tout ce qui peut l'être sans toucher `off`, puis enlève les produits devenus inutiles.
fn agrandit(on: &[Cube], off: &[Cube], n: usize) -> Vec<Cube> {
    let passe = |ordre: &[usize]| {
        let l = on.iter().map(|c| {
            let mut c = *c;
            for i in ordre {
                let b = 1u64 << i;
                if c.soin & b != 0 {
                    let x = Cube { soin: c.soin & !b, val: c.val & !b };
                    if !off.iter().any(|o| o.et(x).is_some()) {
                        c = x;
                    }
                }
            }
            c
        });
        let mut l = absorbe(l.collect());
        let mut i = l.len();
        while i > 0 {
            i -= 1;
            let c = l.remove(i);
            if !couvert(&l, c) {
                l.insert(i, c);
            }
        }
        l
    };
    let av: Vec<usize> = (0..n).collect();
    let ar: Vec<usize> = (0..n).rev().collect();
    let (a, b) = (passe(&av), passe(&ar));
    if b.len() < a.len() { b } else { a }
}
/// Le produit `c` est-il entièrement couvert par la liste ?
fn couvert(l: &[Cube], c: Cube) -> bool {
    let l: Vec<Cube> = l.iter().filter(|x| x.et(c).is_some()).copied().collect();
    if l.iter().any(|x| x.contient(c)) {
        return true;
    }
    let Some(b) = l.iter().map(|x| x.soin & !c.soin).find(|m| *m != 0).map(|m| m.isolate_lowest_one()) else { return false };
    couvert(&l, Cube { soin: c.soin | b, val: c.val }) && couvert(&l, Cube { soin: c.soin | b, val: c.val | b })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn vaut(l: &[Produit], m: u64) -> bool {
        l.iter().any(|p| p.iter().all(|(i, v)| (m >> i & 1 == 1) == *v))
    }
    fn alea(g: &mut u32, n: usize, p: u32) -> E {
        let mut h = |k: u32| {
            *g = g.wrapping_mul(1103515245).wrapping_add(12345);
            (*g >> 16) % k
        };
        if p == 0 {
            let v = E::V(h(n as u32) as usize);
            return if h(3) == 0 { E::Non(Box::new(v)) } else { v };
        }
        let k = h(5);
        let (a, b) = (Box::new(alea(g, n, p - 1)), Box::new(alea(g, n, p - 1)));
        match k { 0 | 1 => E::Et(a, b), 2 | 3 => E::Ou(a, b), _ => E::Oux(a, b) }
    }
    #[test]
    fn les_deux_methodes_gardent_la_fonction() {
        let (mut g, mut exact, mut grand) = (7, 0, 0);
        for t in 0..600 {
            let e = alea(&mut g, 8, 1 + t % 4);
            let r = reduit(&e).unwrap();
            let pos = |i| i;
            let (on, off) = (developpe(&e, false, &pos).unwrap(), developpe(&e, true, &pos).unwrap());
            let q = agrandit(&on, &off, 8);
            for m in 0..256u64 {
                let v = calcule(&e, &|i| m >> i & 1 == 1);
                assert_eq!(vaut(&r.direct, m), v);
                assert_eq!(vaut(&r.inverse, m), !v);
                assert_eq!(q.iter().any(|c| c.contient(Cube { soin: 255, val: m })), v);
            }
            exact += r.direct.len();
            grand += q.len();
            assert!(r.direct.len() <= q.len(), "l'exacte ne peut pas faire plus long");
        }
        assert!(grand * 100 <= exact * 115, "{grand} contre {exact}");
    }
    #[test]
    fn seize_adresses() {
        // A15..A0 dans 0x8000..0x9FFF : trois signaux suffisent
        let sig: Vec<usize> = (0..16).collect();
        let e = E::Dans { poids: sig.iter().map(|i| 1 << (15 - i)).collect(), sig, lo: 0x8000, hi: 0x9FFF };
        let r = reduit(&e).unwrap();
        assert_eq!(r.direct, vec![vec![(0, true), (1, false), (2, false)]]);
        assert_eq!(compte(&e, false), 8192.);
    }
}
