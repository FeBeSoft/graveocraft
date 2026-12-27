//! LogiGAL : on décrit une GAL en français, la bibliothèque relève les fautes, réduit les équations, les simule et fabrique le .jed.
pub mod jed;
pub mod langage;
pub mod puces;
pub mod reduction;
pub mod relecture;
pub mod simulation;

use serde::Serialize;

/// Un texte ouvert dans l'éditeur, avec l'état de sa simulation.
#[derive(Default)]
pub struct Atelier {
    mem: langage::Memoire,
    courant: Option<(langage::Analyse, simulation::Etat)>,
}
#[derive(Serialize)]
pub struct Bilan<'a> {
    #[serde(flatten)]
    pub analyse: &'a langage::Analyse,
    pub essais: Vec<simulation::Verdict>,
    pub vue: &'a simulation::Vue,
}
/// Geste de l'utilisateur sur le brochage.
pub enum Geste {
    Niveau(usize, bool),
    Horloge,
    Repos,
}

impl Atelier {
    pub fn analyse(&mut self, texte: &str) -> Bilan<'_> {
        let a = langage::analyse(texte, &mut self.mem);
        let e = match self.courant.take() {
            Some((avant, e)) => e.reprend(&avant, &a),
            None => simulation::Etat::neuf(&a),
        };
        let essais = if a.erreurs > 0 { vec![] } else { simulation::essais(&a) };
        let (analyse, e) = self.courant.insert((a, e));
        Bilan { analyse, essais, vue: &e.vue }
    }
    /// Texte où `ancien` s'appelle `nouveau`, ou la raison du refus. L'analyse en cours n'est pas touchée.
    pub fn renomme(&mut self, texte: &str, ancien: &str, nouveau: &str) -> Result<String, String> {
        langage::renomme(texte, ancien, nouveau, &mut self.mem)
    }
    pub fn geste(&mut self, g: Geste) -> simulation::Vue {
        let Some((a, e)) = &mut self.courant else { return Default::default() };
        match g {
            Geste::Niveau(s, v) => e.impose(a, s, v),
            Geste::Horloge if a.horloge > 0 => e.front(a),
            Geste::Horloge => {}
            Geste::Repos => *e = simulation::Etat::neuf(a),
        }
        e.vue.clone()
    }
    /// Table de vérité d'une sortie ou de toutes.
    pub fn table(&self, sortie: Option<usize>, groupee: Option<bool>) -> simulation::Table {
        self.courant.as_ref().map(|(a, _)| simulation::table(a, sortie, groupee)).unwrap_or_default()
    }
    pub fn jed(&self) -> Result<String, String> {
        self.courant.as_ref().map_or(Err("Aucune équation pour le moment.".into()), |(a, _)| jed::jed(a))
    }
}

/// Montages prêts à essayer : (titre, texte).
pub const EXEMPLES_FR: [(&str, &str); 6] = [
    ("Décodeur d'adresses", include_str!("../exemples/fr/1-decodeur.lgl")),
    ("Afficheur 7 segments", include_str!("../exemples/fr/2-afficheur.lgl")),
    ("Compteur 4 bits", include_str!("../exemples/fr/3-compteur.lgl")),
    ("Feu tricolore, machine à états", include_str!("../exemples/fr/4-machine.lgl")),
    ("Registre 8 bits trois états", include_str!("../exemples/fr/5-registre.lgl")),
    ("Avec des erreurs", include_str!("../exemples/fr/6-fautes.lgl")),
];
pub const EXEMPLES_EN: [(&str, &str); 6] = [
    ("Address decoder", include_str!("../exemples/en/1-decodeur.lgl")),
    ("7-segment display", include_str!("../exemples/en/2-afficheur.lgl")),
    ("4-bit counter", include_str!("../exemples/en/3-compteur.lgl")),
    ("Traffic light, state machine", include_str!("../exemples/en/4-machine.lgl")),
    ("8-bit three-state register", include_str!("../exemples/en/5-registre.lgl")),
    ("With mistakes", include_str!("../exemples/en/6-fautes.lgl")),
];
