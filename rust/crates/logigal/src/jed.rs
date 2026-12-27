//! Pose des fusibles et fichier JEDEC. La carte des fusibles est celle de galette (Simon Frankau, licence MIT).
use crate::langage::{Analyse, Commande, Mode, Signal};
use crate::reduction::{support, Produit};
use galette::blueprint::{Active, Blueprint, PinMode};
use galette::chips::Chip;
use galette::gal::{self, Pin, Term};
use galette::{gal_builder, writer};

fn produit(p: &Produit, s: &[Signal]) -> Vec<Pin> {
    p.iter().map(|(i, v)| Pin { pin: s[*i].b as usize, neg: *v == s[*i].bas }).collect()
}
fn commande(k: &Option<Commande>, s: &[Signal]) -> Option<Term> {
    k.as_ref().map(|k| k.produit.as_ref().map_or(gal::false_term(0), |p| Term { line_num: 0, pins: vec![produit(p, s)] }))
}

/// Contenu du fichier .jed.
pub fn jed(a: &Analyse) -> Result<String, String> {
    if a.erreurs > 0 {
        return Err("Corrige d'abord les erreurs.".into());
    }
    if a.sorties.is_empty() {
        return Err("Aucune équation pour le moment.".into());
    }
    let chip = match a.puce.f {
        "16V8" => Chip::GAL16V8,
        "20V8" => Chip::GAL20V8,
        "22V10" => Chip::GAL22V10,
        "20RA10" => Chip::GAL20RA10,
        f => return Err(format!("Le .jed de la {f} n'est pas encore pris en charge.")),
    };
    let s = &a.signaux;
    let mut b = Blueprint::new(chip);
    let mut lus = std::collections::BTreeSet::new();
    for o in &a.sorties {
        let k = chip.pin_to_olmc(o.b as usize).ok_or("broche sans sortie")?;
        let bas = s[o.s].bas;
        // d'après le texte et non les termes réduits, pour choisir le même mode que l'analyse
        support(&o.e, &mut lus);
        [&o.valide, &o.horloge, &o.raz, &o.rau].into_iter().flatten().for_each(|k| support(&k.e, &mut lus));
        let m = &mut b.olmcs[k];
        m.active = if o.inverse == bas { Active::High } else { Active::Low };
        let genre = if o.reg { PinMode::Registered } else if o.valide.is_some() { PinMode::Tristate } else { PinMode::Combinatorial };
        m.output = Some((genre, Term { line_num: 0, pins: o.termes.iter().map(|t| produit(t, s)).collect() }));
        m.tri_con = commande(&o.valide, s);
        if chip == Chip::GAL20RA10 && o.reg {
            m.clock = commande(&o.horloge, s);
            // la bascule est suivie d'un inverseur : la remettre à 0 met la broche à 1
            let (zero, un) = (commande(&o.raz, s), commande(&o.rau, s));
            (m.arst, m.aprst) = if bas { (zero, un) } else { (un, zero) };
        } else if chip == Chip::GAL22V10 && o.reg {
            b.ar = commande(&o.raz, s).or(b.ar.take());
            b.sp = commande(&o.rau, s).or(b.sp.take());
        }
    }
    for i in lus {
        if let Some(k) = chip.pin_to_olmc(s[i].b as usize) {
            b.olmcs[k].feedback = true;
        }
    }
    let mut g = gal_builder::build(&b).map_err(|e| format!("Fusibles impossibles à poser : {}", e.code))?;
    if a.famille().v8 {
        let attendu = match a.mode { Mode::Registre => (false, true), Mode::Complexe => (true, true), _ => (true, false) };
        if (g.syn, g.ac0) != attendu {
            return Err("Le mode de la puce ne correspond pas à l'analyse.".into());
        }
        // une broche de sortie sans équation reste en entrée, sinon la puce la piloterait
        let n = b.olmcs.len();
        for (i, o) in b.olmcs.iter().enumerate() {
            if o.output.is_none() {
                g.ac1[n - 1 - i] = true;
            }
        }
    }
    let texte = writer::make_jedec(&writer::Config { gen_fuse: false, gen_chip: false, gen_pin: false, jedec_sec_bit: false }, &g);
    // en-tête à notre nom, puis somme de contrôle du fichier refaite
    let corps = &texte[texte.find("*F0").ok_or("carte des fusibles illisible")?..=texte.rfind('\x03').ok_or("carte des fusibles illisible")?];
    let t = format!("\x02\nGraveoCraft LogiGAL {}\nDevice: {}\nN fuse map: galette\n{corps}", env!("CARGO_PKG_VERSION"), a.puce.nom);
    let somme = t.bytes().fold(0u16, |s, b| s.wrapping_add(b as u16));
    Ok(format!("{t}{somme:04X}\n"))
}
