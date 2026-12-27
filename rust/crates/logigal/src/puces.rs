//! Familles de GAL connues du langage : brochage, macrocellules et termes, d'après les fiches des fabricants.
use serde::Serialize;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Etat {
    /// GravéoCraft sait la programmer
    Vert,
    /// le TOP853 sait la programmer, le pilote reste à écrire
    Orange,
    /// hors de portée du TOP853
    Rouge,
}

/// Remise à zéro et à un des bascules.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Remise {
    Aucune,
    /// un seul terme pour toute la puce : zéro immédiat, un au front d'horloge
    Commune,
    /// un terme par sortie, tous deux immédiats
    ParSortie,
}

#[derive(Debug, Serialize)]
pub struct Famille {
    pub nom: &'static str,
    pub n: u8,
    pub vcc: u8,
    pub gnd: u8,
    /// broche d'horloge commune, 0 si chaque sortie a la sienne
    pub clk: u8,
    /// broche qui valide les sorties, 0 s'il n'y en a pas
    pub oe: u8,
    /// famille à modes simple, complexe et registre
    pub v8: bool,
    #[serde(skip)]
    pub milieu: &'static [u8],
    #[serde(skip)]
    pub bouts: &'static [u8],
    /// contact du ZIF en face de la broche 1, 0 si la puce ne va pas sur le TOP853
    pub zif: u8,
    /// (broche, termes) de chaque sortie
    pub termes: &'static [(u8, u8)],
    /// broches réservées par la puce
    pub pris: &'static [(u8, &'static str)],
    /// le .jed peut être fabriqué
    pub jed: bool,
    #[serde(skip)]
    pub remise: Remise,
    pub partage: bool,
}

impl Famille {
    pub fn sortie(&self, b: u8) -> Option<u8> {
        self.termes.iter().find(|t| t.0 == b).map(|t| t.1)
    }
    pub fn horloge_propre(&self) -> bool {
        self.nom == "20RA10"
    }
    pub fn reservee(&self, b: u8) -> Option<&'static str> {
        self.pris.iter().find(|p| p.0 == b).map(|p| p.1)
    }
    /// « 14 à 23 », avec les trous.
    pub fn plage(&self) -> String {
        let (a, b) = (self.termes[0].0, self.termes[self.termes.len() - 1].0);
        let trous: Vec<String> = (a..=b).filter(|x| self.sortie(*x).is_none()).map(|x| x.to_string()).collect();
        if trous.is_empty() { format!("{a} à {b}") } else { format!("{a} à {b} sauf {}", trous.join(", ")) }
    }
}

const V8: Famille = Famille { nom: "", n: 20, vcc: 20, gnd: 10, clk: 1, oe: 0, v8: false, milieu: &[], bouts: &[], zif: 0, termes: &[], pris: &[], jed: false, remise: Remise::Aucune, partage: false };
const N24: Famille = Famille { n: 24, vcc: 24, gnd: 12, ..V8 };

pub static FAMILLES: [Famille; 9] = [
    Famille { nom: "16V8", oe: 11, v8: true, milieu: &[15, 16], bouts: &[12, 19], zif: 11, jed: true, termes: &[(12, 8), (13, 8), (14, 8), (15, 8), (16, 8), (17, 8), (18, 8), (19, 8)], ..V8 },
    Famille { nom: "20V8", oe: 13, v8: true, milieu: &[18, 19], bouts: &[15, 22], zif: 9, jed: true, termes: &[(15, 8), (16, 8), (17, 8), (18, 8), (19, 8), (20, 8), (21, 8), (22, 8)], ..N24 },
    Famille { nom: "22V10", jed: true, remise: Remise::Commune, termes: &[(14, 8), (15, 10), (16, 12), (17, 14), (18, 16), (19, 16), (20, 14), (21, 12), (22, 10), (23, 8)], ..N24 },
    Famille { nom: "18V10", remise: Remise::Commune, termes: &[(9, 8), (11, 8), (12, 8), (13, 8), (14, 10), (15, 10), (16, 8), (17, 8), (18, 8), (19, 8)], ..V8 },
    Famille { nom: "20RA10", clk: 0, oe: 13, jed: true, remise: Remise::ParSortie, pris: &[(1, "/PL"), (13, "/OE")], termes: &[(14, 4), (15, 4), (16, 4), (17, 4), (18, 4), (19, 4), (20, 4), (21, 4), (22, 4), (23, 4)], ..N24 },
    Famille { nom: "20XV10", bouts: &[14, 23], termes: &[(14, 3), (15, 3), (16, 3), (17, 3), (18, 3), (19, 3), (20, 3), (21, 3), (22, 3), (23, 3)], ..N24 },
    Famille { nom: "24V10", n: 28, vcc: 7, gnd: 21, bouts: &[16, 26], termes: &[(16, 8), (17, 8), (18, 8), (19, 8), (20, 8), (22, 8), (23, 8), (24, 8), (25, 8), (26, 8)], ..V8 },
    Famille { nom: "26CV12", n: 28, vcc: 7, gnd: 21, remise: Remise::Commune, termes: &[(15, 8), (16, 8), (17, 8), (18, 8), (19, 10), (20, 12), (22, 12), (23, 10), (24, 8), (25, 8), (26, 8), (27, 8)], ..V8 },
    Famille { nom: "6001", clk: 13, pris: &[(13, "horloge")], partage: true, termes: &[(14, 64), (15, 64), (16, 64), (17, 64), (18, 64), (19, 64), (20, 64), (21, 64), (22, 64), (23, 64)], ..N24 },
];

#[derive(Debug, Clone, Copy, Serialize)]
pub struct Reference {
    pub nom: &'static str,
    pub f: &'static str,
    pub etat: Etat,
    pub marque: &'static str,
}

const GROUPES: &[(&str, Etat, &str, &[&str])] = {
    use Etat::*;
    const T: &str = "Lattice, National, SGS-Thomson";
    &[
        ("16V8", Vert, "Atmel", &["ATF16V8B"]),
        ("16V8", Orange, "Atmel", &["ATF16V8", "ATF16V8BL"]),
        ("16V8", Orange, T, &["GAL16V8", "GAL16V8A"]),
        ("16V8", Orange, "Lattice", &["GAL16V8B", "GAL16V8C", "GAL16V8D"]),
        ("16V8", Orange, "SGS-Thomson", &["GAL16V8S", "GAL16V8AS"]),
        ("16V8", Orange, "VLSI", &["VP16V8"]),
        ("20V8", Vert, "Lattice", &["GAL20V8B"]),
        ("20V8", Orange, "Atmel", &["ATF20V8", "ATF20V8B", "ATF20V8BL", "ATF20V8BQL"]),
        ("20V8", Orange, T, &["GAL20V8", "GAL20V8A"]),
        ("20V8", Orange, "SGS-Thomson", &["GAL20V8S", "GAL20V8AS"]),
        ("20V8", Orange, "VLSI", &["VP20V8"]),
        ("22V10", Rouge, "Atmel", &["ATF22V10B", "ATF22V10C"]),
        ("22V10", Rouge, "Lattice", &["GAL22V10", "GAL22V10B", "GAL22V10C", "GAL22V10D"]),
        ("18V10", Rouge, "Lattice", &["GAL18V10", "GAL18V10B"]),
        ("20RA10", Rouge, "Lattice", &["GAL20RA10", "GAL20RA10B"]),
        ("20XV10", Rouge, "Lattice", &["GAL20XV10", "GAL20XV10B"]),
        ("24V10", Rouge, "National", &["GAL24V10"]),
        ("26CV12", Rouge, "Lattice", &["GAL26CV12", "GAL26CV12B", "GAL26CV12C"]),
        ("6001", Rouge, "Lattice", &["GAL6001", "GAL6001B"]),
    ]
};

pub fn references() -> Vec<Reference> {
    GROUPES.iter().flat_map(|(f, etat, marque, noms)| noms.iter().map(move |nom| Reference { nom, f, etat: *etat, marque })).collect()
}

pub fn famille(nom: &str) -> &'static Famille {
    FAMILLES.iter().find(|f| f.nom == nom).expect("famille connue")
}

/// Nom exact, sinon première référence de la même famille (22V10, PALCE16V8...).
pub fn cherche(nom: &str) -> Option<Reference> {
    let u = nom.to_uppercase();
    let refs = references();
    if let Some(r) = refs.iter().find(|r| r.nom == u) {
        return Some(*r);
    }
    let reste = ["ATF", "GAL", "PALCE", "VP"].iter().find_map(|p| u.strip_prefix(p)).unwrap_or(&u);
    let f = FAMILLES.iter().find(|f| reste.strip_prefix(f.nom).is_some_and(|s| s.chars().all(|c| c.is_ascii_uppercase())))?;
    refs.iter().find(|r| r.f == f.nom).copied()
}
