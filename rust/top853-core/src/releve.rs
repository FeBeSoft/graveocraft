//! Relevé d'une ATF16V8B sans mémoires, uniquement par ses broches : quelles sont les sorties, de quoi dépendent-elles,
//! quand sont-elles coupées. La GAL travaille sous 5 V comme sur une carte, jamais de tension de programmation :
//! son contenu ne peut pas changer, et la protection en lecture n'est ni lue ni touchée.
//! Commandes essayées sur une vraie puce le 27/12/2026 (17 120 mesures en 2,6 s).

use crate::session::{check_power, powered, prepare, Socket};
use crate::{Error, Result, Top853, PIN_HIGH, PIN_LOW, READ_BUFFER};
use std::collections::{BTreeMap, HashMap};

/// Niveaux par broche de la GAL : bit = numéro de broche.
type Broches = u32;
/// Broches qui ne peuvent être que des entrées : 1 à 9 et 11.
const ENTREES: Broches = 0b1011_1111_1110;
/// Broches 12 à 19.
const MIXTES: Broches = 0xff << 12;

/// Une situation à essayer. Les broches hors de `force` sont relâchées et tirées faiblement vers le niveau `tire`.
#[derive(Clone, Copy, Debug)]
struct Vecteur {
    val: Broches,
    force: Broches,
    tire: bool,
}
/// Numéros des broches d'un ensemble.
pub fn numeros(m: u32) -> Vec<u8> {
    (0..32).filter(|b| m >> b & 1 == 1).collect()
}
/// Répartit les bits de `k` sur les broches de `l`.
fn etale(k: usize, l: &[u8]) -> Broches {
    l.iter().enumerate().fold(0, |m, (i, b)| m | ((k >> i & 1) as Broches) << b)
}

/// Une sortie : broches dont elle dépend et valeurs connues ; pareil pour sa validation (vide : toujours ouverte).
#[derive(Debug, Clone)]
struct Sortie {
    broche: u8,
    vars: Broches,
    table: HashMap<Broches, bool>,
    vars_valide: Broches,
    valide: HashMap<Broches, bool>,
}
#[derive(Debug)]
pub struct Releve {
    sorties: Vec<Sortie>,
    /// broches 12 à 19 qui servent d'entrée
    pub entrees: u32,
    /// broches 12 à 19 sans effet visible : libres, ou sorties toujours à 1
    pub libres: u32,
    pub mesures: usize,
}

/// Garde seulement les broches qui comptent. `None` : la valeur ne dépend pas que de ces broches.
fn apprend(ech: &[(Broches, bool)], mut vars: Broches) -> Option<(Broches, HashMap<Broches, bool>)> {
    let table = |vars: Broches| {
        let mut t = HashMap::new();
        ech.iter().all(|(m, v)| *t.entry(m & vars).or_insert(*v) == *v).then_some(t)
    };
    let mut t = table(vars)?;
    // les broches 12 à 19 d'abord : une équation écrite avec les vraies entrées est plus simple à relire
    for b in numeros(vars).into_iter().rev() {
        if let Some(x) = table(vars & !(1 << b)) {
            vars &= !(1 << b);
            t = x;
        }
    }
    Some((vars, t))
}

struct Hasard(u64);
impl Hasard {
    fn broches(&mut self) -> Broches {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 20) as Broches & (ENTREES | MIXTES)
    }
}
/// Essais au hasard pour décider si une broche est une sortie ou une entrée.
const TIRAGES: usize = 4000;

/// 32 mesures de 2 octets remplissent le tampon du programmateur ; 64 tampons font une réponse complète.
const PAR_TAMPON: usize = 32;
const PAR_ENVOI: usize = 64 * PAR_TAMPON;
/// Broche de la GAL + 10 = broche du support.
const SUPPORT: Socket = Socket { pins: 20, pin1: 11, nc: &[] };
const VCC: u8 = 30;
const RELACHE: u8 = 0x1a;
const PILOTE: u8 = 0x1b;

fn zif(m: Broches) -> impl Iterator<Item = u8> {
    numeros(m).into_iter().map(|p| p + 10)
}
fn ordre(code: u8, m: Broches) -> Vec<u8> {
    zif(m).flat_map(|p| [0x0e, code, p, 0]).collect()
}
/// Les trois ports du programmateur pour les niveaux voulus ; VCC reste à 1.
fn ports(niveaux: Broches) -> [u8; 6] {
    let z = u64::from(niveaux) << 10 | 1 << VCC;
    let o = |de: u8| (0..8).fold(0u8, |o, i| o | ((z >> (de + i) & 1) as u8) << i);
    // ZIF 17 à 25 sans la 20
    [0x11, o(9), 0x12, (o(17) & 7) | (o(21) & 0x1f) << 3, 0x13, o(26)]
}

/// La GAL sous tension dans le support.
struct Banc<'a> {
    dev: &'a mut Top853,
    progress: &'a mut dyn FnMut(f32),
    /// broches 12 à 19 actuellement imposées
    force: Broches,
    mesures: usize,
    /// jauge : le reste à parcourir correspond aux mesures encore prévues
    fait: f32,
    reste: usize,
}
impl Banc<'_> {
    fn prevoit(&mut self, mesures: usize) {
        self.reste = mesures;
    }
    /// Joue les vecteurs dans l'ordre et rend les niveaux lus.
    fn joue(&mut self, l: &[Vecteur]) -> Result<Vec<Broches>> {
        let mut out = Vec::with_capacity(l.len());
        for part in l.chunks(PAR_ENVOI) {
            self.dev.check_cancel()?;
            let mut c = vec![];
            for t in part.chunks(PAR_TAMPON) {
                for v in t {
                    let f = v.force & MIXTES;
                    let niveaux = v.val & v.force | if v.tire { !v.force } else { 0 } & (ENTREES | MIXTES);
                    // relâcher d'abord, poser les niveaux, imposer en dernier
                    c.extend(ordre(RELACHE, self.force & !f));
                    c.extend(ports(niveaux));
                    c.extend(ordre(PILOTE, f & !self.force));
                    self.force = f;
                    // un tirage est lent : quelques commandes neutres avant de lire
                    c.extend([0; 4]);
                    c.extend([0x0b, 0x18, 0x0b, 0x19]);
                }
                c.push(READ_BUFFER);
            }
            let r = self.dev.transaction(&c, part.len().div_ceil(PAR_TAMPON), "relevé", 20_000, false)?;
            for (t, m) in part.chunks(PAR_TAMPON).zip(r.chunks(64)) {
                // ZIF 17 à 32 : broches 7 à 22
                out.extend((0..t.len()).map(|i| (Broches::from(m[2 * i]) | Broches::from(m[2 * i + 1]) << 8) << 7 & (ENTREES | MIXTES)));
            }
            self.mesures += part.len();
            self.fait += (0.99 - self.fait) * part.len() as f32 / self.reste.max(part.len()) as f32;
            self.reste = self.reste.saturating_sub(part.len());
            (self.progress)(self.fait);
        }
        Ok(out)
    }
}

/// Contacts contrôlés, entrées à 0, sorties relâchées, puis 5 V.
fn up(dev: &mut Top853) -> Result<()> {
    // une broche sans contact donnerait des équations fausses : contrôle toujours fait, même s'il est coupé dans les réglages
    let controle = std::mem::replace(&mut dev.contact_check, true);
    let r = prepare(dev, 0, Some(&SUPPORT), true);
    dev.contact_check = controle;
    r?;
    // une opération précédente a pu laisser des broches relâchées
    let mut c: Vec<u8> = zif(ENTREES).flat_map(|p| [PIN_LOW, p]).chain([PIN_HIGH, VCC]).collect();
    c.extend(ordre(PILOTE, ENTREES));
    c.extend(ordre(RELACHE, MIXTES));
    dev.stream(&c, "entrées à 0, sorties relâchées")?;
    dev.raw(&format!("0e15{VCC:02x}00"), "VCC")?;
    dev.raw("1b1b1a", "")?;
    check_power(dev)
}
fn down(dev: &mut Top853) -> Result<()> {
    dev.raw("0e150000", "VCC coupé")?;
    // tout à 0, puis les sorties reprennent leur état de départ
    let mut c: Vec<u8> = zif(ENTREES | MIXTES).chain([VCC]).flat_map(|p| [PIN_LOW, p]).collect();
    c.extend(ordre(PILOTE, MIXTES));
    dev.stream(&c, "broches à 0")
}

/// Relève la GAL en place dans le support.
pub fn analyse(dev: &mut Top853, mut progress: impl FnMut(f32)) -> Result<Releve> {
    let x = powered(dev, up, |dev| cherche(Banc { dev, progress: &mut progress, force: 0, mesures: 0, fait: 0.0, reste: 0 }), down)?;
    progress(1.0);
    Ok(x)
}

fn cherche(mut b: Banc) -> Result<Releve> {
    let mut h = Hasard(0x2026_1227_1804_0853);
    let dix = numeros(ENTREES);

    // les 1 024 combinaisons des entrées, deux fois
    b.prevoit(60_000);
    // broches 12 à 19 relâchées : celle qui passe à 0 est pilotée par la GAL
    let v = |k: usize| Vecteur { val: etale(k, &dix), force: ENTREES, tire: true };
    let un = b.joue(&(0..1024).map(v).collect::<Vec<_>>())?;
    let ordre: Vec<usize> = (0..1024usize).rev().map(|k| k ^ k >> 1).collect();
    let deux = b.joue(&ordre.iter().map(|k| v(*k)).collect::<Vec<_>>())?;
    if ordre.iter().zip(&deux).any(|(k, r)| (r ^ un[*k]) & MIXTES != 0) {
        return Err(Error::Other("la même combinaison ne donne pas toujours le même résultat : cette GAL contient sans doute des mémoires (compteur, registre), GravéoCraft ne sait pas encore les relever".into()));
    }
    let mut sorties = un.iter().fold(0, |s, r| s | !r & MIXTES);

    // rôle des broches 12 à 19
    b.prevoit(3 * TIRAGES * numeros(MIXTES & !sorties).len() + 4 * 1024);
    loop {
        let avant = sorties;
        for p in numeros(MIXTES & !avant) {
            let force = ENTREES | MIXTES & !sorties & !(1 << p);
            let l: Vec<Vecteur> = (0..TIRAGES).map(|_| Vecteur { val: h.broches(), force, tire: true }).collect();
            sorties |= b.joue(&l)?.iter().fold(0, |s, r| s | !r & MIXTES & !force);
        }
        if sorties == avant {
            break;
        }
    }
    if sorties == 0 {
        return Err(Error::Other("aucune sortie ne bouge : GAL vierge, ou sorties toujours à 1".into()));
    }
    let candidates = MIXTES & !sorties;
    let force = ENTREES | candidates;
    let mut utiles = 0;
    for p in numeros(candidates) {
        let l: Vec<Vecteur> = (0..TIRAGES).flat_map(|_| { let val = h.broches(); [val, val ^ 1 << p] }).map(|val| Vecteur { val, force, tire: true }).collect();
        if b.joue(&l)?.chunks(2).any(|c| (c[0] ^ c[1]) & sorties != 0) {
            utiles |= 1 << p;
        }
    }

    let entrees = ENTREES | utiles;
    let l = numeros(entrees);
    let tous: Vec<Broches> = (0..1usize << l.len()).map(|k| etale(k, &l)).collect();
    b.prevoit(3 * tous.len());
    // une sortie coupée suit le tirage
    let haut = b.joue(&tous.iter().map(|val| Vecteur { val: *val, force, tire: true }).collect::<Vec<_>>())?;
    let bas = b.joue(&tous.iter().map(|val| Vecteur { val: *val, force, tire: false }).collect::<Vec<_>>())?;
    let parfois = haut.iter().zip(&bas).fold(0, |s, (x, y)| s | (x ^ y) & sorties);
    b.prevoit((1 + 2 * numeros(parfois).len()) * tous.len());
    let mut coupees = vec![0; tous.len()];
    let mut valide: BTreeMap<u8, Vec<(Broches, bool)>> = BTreeMap::new();
    for p in numeros(parfois) {
        // une par une, les autres tenues à 1 : sinon une broche coupée en fait bouger une autre
        let f = force | parfois & !(1 << p);
        let pose = |tire: bool| tous.iter().map(|val| Vecteur { val: val | parfois, force: f, tire }).collect::<Vec<_>>();
        let (x, y) = (b.joue(&pose(true))?, b.joue(&pose(false))?);
        for (i, val) in tous.iter().enumerate() {
            let z = (x[i] ^ y[i]) >> p & 1 == 1;
            coupees[i] |= (z as Broches) << p;
            valide.entry(p).or_default().push((*val, !z));
        }
    }
    // une sortie coupée redevient une entrée : on lui impose les deux niveaux
    let mut situations = vec![];
    for (val, z) in tous.iter().zip(&coupees) {
        let zl = numeros(*z);
        situations.extend((0..1usize << zl.len()).map(|c| (*z, Vecteur { val: val | etale(c, &zl), force: force | z, tire: true })));
    }
    b.prevoit(situations.len());
    let lus = b.joue(&situations.iter().map(|x| x.1).collect::<Vec<_>>())?;

    let mut out = vec![];
    for p in numeros(sorties) {
        let e: Vec<(Broches, bool)> = situations.iter().zip(&lus).filter(|(s, _)| s.0 >> p & 1 == 0)
            .map(|((_, v), r)| (v.val & v.force | r & !v.force, r >> p & 1 == 1)).collect();
        let instable = || Error::Other(format!("la broche {p} ne donne pas toujours le même résultat : contact douteux, ou montage qui se mémorise lui-même"));
        let (vars, table) = apprend(&e, entrees | parfois & !(1 << p)).ok_or_else(instable)?;
        let toujours = vec![(0, true)];
        let (vars_valide, val) = apprend(valide.get(&p).unwrap_or(&toujours), entrees).ok_or_else(instable)?;
        out.push(Sortie { broche: p, vars, table, vars_valide, valide: val });
    }
    Ok(Releve { sorties: out, entrees: utiles, libres: candidates & !utiles, mesures: b.mesures })
}

impl Releve {
    /// Broches des sorties trouvées.
    pub fn sorties(&self) -> Vec<u8> {
        self.sorties.iter().map(|s| s.broche).collect()
    }
    /// Texte LogiGAL : une table par sortie, broches nommées P2, P19...
    pub fn lgl(&self) -> Result<String> {
        let mut t = String::from("puce ATF16V8B\n\n");
        let noms = self.sorties.iter().fold(0, |m, s| m | s.vars | s.vars_valide | 1 << s.broche);
        for p in numeros(noms) {
            t += &format!("broche {p} = P{p}\n");
        }
        for s in &self.sorties {
            let l = numeros(s.vars);
            if l.len() > 12 {
                return Err(Error::Other(format!("la broche {} dépend de {} autres broches, LogiGAL en accepte 12 par table", s.broche, l.len())));
            }
            if l.is_empty() {
                t += &format!("\nP{} = {}\n", s.broche, s.table.values().any(|v| *v) as u8);
                continue;
            }
            t += &format!("\ntable {} -> P{}\n", l.iter().map(|p| format!("P{p}")).collect::<Vec<_>>().join(", "), s.broche);
            for k in 0..1usize << l.len() {
                let m = l.iter().rev().enumerate().fold(0, |m, (i, p)| m | ((k >> i & 1) as Broches) << p);
                t += &format!("  {k} -> {}\n", match s.table.get(&m) { Some(true) => "1", Some(false) => "0", None => "-" });
            }
        }
        for s in self.sorties.iter().filter(|s| s.vars_valide != 0) {
            let ouvre: Vec<Broches> = s.valide.iter().filter(|x| *x.1).map(|x| *x.0).collect();
            let [m] = ouvre[..] else {
                return Err(Error::Other(format!("la validation de la broche {} ne tient pas en un seul produit", s.broche)));
            };
            t += &format!("\nP{}.valide = {}\n", s.broche, numeros(s.vars_valide).iter().map(|p| format!("{}P{p}", if m >> p & 1 == 1 { "" } else { "non " })).collect::<Vec<_>>().join(" et "));
        }
        Ok(t)
    }
}
