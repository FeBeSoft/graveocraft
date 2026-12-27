//! Simulation sur les termes retenus, donc sur ce qui ira dans la puce. Toutes les valeurs sont logiques : 1 = actif, même sur une broche à barre.
use crate::langage::{Analyse, Attendu, Commande, Sortie};
use crate::reduction::Produit;
use serde::Serialize;

#[derive(Clone, Debug, Default)]
pub struct Etat {
    /// valeur imposée de l'extérieur, par signal
    ext: Vec<bool>,
    /// contenu de la mémoire, par sortie
    q: Vec<bool>,
    /// dernière valeur de l'horloge propre, par sortie
    clk: Vec<bool>,
    pub vue: Vue,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Vue {
    /// valeur sur la broche, par signal
    pub v: Vec<bool>,
    /// sortie coupée
    pub z: Vec<bool>,
    /// faux : le montage oscille
    pub stable: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct Verdict {
    pub l: usize,
    pub bon: bool,
    /// signal et valeur attendue : "0", "1" ou "Z"
    pub faux: Vec<(usize, &'static str)>,
    pub vue: Vue,
}

fn vrai(p: &Produit, v: &[bool]) -> bool {
    p.iter().all(|(i, x)| v[*i] == *x)
}
fn actif(k: &Option<Commande>, v: &[bool]) -> bool {
    k.as_ref().and_then(|k| k.produit.as_ref()).is_some_and(|p| vrai(p, v))
}
fn somme(o: &Sortie, v: &[bool]) -> bool {
    o.termes.iter().any(|t| vrai(t, v)) != o.inverse
}

impl Etat {
    pub fn neuf(a: &Analyse) -> Etat {
        let mut e = Etat { ext: vec![false; a.signaux.len()], q: a.sorties.iter().map(|o| o.depart).collect(), clk: vec![], vue: Vue::default() };
        e.repos(a);
        e.amorce(a);
        e
    }
    /// Nouvel état après une modification du texte : ce qui porte le même nom garde sa valeur.
    pub fn reprend(&self, avant: &Analyse, a: &Analyse) -> Etat {
        let mut e = Etat::neuf(a);
        for (i, s) in a.signaux.iter().enumerate() {
            if let Some(k) = avant.signaux.iter().position(|x| x.nom == s.nom && x.bas == s.bas && x.sortie == s.sortie) {
                e.ext[i] = self.ext[k];
            }
        }
        for (i, o) in a.sorties.iter().enumerate() {
            if let Some(k) = avant.sorties.iter().position(|x| x.nom == o.nom && x.reg && o.reg && x.depart == o.depart) {
                e.q[i] = self.q[k];
            }
        }
        e.amorce(a);
        e
    }
    /// Entrées à 0, sauf la broche de validation, active.
    fn repos(&mut self, a: &Analyse) {
        let oe = a.broche_oe();
        for (x, s) in self.ext.iter_mut().zip(&a.signaux) {
            *x = s.b == oe && s.bas;
        }
    }
    /// Relève les horloges sans y voir de front.
    fn amorce(&mut self, a: &Analyse) {
        self.clk = vec![true; a.sorties.len()];
        self.pose(a);
    }
    pub fn impose(&mut self, a: &Analyse, s: usize, v: bool) {
        if let Some(x) = self.ext.get_mut(s) {
            *x = v;
            self.pose(a);
        }
    }

    /// Valeurs relues par la matrice et valeurs des broches, sorties directes stabilisées.
    fn directes(&mut self, a: &Analyse) -> Vec<bool> {
        let ra = a.famille().horloge_propre();
        let oe = a.broche_oe();
        let permis = a.signaux.iter().position(|s| s.b == oe).is_none_or(|i| self.ext[i] == a.signaux[i].bas);
        let mut v = self.ext.clone();
        let mut relu = v.clone();
        let mut z = vec![false; v.len()];
        self.vue.stable = false;
        for _ in 0..60 {
            let avant = relu.clone();
            for (k, o) in a.sorties.iter().enumerate() {
                let val = if o.reg { self.q[k] } else { somme(o, &avant) };
                let ouvre = o.valide.is_none() || actif(&o.valide, &avant);
                let ouvre = ouvre && (permis || !(o.reg || ra));
                v[o.s] = if ouvre { val } else { self.ext[o.s] };
                z[o.s] = !ouvre;
                relu[o.s] = if o.reg && !ra { self.q[k] } else { v[o.s] };
            }
            if relu == avant {
                self.vue.stable = true;
                break;
            }
        }
        self.vue.v = v;
        self.vue.z = z;
        relu
    }
    /// Laisse le montage se stabiliser, remises et horloges propres comprises.
    pub fn pose(&mut self, a: &Analyse) {
        let ra = a.famille().horloge_propre();
        for _ in 0..80 {
            let v = self.directes(a);
            let mut q = self.q.clone();
            for (k, o) in a.sorties.iter().enumerate().filter(|(_, o)| o.reg) {
                let c = actif(&o.horloge, &v);
                let monte = c && !self.clk[k];
                self.clk[k] = c;
                q[k] = match (actif(&o.raz, &v), ra && actif(&o.rau, &v)) {
                    (true, false) => false,
                    (false, true) => true,
                    // 20RA10 : les deux à la fois rendent la mémoire transparente
                    (true, true) => somme(o, &v),
                    _ if monte => somme(o, &v),
                    _ => q[k],
                };
            }
            if q == self.q {
                return;
            }
            self.q = q;
        }
        self.vue.stable = false;
    }
    /// Front de l'horloge commune.
    pub fn front(&mut self, a: &Analyse) {
        let v = self.directes(a);
        for (k, o) in a.sorties.iter().enumerate().filter(|(_, o)| o.reg) {
            self.q[k] = actif(&o.rau, &v) || somme(o, &v);
        }
        self.pose(a);
    }
}

/// Rejoue les essais écrits dans le texte, dans l'ordre, à partir de la mise sous tension.
pub fn essais(a: &Analyse) -> Vec<Verdict> {
    let mut e = Etat::neuf(a);
    let mut horloges = std::collections::BTreeSet::new();
    a.sorties.iter().filter_map(|o| o.horloge.as_ref()).for_each(|k| crate::reduction::support(&k.e, &mut horloges));
    a.essais.iter().map(|t| {
        e.repos(a);
        t.met.iter().for_each(|(i, v)| e.ext[*i] = *v);
        if !horloges.is_empty() {
            // les horloges propres passent d'abord à 0, une fois les autres entrées en place
            horloges.iter().for_each(|i| e.ext[*i] = false);
            e.pose(a);
        }
        for (i, v) in &t.met {
            e.ext[*i] = *v;
            if let Some(k) = a.sorties.iter().position(|o| o.s == *i && o.reg) {
                e.q[k] = *v;
            }
        }
        e.pose(a);
        if t.horloge {
            e.front(a);
        }
        let faux: Vec<_> = t.attend.iter().filter(|(i, x)| match x { Attendu::Coupee => !e.vue.z[*i], Attendu::Niveau(x) => e.vue.z[*i] || e.vue.v[*i] != *x })
            .map(|(i, x)| (*i, match x { Attendu::Coupee => "Z", Attendu::Niveau(true) => "1", Attendu::Niveau(false) => "0" })).collect();
        Verdict { l: t.l, bon: faux.is_empty() && e.vue.stable, faux, vue: e.vue.clone() }
    }).collect()
}

/// Au-delà, la table complète n'est plus calculée d'un coup : on la demande sortie par sortie.
pub const ENTREES_MAX: usize = 14;
const LIGNES_MAX: usize = 2048;

/// Table de vérité, en niveaux lus sur les broches.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Table {
    /// signaux dont dépendent les sorties, dans l'ordre du texte
    pub entrees: Vec<usize>,
    pub sorties: Vec<usize>,
    /// entrées (`0`, `1`, ou `-` si elle ne change rien) puis sorties (`0`, `1`, `Z` coupée, `?` sans valeur sûre)
    pub lignes: Vec<(String, String)>,
    /// lignes avant la limite d'affichage
    pub total: usize,
    pub groupee: bool,
    /// trop d'entrées : aucune ligne
    pub trop: bool,
}

/// Signaux dont dépend une sortie, sorties directes relues comprises jusqu'aux vraies entrées.
fn remonte(a: &Analyse, s: usize, vus: &mut Vec<usize>) {
    let Some(o) = a.sorties.iter().find(|o| o.s == s) else { return };
    let commandes = [&o.valide, &o.raz, &o.rau].into_iter().filter_map(|k| k.as_ref()?.produit.as_ref());
    for (i, _) in o.termes.iter().chain(commandes).flatten() {
        if !vus.contains(i) {
            vus.push(*i);
            if a.sorties.iter().any(|x| x.s == *i && !x.reg) {
                remonte(a, *i, vus);
            }
        }
    }
}

/// Toutes les combinaisons d'entrées, pour une sortie ou pour toutes. Une sortie à mémoire donne sa valeur après le front d'horloge.
/// `groupee` : réunit les lignes qu'une entrée ne change pas ; sans choix, seulement si la table est longue.
pub fn table(a: &Analyse, seule: Option<usize>, groupee: Option<bool>) -> Table {
    let mut sorties: Vec<_> = a.sorties.iter().map(|o| o.s).filter(|s| seule.is_none_or(|x| x == *s)).collect();
    sorties.sort_unstable();
    let mut entrees = vec![];
    sorties.iter().for_each(|s| remonte(a, *s, &mut entrees));
    // une sortie directe toujours ouverte se déduit des autres signaux
    entrees.retain(|i| !a.sorties.iter().any(|o| o.s == *i && !o.reg && o.valide.is_none()));
    entrees.sort_unstable();
    let n = entrees.len();
    let groupee = n > 11 || groupee.unwrap_or(n > 6);
    let mut t = Table { entrees, sorties, groupee, ..Default::default() };
    if a.erreurs > 0 || n > ENTREES_MAX {
        t.trop = a.erreurs == 0;
        return t;
    }
    let mut e = Etat::neuf(a);
    let valeurs: Vec<String> = (0..1usize << n).map(|c| ligne(a, &mut e, &t, c)).collect();
    t.lignes = reunit(&valeurs, groupee);
    t.total = t.lignes.len();
    t.lignes.truncate(LIGNES_MAX);
    t
}

fn ligne(a: &Analyse, e: &mut Etat, t: &Table, cas: usize) -> String {
    let ra = a.famille().horloge_propre();
    // un montage qui se relit peut garder son ancien état : on part de tout à 0, puis de tout à 1
    let [bas, haut] = [false, true].map(|depart| {
        a.sorties.iter().filter(|o| !o.reg).for_each(|o| e.ext[o.s] = depart);
        for (k, i) in t.entrees.iter().enumerate() {
            let v = (cas >> (t.entrees.len() - 1 - k) & 1 == 1) != a.signaux[*i].bas;
            e.ext[*i] = v;
            if let Some(k) = a.sorties.iter().position(|o| o.s == *i && o.reg) {
                e.q[k] = v;
            }
        }
        let relu = e.directes(a);
        t.sorties.iter().map(|s| {
            let o = a.sorties.iter().find(|o| o.s == *s).unwrap();
            let v = match (actif(&o.raz, &relu), actif(&o.rau, &relu)) {
                _ if !o.reg => e.vue.v[*s],
                (true, true) if ra => somme(o, &relu),
                (true, _) => false,
                (_, true) => true,
                _ => somme(o, &relu),
            };
            match (e.vue.stable, e.vue.z[*s]) {
                (false, _) => '?',
                (_, true) => 'Z',
                _ if v != a.signaux[*s].bas => '1',
                _ => '0',
            }
        }).collect::<String>()
    });
    bas.chars().zip(haut.chars()).map(|(x, y)| if x == y { x } else { '?' }).collect()
}

/// Lignes d'une table dont la première entrée est le poids fort.
fn reunit(valeurs: &[String], groupee: bool) -> Vec<(String, String)> {
    if let [v] = valeurs {
        return vec![(String::new(), v.clone())];
    }
    let (g, d) = valeurs.split_at(valeurs.len() / 2);
    let (g, d) = (reunit(g, groupee), reunit(d, groupee));
    let mets = |c: char, l: Vec<(String, String)>| l.into_iter().map(move |(e, s)| (format!("{c}{e}"), s));
    if groupee && g == d { mets('-', g).collect() } else { mets('0', g).chain(mets('1', d)).collect() }
}
