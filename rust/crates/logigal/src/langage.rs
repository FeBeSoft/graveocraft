//! Lecture d'un texte LogiGAL. L'analyse va toujours au bout du texte et rend toutes les fautes d'un coup.
use crate::puces::{self, Famille, Reference, Remise};
use crate::reduction::{self, Produit};
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};

/// Entrées d'une table de vérité, au plus.
const TABLE_MAX: usize = 12;
/// Broches d'une machine à états, au plus.
const MACHINE_MAX: usize = 6;

/// Équation dont les noms sont déjà remplacés par le numéro du signal.
#[derive(Clone, Debug, PartialEq)]
pub enum E {
    K(bool),
    V(usize),
    Non(Box<E>),
    Et(Box<E>, Box<E>),
    Ou(Box<E>, Box<E>),
    Oux(Box<E>, Box<E>),
    Dans { sig: Vec<usize>, poids: Vec<u64>, lo: u64, hi: u64 },
    /// une valeur par cas : `0`, `1` ou `-`
    Tab { sig: Vec<usize>, val: Vec<u8> },
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Gravite {
    Erreur,
    Avis,
}

#[derive(Clone, Debug, Serialize)]
pub struct Diag {
    pub grave: Gravite,
    /// ligne et colonne à partir de 0, colonne et longueur en unités UTF-16 comme dans l'éditeur
    pub l: usize,
    pub c: usize,
    pub n: usize,
    pub msg: String,
    pub aide: String,
}

/// Une broche nommée.
#[derive(Clone, Debug, Serialize)]
pub struct Signal {
    pub nom: String,
    pub b: u8,
    /// écrite avec une barre : active à 0
    pub bas: bool,
    pub vu: bool,
    /// porte une équation
    pub sortie: bool,
    #[serde(skip)]
    j: Place,
}

#[derive(Clone, Debug, Serialize)]
pub struct Groupe {
    pub nom: String,
    pub sig: Vec<usize>,
    pub poids: Vec<u64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct EtatNomme {
    pub nom: String,
    pub code: u64,
    #[serde(skip)]
    j: Place,
}
/// Machine à états : un groupe de sorties à mémoire dont chaque valeur utile porte un nom.
#[derive(Clone, Debug, Serialize)]
pub struct Machine {
    pub nom: String,
    pub sig: Vec<usize>,
    pub poids: Vec<u64>,
    pub etats: Vec<EtatNomme>,
    /// états où mène au moins un passage
    #[serde(skip)]
    atteints: BTreeSet<u64>,
}
impl Machine {
    fn vaut(&self, code: u64) -> E {
        if self.sig.is_empty() { E::K(false) } else { E::Dans { sig: self.sig.clone(), poids: self.poids.clone(), lo: code, hi: code } }
    }
}

/// Commande d'une sortie : un seul produit, qui agit quand il est vrai.
#[derive(Clone, Debug)]
pub struct Commande {
    pub e: E,
    pub produit: Option<Produit>,
    j: Place,
}

#[derive(Clone, Debug, Serialize)]
pub struct Sortie {
    pub s: usize,
    pub nom: String,
    pub b: u8,
    pub reg: bool,
    pub max: u8,
    pub ecrits: f64,
    pub termes: Vec<Produit>,
    pub inverse: bool,
    /// équation fautive ou impossible à réduire
    pub rate: bool,
    /// valeur logique à la mise sous tension (sorties à mémoire)
    pub depart: bool,
    #[serde(serialize_with = "montre")]
    pub valide: Option<Commande>,
    #[serde(serialize_with = "montre")]
    pub horloge: Option<Commande>,
    #[serde(serialize_with = "montre")]
    pub raz: Option<Commande>,
    #[serde(serialize_with = "montre")]
    pub rau: Option<Commande>,
    #[serde(skip)]
    pub e: E,
    #[serde(skip)]
    j: Place,
}
fn montre<S: serde::Serializer>(c: &Option<Commande>, s: S) -> Result<S::Ok, S::Error> {
    c.as_ref().and_then(|c| c.produit.as_ref()).serialize(s)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
pub enum Attendu {
    Niveau(bool),
    /// sortie coupée, en haute impédance
    Coupee,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Essai {
    pub l: usize,
    pub met: Vec<(usize, bool)>,
    pub attend: Vec<(usize, Attendu)>,
    pub horloge: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Unique,
    Simple,
    Complexe,
    Registre,
}

#[derive(Clone, Debug, Serialize)]
pub struct Analyse {
    pub puce: Reference,
    pub signaux: Vec<Signal>,
    pub groupes: Vec<Groupe>,
    pub variables: Vec<String>,
    pub machines: Vec<Machine>,
    /// de la broche la plus haute à la plus basse
    pub sorties: Vec<Sortie>,
    pub diag: Vec<Diag>,
    pub erreurs: usize,
    pub mode: Mode,
    /// broche d'horloge commune utilisée, sinon 0
    pub horloge: u8,
    #[serde(skip)]
    pub essais: Vec<Essai>,
}
impl Analyse {
    pub fn famille(&self) -> &'static Famille {
        puces::famille(self.puce.f)
    }
    /// Broche qui valide les sorties dans ce montage, sinon 0.
    pub fn broche_oe(&self) -> u8 {
        let f = self.famille();
        if f.horloge_propre() || self.mode == Mode::Registre { f.oe } else { 0 }
    }
}

/* ---------- découpage ---------- */

#[derive(Clone, Copy, Debug, Default)]
struct Place {
    l: usize,
    c: usize,
    n: usize,
}
struct Faute {
    j: Place,
    msg: String,
    aide: String,
}
type Res<T> = Result<T, Faute>;
fn faute<T>(j: Place, msg: impl Into<String>, aide: impl Into<String>) -> Res<T> {
    Err(Faute { j, msg: msg.into(), aide: aide.into() })
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum T {
    Nom,
    Nb(u64),
    /// opérateur : et, ou, oux, non, dans
    Op(&'static str),
    Signe(&'static str),
}
#[derive(Clone, Debug)]
struct Jeton {
    t: T,
    s: String,
    p: Place,
    /// octet qui suit le jeton dans la ligne
    fin: usize,
}

fn operateur(m: &str) -> Option<&'static str> {
    Some(match m {
        "et" | "and" | "&" => "et",
        "ou" | "or" | "|" => "ou",
        "oux" | "xor" | "^" => "oux",
        "non" | "not" | "!" => "non",
        "dans" | "in" => "dans",
        _ => return None,
    })
}
/// Mots français : jamais utilisables comme noms.
const RESERVES: [&str; 8] = ["puce", "broche", "variable", "groupe", "table", "essai", "horloge", "autres"];
/// Débuts de ligne, avec leur équivalent anglais. Ceux qui ne sont pas dans RESERVES restent libres comme noms.
const DEBUTS: [(&str, &str); 10] = [("puce", "chip"), ("broche", "pin"), ("variable", "let"), ("groupe", "group"), ("table", "table"), ("essai", "test"), ("machine", "machine"), ("état", "state"), ("si", "if"), ("sinon", "else")];
const COMMANDES: [(&str, &str); 4] = [("valide", "enable"), ("horloge", "clock"), ("raz", "reset"), ("rau", "preset")];

fn cle(s: &str) -> String {
    s.to_lowercase()
}
fn pl(n: usize, mot: &str) -> String {
    format!("{n} {mot}{}", if n > 1 { "s" } else { "" })
}

fn decoupe(t: &str, l: usize) -> Res<Vec<Jeton>> {
    const SIGNES: [&str; 18] = ["->", "=>", ":=", "==", "..", "=", "(", ")", "&", "|", "!", "^", "/", ",", "[", "]", "-", "."];
    let mut out: Vec<Jeton> = vec![];
    let (mut i, mut c) = (0, 0);
    while let Some(x) = t[i..].chars().next() {
        let r = &t[i..];
        if x == '#' || r.starts_with("//") {
            break;
        }
        if x.is_whitespace() {
            i += x.len_utf8();
            c += x.len_utf16();
            continue;
        }
        let prefixe = |f: &dyn Fn(char) -> bool| r.char_indices().find(|(_, x)| !f(*x)).map_or(r.len(), |(k, _)| k);
        let base = |p: usize, b: u32| {
            let n = r[p..].char_indices().find(|(_, x)| !x.is_digit(b)).map_or(r.len(), |(k, _)| k + p);
            (n > p).then(|| (T::Nb(u64::from_str_radix(&r[p..n], b).unwrap_or(u64::MAX)), n))
        };
        let bas = r.get(..2).map(str::to_ascii_lowercase);
        let (k, n) = if let Some(v) = match bas.as_deref() { Some("0x") => base(2, 16), Some("0b") => base(2, 2), _ if x == '$' => base(1, 16), _ if x.is_ascii_digit() => base(0, 10), _ => None } {
            v
        } else if x.is_alphabetic() || x == '_' {
            let n = prefixe(&|x| x.is_alphanumeric() || x == '_');
            (operateur(&cle(&r[..n])).map_or(T::Nom, T::Op), n)
        } else if let Some(s) = SIGNES.iter().find(|s| r.starts_with(**s)) {
            (operateur(s).map_or(T::Signe(s), T::Op), s.len())
        } else {
            return faute(Place { l, c, n: x.len_utf16() }, format!("Le signe « {x} » n'a pas de sens ici."), "");
        };
        let s = r[..n].to_string();
        let w = s.encode_utf16().count();
        i += n;
        out.push(Jeton { t: k, s, p: Place { l, c, n: w }, fin: i });
        c += w;
    }
    Ok(out)
}

/* ---------- lecture d'une ligne ---------- */

struct Lecteur {
    j: Vec<Jeton>,
    i: usize,
}
impl Lecteur {
    fn cur(&self) -> Option<&Jeton> {
        self.j.get(self.i)
    }
    fn est(&self, v: &str) -> bool {
        matches!(self.cur(), Some(Jeton { t: T::Op(x) | T::Signe(x), .. }) if *x == v)
    }
    fn prend(&mut self, v: &str) -> Option<Place> {
        let p = self.est(v).then(|| self.j[self.i].p);
        self.i += p.is_some() as usize;
        p
    }
    fn fleche(&mut self) -> bool {
        self.prend("->").or_else(|| self.prend("=>")).is_some()
    }
    fn egal(&mut self) -> bool {
        self.prend("=").or_else(|| self.prend("==")).is_some()
    }
    /// Endroit du jeton courant, ou juste après la fin de la ligne.
    fn ici(&self) -> Place {
        self.cur().map(|j| j.p).unwrap_or_else(|| self.j.last().map(|d| Place { c: d.p.c + d.p.n, n: 1, ..d.p }).unwrap_or_default())
    }
    fn exige(&mut self, v: &str) -> Res<Place> {
        if let Some(p) = self.prend(v) {
            return Ok(p);
        }
        match self.cur() {
            Some(c) => faute(c.p, format!("Il manque « {v} » avant « {} ».", c.s), ""),
            None => faute(self.ici(), format!("Il manque « {v} » à la fin de la ligne."), ""),
        }
    }
    fn attend<X>(&self, quoi: &str) -> Res<X> {
        match self.cur() {
            Some(c) => faute(c.p, format!("Ici il faut {quoi}, pas « {} ».", c.s), ""),
            None => faute(self.ici(), format!("Il manque {quoi} à la fin de la ligne."), ""),
        }
    }
    fn nom(&mut self, quoi: &str) -> Res<Jeton> {
        match self.cur() {
            Some(c) if c.t == T::Nom => {
                let c = c.clone();
                self.i += 1;
                Ok(c)
            }
            _ => self.attend(quoi),
        }
    }
    fn nb(&mut self, quoi: &str) -> Res<(u64, Jeton)> {
        match self.cur() {
            Some(c) if matches!(c.t, T::Nb(_)) => {
                let c = c.clone();
                self.i += 1;
                let T::Nb(v) = c.t else { unreachable!() };
                Ok((v, c))
            }
            _ => self.attend(quoi),
        }
    }
    fn vide(&self) -> Res<()> {
        match self.cur() {
            Some(c) => faute(c.p, format!("« {} » est en trop.", c.s), if c.t == T::Nom { "Il manque peut-être « et » ou « ou » juste avant." } else { "" }),
            None => Ok(()),
        }
    }
}

struct Nom {
    nom: String,
    p: Place,
    bas: bool,
}
/// Sépare les chiffres de la fin : A15 donne (A, 15).
fn numero(s: &str) -> Option<(&str, u32)> {
    let k = s.trim_end_matches(|c: char| c.is_ascii_digit()).len();
    s[k..].parse().ok().map(|n| (&s[..k], n))
}
/// A15..A8 donne A15, A14 ... A8.
fn plage_noms(q: &mut Lecteur, quoi: &str, out: &mut Vec<Nom>) -> Res<()> {
    let bas = q.prend("/").is_some();
    let a = q.nom(quoi)?;
    if q.prend("..").is_none() {
        out.push(Nom { nom: a.s, p: a.p, bas });
        return Ok(());
    }
    let b = q.nom("le dernier nom de la plage")?;
    match (numero(&a.s), numero(&b.s)) {
        (Some((x, m)), Some((y, n))) if cle(x) == cle(y) && m.abs_diff(n) < 64 => {
            let mut k = m;
            loop {
                out.push(Nom { nom: format!("{x}{k}"), p: a.p, bas });
                if k == n {
                    return Ok(());
                }
                k = if m > n { k - 1 } else { k + 1 };
            }
        }
        _ => faute(b.p, format!("La plage « {}..{} » doit garder le même début de nom, comme A15..A8.", a.s, b.s), ""),
    }
}
fn liste_noms(q: &mut Lecteur, quoi: &str) -> Res<Vec<Nom>> {
    let mut out = vec![];
    plage_noms(q, quoi, &mut out)?;
    while q.prend(",").is_some() {
        plage_noms(q, quoi, &mut out)?;
    }
    Ok(out)
}

/* ---------- équations : non > comparaison > et > oux > ou ---------- */

/// Équation telle qu'elle est écrite, noms non résolus.
enum X {
    K(bool),
    V(Jeton),
    Non(Box<X>),
    Bin(&'static str, Box<X>, Box<X>),
    Dans { g: Jeton, lo: (u64, Jeton), hi: (u64, Jeton), egal: bool },
    /// machine = ÉTAT
    Etat { g: Jeton, e: Jeton },
}
fn expr(q: &mut Lecteur, prof: usize) -> Res<X> {
    fn niveau(q: &mut Lecteur, ops: &[&'static str], prof: usize) -> Res<X> {
        let Some((op, sous)) = ops.split_first() else { return atome(q, prof) };
        let mut a = niveau(q, sous, prof)?;
        while q.prend(op).is_some() {
            a = X::Bin(op, Box::new(a), Box::new(niveau(q, sous, prof)?));
        }
        Ok(a)
    }
    niveau(q, &["ou", "oux", "et"], prof)
}
fn atome(q: &mut Lecteur, prof: usize) -> Res<X> {
    if prof > 60 {
        return faute(q.ici(), "Trop de parenthèses les unes dans les autres.", "Passe par une ligne « variable ».");
    }
    if q.prend("non").or_else(|| q.prend("/")).is_some() {
        return Ok(X::Non(Box::new(atome(q, prof + 1)?)));
    }
    if q.prend("(").is_some() {
        let e = expr(q, prof + 1)?;
        q.exige(")")?;
        return Ok(e);
    }
    if let Some(Jeton { t: T::Nb(v), s, p, .. }) = q.cur() {
        if *v > 1 {
            return faute(*p, format!("Le nombre {s} doit suivre un groupe et « = » ou « dans »."), "");
        }
        let v = *v == 1;
        q.i += 1;
        return Ok(X::K(v));
    }
    let g = q.nom("un signal, « non » ou une parenthèse")?;
    if q.egal() {
        if let Some(e) = q.cur().filter(|x| x.t == T::Nom).cloned() {
            q.i += 1;
            return Ok(X::Etat { g, e });
        }
        let v = q.nb("une valeur")?;
        return Ok(X::Dans { g, lo: v.clone(), hi: v, egal: true });
    }
    if q.prend("dans").is_some() {
        let lo = q.nb("le début de la plage")?;
        q.exige("..")?;
        let hi = q.nb("la fin de la plage")?;
        return Ok(X::Dans { g, lo, hi, egal: false });
    }
    Ok(X::V(g))
}

/// Nom déclaré le plus ressemblant.
fn proche<'a>(nom: &str, noms: impl Iterator<Item = &'a str>) -> Option<&'a str> {
    let a: Vec<char> = cle(nom).chars().collect();
    let mut m = None;
    let mut mv = 3.min(a.len());
    for n in noms {
        let b: Vec<char> = cle(n).chars().collect();
        let mut p: Vec<usize> = (0..=b.len()).collect();
        for i in 1..=a.len() {
            let mut g = p[0];
            p[0] = i;
            for k in 1..=b.len() {
                let h = p[k];
                p[k] = (h + 1).min(p[k - 1] + 1).min(g + (a[i - 1] != b[k - 1]) as usize);
                g = h;
            }
        }
        if p[b.len()] < mv {
            mv = p[b.len()];
            m = Some(n);
        }
    }
    m
}

/* ---------- analyse ---------- */

#[derive(Clone, Copy)]
enum Ref {
    Broche(usize),
    Groupe(usize),
    Variable(usize),
}
struct Ligne {
    q: Lecteur,
    /// dernière ligne du texte couverte (équation sur plusieurs lignes)
    l: usize,
    txt: String,
}
struct Contexte {
    puce: Reference,
    f: &'static Famille,
    noms: HashMap<String, Ref>,
    signaux: Vec<Signal>,
    groupes: Vec<Groupe>,
    variables: Vec<(String, E)>,
    machines: Vec<Machine>,
    sorties: Vec<Sortie>,
    diag: Vec<Diag>,
}

/// Réductions déjà faites, gardées d'une frappe à l'autre.
#[derive(Default)]
pub struct Memoire(HashMap<String, Option<reduction::Reduite>>);
impl Memoire {
    fn reduit(&mut self, e: &E) -> Option<reduction::Reduite> {
        if self.0.len() > 400 {
            self.0.clear();
        }
        self.0.entry(format!("{e:?}")).or_insert_with(|| reduction::reduit(e)).clone()
    }
}

impl Contexte {
    fn dit(&mut self, grave: Gravite, j: Place, msg: impl Into<String>, aide: impl Into<String>) {
        self.diag.push(Diag { grave, l: j.l, c: j.c, n: j.n.max(1), msg: msg.into(), aide: aide.into() });
    }
    fn erreur(&mut self, j: Place, msg: impl Into<String>, aide: impl Into<String>) {
        self.dit(Gravite::Erreur, j, msg, aide)
    }
    fn garde<X>(&mut self, r: Res<X>) -> Option<X> {
        r.map_err(|f| self.erreur(f.j, f.msg, f.aide)).ok()
    }
    fn nom_de(&self, r: Ref) -> &str {
        match r {
            Ref::Broche(i) => &self.signaux[i].nom,
            Ref::Groupe(i) => &self.groupes[i].nom,
            Ref::Variable(i) => &self.variables[i].0,
        }
    }
    fn trouve(&self, nom: &str, p: Place) -> Res<Ref> {
        if let Some(r) = self.noms.get(&cle(nom)) {
            return Ok(*r);
        }
        let mut noms: Vec<&str> = self.noms.values().map(|r| self.nom_de(*r)).collect();
        noms.sort_unstable();
        let aide = proche(nom, noms.into_iter()).map_or("Ajoute une ligne « broche », « groupe » ou « variable ».".into(), |x| format!("Voulais-tu écrire « {x} » ?"));
        faute(p, format!("Le nom « {nom} » n'est déclaré nulle part."), aide)
    }
    fn broche(&self, nom: &str, p: Place) -> Res<usize> {
        match self.trouve(nom, p)? {
            Ref::Broche(i) => Ok(i),
            r => faute(p, format!("« {} » n'est pas une broche.", self.nom_de(r)), ""),
        }
    }
    fn libre(&self, nom: &str, p: Place) -> Res<()> {
        let k = cle(nom);
        if RESERVES.contains(&k.as_str()) {
            return faute(p, format!("« {nom} » est un mot du langage, il ne peut pas servir de nom."), "");
        }
        if self.noms.contains_key(&k) {
            return faute(p, format!("Le nom « {nom} » est déjà pris."), "");
        }
        Ok(())
    }
    /// Broche qui peut recevoir une équation et n'en a pas encore.
    fn cible(&self, nom: &str, p: Place) -> Res<usize> {
        let i = self.broche(nom, p)?;
        let s = &self.signaux[i];
        if self.f.sortie(s.b).is_none() {
            return faute(p, format!("La broche {} (« {} ») est toujours une entrée.", s.b, s.nom), format!("Sur {}, les sorties sont les broches {}.", self.puce.nom, self.f.plage()));
        }
        if let Some(o) = self.sorties.iter().find(|o| o.s == i) {
            return faute(p, format!("« {} » a déjà une équation ligne {}.", s.nom, o.j.l + 1), "Regroupe les deux avec « ou ».");
        }
        Ok(i)
    }
    fn ajoute(&mut self, s: usize, j: Place, reg: bool, e: Option<E>) {
        self.signaux[s].sortie = true;
        let (nom, b) = (self.signaux[s].nom.clone(), self.signaux[s].b);
        self.sorties.push(Sortie { s, nom, b, reg, max: 0, ecrits: 0., termes: vec![], inverse: false, rate: e.is_none(), depart: false, valide: None, horloge: None, raz: None, rau: None, e: e.unwrap_or(E::K(false)), j });
    }
    /// Remplace les noms par leur signal et contrôle les plages.
    fn resout(&mut self, x: &X) -> Res<E> {
        Ok(match x {
            X::K(v) => E::K(*v),
            X::Non(a) => E::Non(Box::new(self.resout(a)?)),
            X::Bin(op, a, b) => {
                let (a, b) = (Box::new(self.resout(a)?), Box::new(self.resout(b)?));
                match *op { "et" => E::Et(a, b), "ou" => E::Ou(a, b), _ => E::Oux(a, b) }
            }
            X::V(j) => match self.trouve(&j.s, j.p)? {
                Ref::Broche(i) => {
                    self.signaux[i].vu = true;
                    E::V(i)
                }
                Ref::Variable(i) => self.variables[i].1.clone(),
                Ref::Groupe(i) => {
                    let n = &self.groupes[i].nom;
                    return faute(j.p, format!("« {n} » est un groupe : compare-le à une valeur."), format!("Par exemple {n} = 3 ou {n} dans 0x8000..0x9FFF."));
                }
            },
            X::Etat { g, e } => {
                let r = self.trouve(&g.s, g.p)?;
                let m = self.machine_de(r).ok_or(()).or_else(|_| faute(e.p, format!("Ici il faut une valeur, pas « {} ».", e.s), ""))?;
                let k = self.etat_de(m, &e.s, e.p)?;
                self.machines[m].vaut(self.machines[m].etats[k].code)
            }
            X::Dans { g, lo, hi, egal } => {
                let i = match self.trouve(&g.s, g.p)? {
                    Ref::Groupe(i) => i,
                    Ref::Broche(i) if *egal && lo.0 <= 1 => {
                        self.signaux[i].vu = true;
                        let v = E::V(i);
                        return Ok(if lo.0 == 1 { v } else { E::Non(Box::new(v)) });
                    }
                    r => return faute(g.p, format!("« {} » n'est pas un groupe.", self.nom_de(r)), "Déclare-le avec une ligne « groupe »."),
                };
                let g = &self.groupes[i];
                let bas = *g.poids.iter().min().unwrap();
                let plein = g.poids.iter().sum::<u64>() + bas - 1;
                let (a, b) = (lo.0, hi.0);
                if a > b {
                    return faute(lo.1.p, format!("La plage est à l'envers : {} est plus grand que {}.", lo.1.s, hi.1.s), "");
                }
                if b > plein {
                    return faute(hi.1.p, format!("{} dépasse ce que « {} » peut valoir (0x{plein:X} au plus).", hi.1.s, g.nom), "");
                }
                if a % bas != 0 || !*egal && (b + 1) % bas != 0 {
                    let j = if a % bas != 0 { lo } else { hi }.1.p;
                    let aide = "Ajoute au groupe les bits d'adresse du dessous, ou arrondis.";
                    return if *egal { faute(j, format!("« {} » avance par pas de 0x{bas:X} : cette valeur tombe entre deux pas.", g.nom), aide) } else { faute(j, format!("« {} » avance par pas de 0x{bas:X} : cette plage tombe entre deux pas.", g.nom), aide) };
                }
                let (sig, poids) = (g.sig.clone(), g.poids.clone());
                for s in &sig {
                    self.signaux[*s].vu = true;
                }
                E::Dans { sig, poids, lo: a, hi: if *egal { a + bas - 1 } else { b } }
            }
        })
    }
    /// Machine que désigne ce nom de groupe.
    fn machine_de(&self, r: Ref) -> Option<usize> {
        let Ref::Groupe(i) = r else { return None };
        self.machines.iter().position(|m| m.nom == self.groupes[i].nom)
    }
    /// Rang d'un état dans sa machine.
    fn etat_de(&self, m: usize, nom: &str, p: Place) -> Res<usize> {
        let m = &self.machines[m];
        if let Some(k) = m.etats.iter().position(|e| cle(&e.nom) == cle(nom)) {
            return Ok(k);
        }
        let aide = proche(nom, m.etats.iter().map(|e| e.nom.as_str())).map_or("Ajoute une ligne « état ».".into(), |x| format!("Voulais-tu écrire « {x} » ?"));
        faute(p, format!("« {nom} » n'est pas un état de « {} ».", m.nom), aide)
    }
    fn equation(&mut self, q: &mut Lecteur) -> Res<E> {
        let x = expr(q, 0)?;
        let e = self.resout(&x)?;
        q.vide()?;
        Ok(e)
    }
    /// Poids des bits : ceux des numéros (A15 vaut 0x8000) si tous les noms en ont, sinon la position.
    fn poids(&self, sig: &[usize]) -> Vec<u64> {
        let m: Vec<_> = sig.iter().map(|i| numero(&self.signaux[*i].nom)).collect();
        let distincts: BTreeSet<_> = m.iter().flatten().map(|x| x.1).collect();
        let memes = m.iter().all(|x| x.is_some_and(|x| x.1 < 32 && cle(x.0) == cle(m[0].unwrap().0)));
        if memes && distincts.len() == sig.len() { m.iter().map(|x| 1 << x.unwrap().1).collect() } else { (0..sig.len()).rev().map(|i| 1 << i).collect() }
    }

    fn ligne_puce(&mut self, q: &mut Lecteur, deja: bool) -> Res<()> {
        q.i = 1;
        // 22V10 tout court est permis : un nombre suivi de lettres
        let (nom, p) = match (q.cur().cloned(), q.j.get(2)) {
            (Some(a @ Jeton { t: T::Nb(_), .. }), b) => {
                q.i += 1;
                match b {
                    Some(b) if b.t == T::Nom && b.p.c == a.p.c + a.p.n => {
                        let r = (format!("{}{}", a.s, b.s), Place { n: a.p.n + b.p.n, ..a.p });
                        q.i += 1;
                        r
                    }
                    _ => (a.s, a.p),
                }
            }
            _ => {
                let a = q.nom("le nom de la puce")?;
                (a.s, a.p)
            }
        };
        q.vide()?;
        let Some(r) = puces::cherche(&nom) else {
            return faute(p, format!("La puce « {nom} » n'est pas dans la liste."), "Choisis-la dans la colonne de gauche, la ligne se met à jour seule.");
        };
        if deja {
            return faute(p, "La puce est déjà donnée plus haut.", "");
        }
        self.puce = r;
        self.f = puces::famille(r.f);
        Ok(())
    }

    fn ligne_broche(&mut self, q: &mut Lecteur) -> Res<()> {
        q.i = 1;
        let mut bs: Vec<(u64, Place)> = vec![];
        loop {
            let (a, j) = q.nb("un numéro de broche")?;
            if q.prend("..").is_some() {
                let (b, _) = q.nb("la dernière broche")?;
                let n = a.abs_diff(b).min(63);
                bs.extend((0..=n).map(|k| (if a > b { a - k } else { a + k }, j.p)));
            } else {
                bs.push((a, j.p));
            }
            if q.prend(",").is_none() {
                break;
            }
        }
        if !q.egal() {
            q.exige("=")?;
        }
        let ns = liste_noms(q, "le nom du signal")?;
        q.vide()?;
        if ns.len() != bs.len() {
            return faute(q.j[1].p, format!("{} mais {} : il en faut autant de chaque côté.", pl(bs.len(), "broche"), pl(ns.len(), "nom")), "");
        }
        for (x, (b, j)) in ns.into_iter().zip(bs) {
            let r = self.nomme(x, b, j);
            self.garde(r);
        }
        Ok(())
    }
    fn nomme(&mut self, x: Nom, b: u64, j: Place) -> Res<()> {
        let f = self.f;
        if b < 1 || b > f.n as u64 {
            return faute(j, format!("La broche {b} n'existe pas : {} a {} broches.", self.puce.nom, f.n), "");
        }
        let b = b as u8;
        if b == f.vcc {
            return faute(j, format!("La broche {b} est l'alimentation, elle ne peut pas porter de signal."), "");
        }
        if b == f.gnd {
            return faute(j, format!("La broche {b} est la masse, elle ne peut pas porter de signal."), "");
        }
        if let Some(s) = self.signaux.iter().find(|s| s.b == b) {
            return faute(j, format!("La broche {b} s'appelle déjà « {} ».", s.nom), "");
        }
        self.libre(&x.nom, x.p)?;
        self.noms.insert(cle(&x.nom), Ref::Broche(self.signaux.len()));
        self.signaux.push(Signal { nom: x.nom, b, bas: x.bas, vu: false, sortie: false, j: x.p });
        Ok(())
    }

    fn ligne_table(&mut self, q: &mut Lecteur, rangs: Vec<Ligne>) -> Res<()> {
        q.i = 1;
        let debut = q.j[0].p;
        let ins = liste_noms(q, "les entrées de la table")?;
        if !q.fleche() {
            q.exige("->")?;
        }
        let outs = liste_noms(q, "les sorties de la table")?;
        q.vide()?;
        let mut es = vec![];
        for x in &ins {
            match self.trouve(&x.nom, x.p)? {
                Ref::Broche(i) => es.push(i),
                Ref::Groupe(i) if ins.len() == 1 => es = self.groupes[i].sig.clone(),
                _ => return faute(x.p, format!("« {} » ne peut pas être une entrée de table.", x.nom), ""),
            }
        }
        if es.len() > TABLE_MAX {
            return faute(ins[0].p, format!("Une table accepte {TABLE_MAX} entrées au plus."), "");
        }
        if es.iter().collect::<BTreeSet<_>>().len() < es.len() {
            return faute(ins[0].p, "La même entrée revient deux fois dans la table.", "");
        }
        let cibles: Vec<Option<usize>> = outs.iter().map(|x| { let r = self.cible(&x.nom, x.p); self.garde(r) }).collect();
        let mut val: Vec<Option<String>> = vec![None; 1 << es.len()];
        let mut autres: Option<String> = None;
        for r in rangs {
            let r = rang(r, outs.len(), es.len(), &mut val, &mut autres);
            self.garde(r);
        }
        let trous = val.iter().filter(|x| x.is_none()).count();
        if trous > 0 && autres.is_none() {
            let aide = "Une ligne « autres -> ... » les fixe tous.";
            if trous == 1 { self.dit(Gravite::Avis, debut, "1 cas de la table n'est pas décrit : sorties à 0.", aide) } else { self.dit(Gravite::Avis, debut, format!("{trous} cas de la table ne sont pas décrits : sorties à 0."), aide) }
        }
        es.iter().for_each(|i| self.signaux[*i].vu = true);
        for (k, s) in cibles.into_iter().enumerate() {
            let Some(s) = s else { continue };
            if self.sorties.iter().any(|o| o.s == s) {
                self.erreur(outs[k].p, format!("« {} » revient deux fois dans les sorties de la table.", outs[k].nom), "");
                continue;
            }
            let v = val.iter().map(|x| x.as_ref().or(autres.as_ref()).map_or(b'0', |d| d.as_bytes()[k])).collect();
            self.ajoute(s, outs[k].p, false, Some(E::Tab { sig: es.clone(), val: v }));
        }
        Ok(())
    }

    fn ligne_groupe(&mut self, q: &mut Lecteur) -> Res<()> {
        q.i = 1;
        let n = q.nom("un nom")?;
        self.libre(&n.s, n.p)?;
        q.exige("=")?;
        let crochet = q.prend("[").is_some();
        let ns = liste_noms(q, "un signal")?;
        if crochet {
            q.exige("]")?;
        }
        q.vide()?;
        let sig = ns.iter().map(|x| self.broche(&x.nom, x.p)).collect::<Res<Vec<_>>>()?;
        if sig.iter().collect::<BTreeSet<_>>().len() < sig.len() {
            return faute(n.p, format!("La même broche revient deux fois dans « {} ».", n.s), "");
        }
        self.noms.insert(cle(&n.s), Ref::Groupe(self.groupes.len()));
        self.groupes.push(Groupe { poids: self.poids(&sig), nom: n.s, sig });
        Ok(())
    }

    /// machine FEU = Q1, Q0 et ses lignes « état » : déclarées avant tout le reste, pour servir partout dans le texte.
    fn declare_machine(&mut self, q: &mut Lecteur, suite: &mut [Ligne]) -> Option<usize> {
        q.i = 1;
        let tete = (|| {
            let n = q.nom("un nom")?;
            self.libre(&n.s, n.p)?;
            q.exige("=")?;
            let ns = liste_noms(q, "une sortie")?;
            q.vide()?;
            let sig = ns.iter().map(|x| self.broche(&x.nom, x.p)).collect::<Res<Vec<_>>>()?;
            if sig.iter().collect::<BTreeSet<_>>().len() < sig.len() {
                return faute(n.p, format!("La même broche revient deux fois dans « {} ».", n.s), "");
            }
            if sig.len() > MACHINE_MAX {
                return faute(ns[MACHINE_MAX].p, format!("Une machine tient sur {MACHINE_MAX} broches au plus."), "");
            }
            Ok((n, sig))
        })();
        let bonne = self.garde(tete);
        let ok = bonne.is_some();
        // tête fautive : les états sont déclarés quand même, pour ne pas ajouter une erreur à chaque emploi
        let mut m = match bonne {
            Some((n, sig)) => {
                // Q3, Q2 compteraient de 4 en 4 : on numérote alors selon l'ordre
                let mut poids = self.poids(&sig);
                if poids.iter().sum::<u64>() != (1 << sig.len()) - 1 {
                    poids = (0..sig.len()).rev().map(|i| 1 << i).collect();
                }
                self.noms.insert(cle(&n.s), Ref::Groupe(self.groupes.len()));
                self.groupes.push(Groupe { nom: n.s.clone(), sig: sig.clone(), poids: poids.clone() });
                Machine { nom: n.s, sig, poids, etats: vec![], atteints: BTreeSet::new() }
            }
            None => Machine { nom: String::new(), sig: vec![], poids: vec![], etats: vec![], atteints: BTreeSet::new() },
        };
        let mut suivant = 0;
        for lg in suite.iter_mut().filter(|l| debut(&l.q.j) == "état") {
            let q = &mut lg.q;
            q.i = 1;
            let r = (|| {
                let n = q.nom("le nom de l'état")?;
                let v = if q.egal() { Some(q.nb("la valeur de l'état")?) } else { None };
                q.vide()?;
                self.libre(&n.s, n.p)?;
                Ok((n, v))
            })();
            let Some((n, v)) = self.garde(r) else { continue };
            let (code, j) = v.map_or((suivant, n.p), |(v, j)| (v, j.p));
            let max = (1u64 << m.sig.len()) - 1;
            if ok && code > max {
                self.erreur(j, format!("L'état « {} » vaudrait {code}, mais {} ne vont que jusqu'à {max}.", n.s, pl(m.sig.len(), "broche")), "Ajoute une broche à la machine, ou change la valeur.");
            } else if let Some(e) = m.etats.iter().find(|e| e.code == code) {
                self.erreur(j, format!("La valeur {code} est déjà celle de l'état « {} ».", e.nom), "");
            }
            suivant = code.saturating_add(1);
            self.noms.insert(cle(&n.s), Ref::Variable(self.variables.len()));
            self.variables.push((n.s.clone(), m.vaut(code)));
            m.etats.push(EtatNomme { nom: n.s, code, j: n.p });
        }
        if ok && m.etats.is_empty() {
            self.erreur(q.j[0].p, format!("La machine « {} » n'a aucun état.", m.nom), "Ajoute dessous des lignes « état ».");
        }
        self.machines.push(m);
        ok.then(|| self.machines.len() - 1)
    }

    /// Les passages d'une machine, traduits en une équation à mémoire par broche.
    fn passages(&mut self, m: usize, tete: Place, suite: Vec<Ligne>) {
        type Passages = Vec<(Option<E>, usize)>;
        let n = self.machines[m].etats.len();
        // les passages d'avant le premier état valent pour tous
        let (mut communs, mut propres): (Passages, Vec<Passages>) = (vec![], vec![vec![]; n]);
        let (mut courant, mut autres, mut rate): (Option<Option<usize>>, Option<usize>, bool) = (None, None, false);
        for lg in suite {
            let mut q = lg.q;
            let p = q.j[0].p;
            let genre = debut(&q.j);
            if genre == "état" {
                courant = Some(self.machines[m].etats.iter().position(|e| e.j.l == p.l));
                continue;
            }
            if q.j.len() == 1 && genre.is_empty() && !est_autres(&q.j) {
                let r = faute(p, format!("Après « {} », il faut « = » ou « := ».", q.j[0].s), "");
                self.garde::<()>(r);
                rate = true;
                continue;
            }
            let r = (|| {
                q.i = !matches!(q.j[0].t, T::Signe(_)) as usize;
                let cond = if genre == "si" { let x = expr(&mut q, 0)?; Some(self.resout(&x)?) } else { None };
                if !q.fleche() {
                    q.exige("->")?;
                }
                let e = q.nom("le nom d'un état")?;
                let but = self.etat_de(m, &e.s, e.p)?;
                q.vide()?;
                Ok((cond, but))
            })();
            let Some((cond, but)) = self.garde(r) else {
                rate = true;
                continue;
            };
            let code = self.machines[m].etats[but].code;
            self.machines[m].atteints.insert(code);
            if q.j[0].t == T::Nom && genre.is_empty() {
                if autres.replace(but).is_some() {
                    self.erreur(p, "La ligne « autres » est déjà donnée plus haut.", "");
                }
                continue;
            }
            let l = match courant {
                None if cond.is_none() => {
                    self.erreur(p, "Avant le premier état, un passage doit avoir une condition.", "Il vaut pour tous les états, par exemple « si RAZ -> REPOS ».");
                    continue;
                }
                None => &mut communs,
                Some(None) => continue,
                Some(Some(k)) => &mut propres[k],
            };
            if l.last().is_some_and(|x| x.0.is_none()) {
                self.erreur(p, "Ce passage ne sert jamais : celui du dessus a toujours lieu.", "Mets le passage sans condition en dernier.");
                continue;
            }
            l.push((cond, but));
        }
        let mac = self.machines[m].clone();
        let trous = (1usize << mac.sig.len()).saturating_sub(n);
        if trous > 0 && autres.is_none() && n > 0 {
            let (nom, but) = (&mac.nom, &mac.etats[0].nom);
            let aide = "Une ligne « autres -> ... » en choisit un autre.";
            if trous == 1 { self.dit(Gravite::Avis, tete, format!("1 valeur de « {nom} » n'a pas d'état : elle ramène à « {but} »."), aide) } else { self.dit(Gravite::Avis, tete, format!("{trous} valeurs de « {nom} » n'ont pas d'état : elles ramènent à « {but} »."), aide) }
        }
        if communs.is_empty() && !rate {
            for (e, l) in mac.etats.iter().zip(&propres).filter(|(_, l)| l.is_empty()) {
                let _ = l;
                self.dit(Gravite::Avis, e.j, format!("On ne sort jamais de l'état « {} ».", e.nom), "");
            }
        }
        for (s, w) in mac.sig.iter().zip(&mac.poids) {
            let i = self.cible(&self.signaux[*s].nom.clone(), tete);
            let Some(i) = self.garde(i) else { continue };
            let bit = |k: usize| mac.etats[k].code & w != 0;
            let chaine = |l: &Passages, fin: E| l.iter().rev().fold(fin, |suite, (c, but)| match c { None => E::K(bit(*but)), Some(c) if bit(*but) => ou(c.clone(), suite), Some(c) => et(E::Non(Box::new(c.clone())), suite) });
            let tous = mac.etats.iter().zip(&propres).enumerate().fold(E::K(false), |a, (k, (e, l))| ou(a, et(mac.vaut(e.code), chaine(l, E::K(bit(k))))));
            let hors = if trous > 0 && n > 0 && bit(autres.unwrap_or(0)) { mac.etats.iter().fold(E::K(true), |a, e| et(a, E::Non(Box::new(mac.vaut(e.code))))) } else { E::K(false) };
            let e = chaine(&communs, ou(tous, hors));
            self.ajoute(i, tete, true, (!rate && n > 0).then_some(e));
        }
    }

    /// Ce qui dépend de la puce : état de départ, états où rien ne mène.
    fn finit_machines(&mut self) {
        for m in self.machines.clone() {
            let sorties: Vec<&Sortie> = m.sig.iter().filter_map(|i| self.sorties.iter().find(|o| o.s == *i)).collect();
            if sorties.len() < m.sig.len() || m.etats.is_empty() {
                continue;
            }
            let depart: u64 = sorties.iter().zip(&m.poids).filter(|(o, _)| o.depart).map(|(_, w)| w).sum();
            let mut vus = m.atteints.clone();
            vus.extend([depart, m.etats[0].code]);
            if sorties.iter().any(|o| o.raz.is_some()) {
                vus.insert(0);
            }
            if sorties.iter().any(|o| o.rau.is_some()) {
                vus.insert(m.poids.iter().sum());
            }
            if let Some(e) = m.etats.iter().skip(1).find(|e| e.code == depart) {
                let aide = if self.f.remise == Remise::Commune { "Change les valeurs des états si le premier doit être celui du départ." } else { "Change les valeurs des états, ou mets une barre devant les broches de la machine pour partir de 0." };
                self.dit(Gravite::Avis, e.j, format!("À la mise sous tension, « {} » démarre dans l'état « {} ».", m.nom, e.nom), aide);
            }
            for e in m.etats.iter().filter(|e| !vus.contains(&e.code)) {
                self.dit(Gravite::Avis, e.j, format!("Aucun passage ne mène à l'état « {} ».", e.nom), "");
            }
        }
    }

    fn ligne_variable(&mut self, q: &mut Lecteur) -> Res<()> {
        q.i = 1;
        let n = q.nom("un nom")?;
        self.libre(&n.s, n.p)?;
        q.exige("=")?;
        let e = self.equation(q);
        // déclarée même fautive, pour ne pas ajouter une erreur à chaque emploi
        self.noms.insert(cle(&n.s), Ref::Variable(self.variables.len()));
        let (e, r) = match e { Ok(e) => (e, Ok(())), Err(f) => (E::K(false), Err(f)) };
        self.variables.push((n.s, e));
        r
    }

    fn ligne_equation(&mut self, q: &mut Lecteur) -> Res<()> {
        let nie = q.prend("/");
        let n = q.nom("un nom")?;
        let reg = q.prend(":=").is_some();
        if !reg && !q.egal() {
            let aide = proche(&n.s, DEBUTS.iter().map(|d| d.0)).map_or(String::new(), |p| format!("Voulais-tu écrire « {p} » ?"));
            return faute(q.ici(), format!("Après « {} », il faut « = » ou « := ».", n.s), aide);
        }
        if let Some(p) = nie {
            return faute(p, "Écris le nom sans « / » à gauche du « = ».", "La barre se met une seule fois, sur la ligne « broche ».");
        }
        let s = self.cible(&n.s, n.p);
        let s = self.garde(s);
        let e = self.equation(q);
        let e = self.garde(e);
        if let Some(s) = s {
            self.ajoute(s, n.p, reg, e);
        }
        Ok(())
    }

    /// Q3..Q0.raz = RESET
    fn ligne_commande(&mut self, q: &mut Lecteur) -> Res<()> {
        let ns = liste_noms(q, "un nom")?;
        q.exige(".")?;
        let c = q.nom("valide, horloge, raz ou rau")?;
        let k = cle(&c.s);
        let Some((quoi, _)) = COMMANDES.iter().find(|x| x.0 == k || x.1 == k) else {
            return faute(c.p, format!("« .{} » n'existe pas.", c.s), "Après le point : valide, horloge, raz ou rau.");
        };
        if q.prend(":=").is_some() || !q.egal() {
            q.exige("=")?;
        }
        let e = self.equation(q)?;
        for x in ns {
            // un groupe vaut pour toutes ses broches
            let sig = match self.trouve(&x.nom, x.p) {
                Ok(Ref::Groupe(i)) => self.groupes[i].sig.clone(),
                _ => { let r = self.broche(&x.nom, x.p); let Some(i) = self.garde(r) else { continue }; vec![i] }
            };
            for i in sig {
                let nom = self.signaux[i].nom.clone();
                let Some(o) = self.sorties.iter_mut().find(|o| o.s == i) else {
                    self.erreur(x.p, format!("« {nom} » n'a pas d'équation, « .{quoi} » n'a rien à commander."), "");
                    continue;
                };
                let reg = o.reg;
                let place = match *quoi { "valide" => &mut o.valide, "horloge" => &mut o.horloge, "raz" => &mut o.raz, _ => &mut o.rau };
                if place.is_some() {
                    self.erreur(x.p, format!("« {nom}.{quoi} » est déjà donné plus haut."), "");
                } else {
                    *place = Some(Commande { e: e.clone(), produit: None, j: x.p });
                    if !reg && *quoi != "valide" {
                        self.erreur(x.p, format!("« {nom} » n'a pas de mémoire, « .{quoi} » n'a pas de sens."), "Écris son équation avec « := ».");
                    }
                }
            }
        }
        Ok(())
    }

    fn ligne_essai(&mut self, q: &mut Lecteur) -> Res<Essai> {
        let j = q.j[0].p;
        q.i = 1;
        let mut t = Essai { l: j.l, met: vec![], attend: vec![], horloge: false };
        let mut apres = false;
        while q.cur().is_some() {
            if q.fleche() {
                apres = true;
                continue;
            }
            if q.prend(",").is_some() {
                continue;
            }
            let nie = q.prend("/").or_else(|| q.prend("non")).is_some();
            let n = q.nom("un signal")?;
            let k = cle(&n.s);
            if k == "horloge" || k == "clock" && !self.noms.contains_key(&k) {
                if self.f.horloge_propre() {
                    return faute(n.p, "Cette puce n'a pas d'horloge commune.", "Cite le signal qui sert d'horloge : il passe à 0, puis à la valeur demandée.");
                }
                t.horloge = true;
                continue;
            }
            let (sig, poids) = match self.trouve(&n.s, n.p)? {
                Ref::Broche(i) => (vec![i], None),
                Ref::Groupe(i) => (self.groupes[i].sig.clone(), Some(self.groupes[i].poids.clone())),
                Ref::Variable(_) if !nie && self.machines.iter().any(|m| m.etats.iter().any(|e| cle(&e.nom) == k)) => {
                    // un état seul : sa machine doit s'y trouver
                    let (m, e) = self.machines.iter().find_map(|m| m.etats.iter().find(|e| cle(&e.nom) == k).map(|e| (m, e))).unwrap();
                    for (i, w) in m.sig.iter().zip(&m.poids) {
                        if apres { t.attend.push((*i, Attendu::Niveau(e.code & w != 0))) } else { t.met.push((*i, e.code & w != 0)) }
                    }
                    continue;
                }
                Ref::Variable(_) => return faute(n.p, "Un essai se fait sur des broches ou des groupes.", ""),
            };
            for i in &sig {
                let o = self.sorties.iter().find(|o| o.s == *i);
                if apres && o.is_none() {
                    return faute(n.p, format!("« {} » n'est pas une sortie : rien à vérifier après la flèche.", self.signaux[*i].nom), "");
                }
                if !apres && o.is_some_and(|o| !o.reg && o.valide.is_none()) {
                    return faute(n.p, format!("« {} » est une sortie, on ne peut pas l'imposer.", self.signaux[*i].nom), "");
                }
            }
            let mut v = !nie as u64;
            if !nie && q.egal() {
                if apres && matches!(q.cur(), Some(c) if c.t == T::Nom && cle(&c.s) == "z") {
                    q.i += 1;
                    t.attend.extend(sig.iter().map(|i| (*i, Attendu::Coupee)));
                    continue;
                }
                let machine = q.cur().filter(|c| c.t == T::Nom).and_then(|_| self.machine_de(self.noms[&k]));
                let (x, jv) = if let Some(m) = machine {
                    let e = q.nom("un état")?;
                    (self.machines[m].etats[self.etat_de(m, &e.s, e.p)?].code, e)
                } else {
                    q.nb("une valeur")?
                };
                v = x;
                let max = poids.as_ref().map_or(1, |p| p.iter().sum());
                if v > max {
                    return if poids.is_none() { faute(jv.p, format!("« {} » ne vaut que 0 ou 1.", n.s), "") } else { faute(jv.p, format!("{} dépasse ce que « {} » peut valoir (0x{max:X} au plus).", jv.s, n.s), "") };
                }
            } else if poids.is_some() {
                return faute(n.p, format!("« {0} » est un groupe : donne sa valeur, par exemple {0}=3.", n.s), "");
            }
            for (r, i) in sig.iter().enumerate() {
                let x = poids.as_ref().map_or(v == 1, |p| v & p[r] != 0);
                if apres { t.attend.push((*i, Attendu::Niveau(x))) } else { t.met.push((*i, x)) }
            }
        }
        if t.attend.is_empty() {
            return faute(j, "Cet essai ne vérifie rien : ajoute « -> » et le résultat attendu.", "");
        }
        Ok(t)
    }
}

fn et(a: E, b: E) -> E {
    match (a, b) { (E::K(false), _) | (_, E::K(false)) => E::K(false), (E::K(true), x) | (x, E::K(true)) => x, (a, b) => E::Et(Box::new(a), Box::new(b)) }
}
fn ou(a: E, b: E) -> E {
    match (a, b) { (E::K(true), _) | (_, E::K(true)) => E::K(true), (E::K(false), x) | (x, E::K(false)) => x, (a, b) => E::Ou(Box::new(a), Box::new(b)) }
}

/// Une ligne de table : `3 -> 0110-`, `4..7 -> 1`, `autres -> 0`.
fn rang(r: Ligne, sorties: usize, entrees: usize, val: &mut [Option<String>], autres: &mut Option<String>) -> Res<()> {
    let mut q = r.q;
    let Some(f) = q.j.iter().position(|x| x.t == T::Signe("->") || x.t == T::Signe("=>")) else {
        return faute(q.j[0].p, "Il manque la flèche « -> » dans cette ligne de table.", "");
    };
    let brut = &r.txt[q.j[f].fin..];
    let d: String = brut.split('#').next().unwrap().split("//").next().unwrap().chars().filter(|c| !c.is_whitespace()).collect();
    let jd = q.j.get(f + 1).unwrap_or(&q.j[f]).p;
    if !d.chars().all(|c| matches!(c, '0' | '1' | '-')) {
        return faute(jd, "À droite de la flèche, seulement des 0, des 1 et des « - » (indifférent).", "");
    }
    if d.len() != sorties {
        return faute(jd, format!("{} pour {}.", pl(d.len(), "valeur"), pl(sorties, "sortie")), "");
    }
    if q.j[0].t == T::Nom {
        if autres.is_some() {
            return faute(q.j[0].p, "La ligne « autres » est déjà donnée plus haut.", "");
        }
        *autres = Some(d);
        return Ok(());
    }
    let a = q.nb("un numéro de cas")?;
    let b = if q.prend("..").is_some() { q.nb("la fin de la plage")? } else { a.clone() };
    for x in [&a, &b] {
        if x.0 >= val.len() as u64 {
            return faute(x.1.p, format!("{} ne tient pas sur {} (maximum {}).", x.1.s, pl(entrees, "entrée"), val.len() - 1), "");
        }
    }
    for k in a.0.min(b.0)..=a.0.max(b.0) {
        if val[k as usize].is_some() {
            return faute(a.1.p, format!("Le cas {k} est déjà décrit plus haut."), "");
        }
        val[k as usize] = Some(d.clone());
    }
    Ok(())
}

/// Mot clé en tête de ligne, en français.
fn debut(j: &[Jeton]) -> &'static str {
    if j[0].t != T::Nom {
        return "";
    }
    let k = match cle(&j[0].s) { k if k == "etat" => "état".into(), k => k };
    let affecte = matches!(j.get(1).map(|x| x.t), Some(T::Signe("=" | ":=" | "." | ".." | ",")));
    DEBUTS.iter().find(|d| d.0 == k && RESERVES.contains(&d.0) || (d.0 == k || d.1 == k) && !affecte).map_or("", |d| d.0)
}
fn est_rang(j: &[Jeton]) -> bool {
    matches!(j[0].t, T::Nb(_)) || j[0].t == T::Nom && matches!(cle(&j[0].s).as_str(), "autres" | "others") && matches!(j.get(1).map(|x| x.t), None | Some(T::Signe("->" | "=>" | "-")))
}

/// `autres -> REPOS`, dans une machine.
fn est_autres(j: &[Jeton]) -> bool {
    est_rang(j) && j[0].t == T::Nom && j.get(2).is_none_or(|x| x.t == T::Nom)
}
/// Ligne qui appartient à la machine déclarée au-dessus.
fn est_passage(j: &[Jeton]) -> bool {
    matches!(debut(j), "état" | "si" | "sinon") || matches!(j[0].t, T::Signe("->" | "=>")) || est_autres(j)
}
/// Suite d'une machine. Un mot seul, en cours de frappe, ne la coupe pas en deux.
fn dans_machine(j: &[Jeton]) -> bool {
    est_passage(j) || j.len() == 1 && j[0].t == T::Nom && debut(j).is_empty()
}

pub fn analyse(source: &str, mem: &mut Memoire) -> Analyse {
    let puce = puces::cherche("ATF16V8B").unwrap();
    let mut c = Contexte { puce, f: puces::famille(puce.f), noms: HashMap::new(), signaux: vec![], groupes: vec![], variables: vec![], machines: vec![], sorties: vec![], diag: vec![] };

    // une ligne qui commence ou finit par un opérateur continue la précédente
    let mut lignes: Vec<Ligne> = vec![];
    for (l, t) in source.split('\n').enumerate() {
        let r = decoupe(t, l);
        let Some(j) = c.garde(r) else { continue };
        if j.is_empty() {
            continue;
        }
        let lie = |x: &Jeton| matches!(x.t, T::Op(o) if o != "non");
        match lignes.last_mut() {
            Some(d) if d.l + 1 == l && (lie(&j[0]) || lie(d.q.j.last().unwrap())) => {
                d.q.j.extend(j);
                d.l = l;
            }
            _ => lignes.push(Ligne { q: Lecteur { j, i: 0 }, l, txt: t.to_string() }),
        }
    }

    // la puce d'abord : elle décide des broches
    let mut vue = false;
    for q in lignes.iter_mut().filter(|q| debut(&q.q.j) == "puce") {
        let r = c.ligne_puce(&mut q.q, vue);
        vue |= c.garde(r).is_some();
    }
    if !vue && c.diag.is_empty() {
        c.dit(Gravite::Avis, Place { l: 0, c: 0, n: 1 }, format!("Aucune ligne « puce » : je prends {}.", c.puce.nom), "");
    }
    for q in lignes.iter_mut().filter(|q| debut(&q.q.j) == "broche") {
        let r = c.ligne_broche(&mut q.q);
        c.garde(r);
    }

    // puis les machines, dont les états servent partout
    let mut machines = std::collections::VecDeque::new();
    for i in 0..lignes.len() {
        if debut(&lignes[i].q.j) == "machine" {
            let (tete, suite) = lignes[i..].split_first_mut().unwrap();
            let n = suite.iter().take_while(|l| dans_machine(&l.q.j)).count();
            machines.push_back(c.declare_machine(&mut tete.q, &mut suite[..n]));
        }
    }
    let (mut commandes, mut essais) = (vec![], vec![]);
    let mut suite = lignes.into_iter().peekable();
    while let Some(mut lg) = suite.next() {
        let r = match debut(&lg.q.j) {
            "puce" | "broche" => continue,
            "table" => {
                let mut rangs = vec![];
                while suite.peek().is_some_and(|s| est_rang(&s.q.j)) {
                    rangs.extend(suite.next());
                }
                c.ligne_table(&mut lg.q, rangs)
            }
            "machine" => {
                let mut l = vec![];
                while suite.peek().is_some_and(|s| dans_machine(&s.q.j)) {
                    l.extend(suite.next());
                }
                if let Some(m) = machines.pop_front().flatten() {
                    c.passages(m, lg.q.j[1].p, l);
                }
                continue;
            }
            _ if est_passage(&lg.q.j) => faute(lg.q.j[0].p, format!("« {} » doit suivre une ligne « machine ».", lg.q.j[0].s), "Par exemple « machine FEU = Q1, Q0 »."),
            "groupe" => c.ligne_groupe(&mut lg.q),
            "variable" => c.ligne_variable(&mut lg.q),
            "essai" => {
                essais.push(lg.q);
                continue;
            }
            _ if lg.q.j[0].t != T::Nom && !lg.q.est("/") => faute(lg.q.j[0].p, format!("Une ligne ne peut pas commencer par « {} ».", lg.q.j[0].s), ""),
            _ => {
                let avant = |s: &'static str| lg.q.j.iter().position(|x| x.t == T::Signe(s));
                let egal = [avant("="), avant(":="), avant("==")].into_iter().flatten().min().unwrap_or(usize::MAX);
                if avant(".").is_some_and(|p| p < egal) {
                    commandes.push(lg.q);
                    continue;
                }
                c.ligne_equation(&mut lg.q)
            }
        };
        c.garde(r);
    }
    for mut q in commandes {
        let r = c.ligne_commande(&mut q);
        c.garde(r);
    }
    let essais: Vec<Essai> = essais.into_iter().filter_map(|mut q| { let r = c.ligne_essai(&mut q); c.garde(r) }).collect();
    let mode = controle(&mut c, mem);
    if !c.diag.iter().any(|d| d.grave == Gravite::Erreur) {
        c.finit_machines();
    }

    let horloge = if c.sorties.iter().any(|o| o.reg) { c.f.clk } else { 0 };
    let oe = if mode == Mode::Registre { c.f.oe } else { 0 };
    // tant qu'une équation est fautive, inutile d'annoncer des broches sans emploi
    if !c.diag.iter().any(|d| d.grave == Gravite::Erreur) {
        for s in c.signaux.clone() {
            if !s.vu && !s.sortie && s.b != horloge && s.b != oe && c.f.reservee(s.b).is_none() {
                c.dit(Gravite::Avis, s.j, format!("« {} » (broche {}) ne sert dans aucune équation.", s.nom, s.b), "");
            }
        }
    }
    c.sorties.sort_by_key(|o| std::cmp::Reverse(o.b));
    c.diag.sort_by_key(|d| (d.grave == Gravite::Avis, d.l, d.c));
    Analyse { puce: c.puce, erreurs: c.diag.iter().filter(|d| d.grave == Gravite::Erreur).count(), signaux: c.signaux, groupes: c.groupes, variables: c.variables.into_iter().map(|v| v.0).collect(), machines: c.machines, sorties: c.sorties, diag: c.diag, mode, horloge, essais }
}

/* ---------- changement de nom ---------- */

/// Ce que le texte veut dire, sans les noms.
type Sens = (&'static str, usize, Vec<(u8, bool, bool)>, Vec<(usize, bool, E, [Option<E>; 4])>, Vec<Essai>);
fn sens(a: Analyse) -> Sens {
    let e = |k: Option<Commande>| k.map(|k| k.e);
    (a.puce.nom, a.erreurs, a.signaux.iter().map(|s| (s.b, s.bas, s.sortie)).collect(), a.sorties.into_iter().map(|o| (o.s, o.reg, o.e, [e(o.valide), e(o.horloge), e(o.raz), e(o.rau)])).collect(), a.essais)
}

/// Remplace un nom partout, sauf dans les remarques. Une plage qui le contient est coupée : E2..E4 devient E2, CS, E4.
pub fn renomme(texte: &str, ancien: &str, nouveau: &str, mem: &mut Memoire) -> Result<String, String> {
    let (k, n) = (cle(ancien), cle(nouveau));
    if ancien == nouveau {
        return Ok(texte.to_string());
    }
    if !matches!(decoupe(nouveau, 0).as_deref(), Ok([j]) if j.t == T::Nom && j.s == nouveau) {
        let mot = operateur(&n).is_some();
        return Err(if mot { format!("« {nouveau} » est un mot du langage, il ne peut pas servir de nom.") } else { "Un nom commence par une lettre, puis des lettres, des chiffres ou « _ », sans espace.".into() });
    }
    let avant = analyse(texte, mem);
    if RESERVES.contains(&n.as_str()) {
        return Err(format!("« {nouveau} » est un mot du langage, il ne peut pas servir de nom."));
    }
    if n != k && avant.signaux.iter().map(|s| &s.nom).chain(avant.groupes.iter().map(|g| &g.nom)).chain(&avant.variables).any(|x| cle(x) == n) {
        return Err(format!("Le nom « {nouveau} » est déjà pris."));
    }

    let mut lignes = vec![];
    for (l, t) in texte.split('\n').enumerate() {
        let Ok(j) = decoupe(t, l) else { return Err(format!("Corrige d'abord la ligne {} : elle contient un signe inconnu.", l + 1)) };
        let tete = if j.is_empty() { "" } else { debut(&j) };
        if j.is_empty() || tete == "puce" || est_rang(&j) && !est_autres(&j) {
            lignes.push(t.to_string());
            continue;
        }
        let signe = |i: usize, s: &str| matches!(j.get(i).map(|x| x.t), Some(T::Signe(x)) if x == s);
        let (mut r, mut fait) = (String::new(), 0);
        let mut i = (!tete.is_empty() || est_autres(&j)) as usize;
        while i < j.len() {
            let (a, av) = (&j[i], i.wrapping_sub(1));
            i += 1;
            // après un point, une commande ; après « = » dans un essai, Z veut dire coupée
            if a.t != T::Nom || signe(av, ".") || tete == "essai" && signe(av, "=") && cle(&a.s) == "z" {
                continue;
            }
            let plage = match (signe(i, ".."), j.get(i + 1).filter(|b| b.t == T::Nom)) {
                (true, Some(b)) => match (numero(&a.s), numero(&b.s)) {
                    (Some((x, m)), Some((y, n))) if cle(x) == cle(y) && m.abs_diff(n) < 64 => Some((x, m, n, b.fin)),
                    _ => None,
                },
                _ => None,
            };
            let (neuf, fin) = if let Some((x, m, n, fin)) = plage {
                i += 2;
                let noms: Vec<String> = (0..=m.abs_diff(n)).map(|d| format!("{x}{}", if m > n { m - d } else { m + d })).collect();
                let Some(p) = noms.iter().position(|x| cle(x) == k) else { continue };
                let bout = |l: &[String]| match l { [] => None, [a] => Some(a.clone()), [a, .., b] => Some(format!("{a}..{b}")) };
                let barre = if signe(av, "/") { ", /" } else { ", " };
                ([bout(&noms[..p]), Some(nouveau.to_string()), bout(&noms[p + 1..])].into_iter().flatten().collect::<Vec<_>>().join(barre), fin)
            } else if cle(&a.s) == k {
                (nouveau.to_string(), a.fin)
            } else {
                continue;
            };
            r += &t[fait..a.fin - a.s.len()];
            r += &neuf;
            fait = fin;
        }
        lignes.push(r + &t[fait..]);
    }
    let neuf = lignes.join("\n");
    let apres = analyse(&neuf, mem);
    if let Some((g, _)) = avant.groupes.iter().zip(&apres.groupes).find(|(g, h)| g.poids != h.poids && g.sig.iter().any(|i| cle(&avant.signaux[*i].nom) == k)) {
        if sens(avant.clone()) != sens(apres) {
            return Err(format!("Le groupe « {} » tire ses valeurs des numéros de ses noms : garde le même début et le même numéro.", g.nom));
        }
    } else if sens(avant) != sens(apres) {
        return Err("Ce nom changerait le sens du texte, choisis-en un autre.".into());
    }
    Ok(neuf)
}

/// Mode de la puce, broches interdites, réduction et place disponible.
fn controle(c: &mut Contexte, mem: &mut Memoire) -> Mode {
    let f = c.f;
    let mut lus = BTreeSet::new();
    for o in &c.sorties {
        reduction::support(&o.e, &mut lus);
        for k in [&o.valide, &o.horloge, &o.raz, &o.rau].into_iter().flatten() {
            reduction::support(&k.e, &mut lus);
        }
    }
    let reg = c.sorties.iter().any(|o| o.reg);
    let trois = c.sorties.iter().any(|o| o.valide.is_some());
    let directe = |c: &Contexte, i: usize| !c.sorties.iter().any(|o| o.s == i && o.reg);
    // sorties directes relues, et broches de sortie employées comme entrées
    let relus: Vec<usize> = lus.iter().copied().filter(|i| f.sortie(c.signaux[*i].b).is_some()).collect();
    let bloque = |c: &mut Contexte, l: Vec<usize>| {
        for i in l {
            let s = c.signaux[i].clone();
            c.erreur(s.j, format!("« {} » ne peut pas être relu sur la broche {} dans ce montage.", s.nom, s.b), "Échange-le avec une sortie qui n'est relue nulle part.");
        }
    };
    let aux_bouts = |c: &Contexte| relus.iter().copied().filter(|i| f.bouts.contains(&c.signaux[*i].b) && directe(c, *i)).collect::<Vec<_>>();
    let mode = if !f.v8 {
        let l = aux_bouts(c);
        bloque(c, l);
        for (b, role) in f.pris {
            if let Some(s) = c.signaux.iter().position(|s| s.b == *b).filter(|i| lus.contains(i)) {
                let s = c.signaux[s].clone();
                c.erreur(s.j, format!("La broche {b} est réservée par la puce ({role}), « {} » ne peut pas servir d'entrée.", s.nom), "");
            }
        }
        Mode::Unique
    } else if reg {
        for b in [f.clk, f.oe] {
            if let Some(s) = lus.iter().map(|i| c.signaux[*i].clone()).find(|s| s.b == b) {
                let aide = "Déplace ce signal sur une autre entrée.";
                if b == f.clk { c.erreur(s.j, format!("La broche {b} (« {} ») sert d'horloge dès qu'une sortie utilise « := ».", s.nom), aide) } else { c.erreur(s.j, format!("La broche {b} (« {} ») sert à valider les sorties dès qu'une sortie utilise « := ».", s.nom), aide) }
            }
        }
        Mode::Registre
    } else if trois || relus.iter().any(|i| c.signaux[*i].sortie || f.milieu.contains(&c.signaux[*i].b)) {
        let l = aux_bouts(c);
        bloque(c, l);
        Mode::Complexe
    } else {
        Mode::Simple
    };

    // commandes permises par la famille
    let mut fautes: Vec<Faute> = vec![];
    for o in c.sorties.iter().filter(|o| o.reg) {
        let mut non = |k: &Option<Commande>, msg: String, aide: &str| if let Some(k) = k { fautes.push(Faute { j: k.j, msg, aide: aide.into() }) };
        if f.v8 {
            non(&o.valide, format!("« {} » a une mémoire : sur la {}, c'est la broche {} qui valide ces sorties.", o.nom, f.nom, f.oe), "Une équation « .valide » marche seulement sur les sorties directes.");
        }
        if f.remise == Remise::Aucune {
            for k in [&o.raz, &o.rau] {
                non(k, format!("La {} n'a pas de remise commandée par une équation.", f.nom), "Mets-la dans l'équation, par exemple Q := non RAZ et (...).");
            }
        }
        if !f.horloge_propre() {
            non(&o.horloge, format!("Sur la {}, l'horloge arrive toujours par la broche {}.", f.nom, f.clk), "");
        } else if o.horloge.is_none() {
            fautes.push(Faute { j: o.j, msg: format!("« {} » n'a pas d'horloge : sur la {}, chaque sortie à mémoire a la sienne.", o.nom, f.nom), aide: format!("Ajoute par exemple {}.horloge = H.", o.nom) });
        }
    }
    // remises communes : la même pour toutes les bascules
    if f.remise == Remise::Commune {
        type Acces = fn(&Sortie) -> &Option<Commande>;
        for (quoi, lit) in [("raz", (|o: &Sortie| &o.raz) as Acces), ("rau", |o: &Sortie| &o.rau)] {
            let Some(m) = c.sorties.iter().find_map(|o| lit(o).clone()) else { continue };
            for o in c.sorties.iter().filter(|o| o.reg) {
                match lit(o) {
                    None => fautes.push(Faute { j: o.j, msg: format!("Sur la {}, « .{quoi} » agit sur toutes les mémoires à la fois, donc aussi sur « {} ».", f.nom, o.nom), aide: format!("Ajoute-la à la ligne « .{quoi} ».") }),
                    Some(k) if k.e != m.e => fautes.push(Faute { j: k.j, msg: format!("Sur la {}, « .{quoi} » est la même pour toutes les mémoires.", f.nom), aide: "Garde une seule équation.".into() }),
                    _ => {}
                }
            }
        }
    }
    for x in fautes {
        c.erreur(x.j, x.msg, x.aide);
    }

    let mut sorties = std::mem::take(&mut c.sorties);
    for o in &mut sorties {
        // une ligne de la matrice sert à valider la sortie, sauf en mode simple et pour les mémoires des 16V8 et 20V8
        o.max = f.sortie(o.b).unwrap() - (mode == Mode::Complexe || mode == Mode::Registre && !o.reg) as u8;
        o.ecrits = reduction::compte(&o.e, false);
        let bas = c.signaux[o.s].bas;
        if !o.rate {
            match mem.reduit(&o.e) {
                None => {
                    o.rate = true;
                    c.erreur(o.j, format!("« {} » est trop compliquée pour être réduite.", o.nom), "Passe par une sortie intermédiaire.");
                }
                Some(r) => {
                    let place = o.max as usize;
                    // 22V10 et voisines : la remise agit avant l'inverseur de sortie, on garde donc le sens direct tant qu'il tient
                    let direct = o.reg && f.remise == Remise::Commune && (r.direct.len() <= place || o.raz.is_some() || o.rau.is_some());
                    o.inverse = !direct && r.inverse.len() < r.direct.len();
                    o.termes = if o.inverse { r.inverse } else { r.direct };
                    if o.termes.len() > place {
                        c.erreur(o.j, format!("« {} » demande {} termes après réduction, la broche {} en offre {place}.", o.nom, o.termes.len(), o.b), "Sors une partie de l'équation sur une broche libre, puis relis-la.");
                    }
                }
            }
        }
        // mise sous tension : bascule à 0, donc broche à 1 sauf si l'inverseur vient après la bascule
        o.depart = o.reg && if f.remise == Remise::Commune { o.inverse } else { !bas };
        for (quoi, k) in [("valide", &mut o.valide), ("horloge", &mut o.horloge), ("raz", &mut o.raz), ("rau", &mut o.rau)] {
            let Some(k) = k else { continue };
            match mem.reduit(&k.e) {
                Some(r) if r.direct.len() <= 1 => k.produit = r.direct.into_iter().next(),
                _ => c.erreur(k.j, format!("« {}.{quoi} » doit tenir en un seul terme, sans « ou ».", o.nom), "Sors le « ou » sur une broche libre, puis relis-la."),
            }
        }
    }
    c.sorties = sorties;
    mode
}
