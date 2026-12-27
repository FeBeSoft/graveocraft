//! Relevé d'une GAL par ses broches, sur un TOP853 simulé : 40 broches, une GAL faite de fusibles, et la trace de tout ce qui enverrait une tension de trop.
use std::io::{self, Read, Write};
use std::sync::{Arc, Mutex};
use top853_core::releve::{analyse, numeros, Releve};
use top853_core::{init_like_topwin, Link, Result, Top853};

#[path = "../../crates/logigal/tests/puce/mod.rs"]
mod puce;
use puce::{lit_jed, Puce};

/// Une broche par bit : bit 0 = ZIF 1.
type Niveaux = u64;
/// Les 20 broches de la GAL, ZIF 11 à 30.
const VINGT: Niveaux = 0x3f_ff_fc_00;
/// Ses entrées, ZIF 11 à 19 et 21.
const ENTREES: Niveaux = 0x17_fc00;
const fn bit(p: u8) -> Niveaux {
    1 << (p - 1)
}

struct Carte {
    gal: Puce,
    contacts: Niveaux,
    alimentation: [u8; 5],
    /// la GAL tire ses broches vers le haut plus fort que le programmateur vers le bas
    tire_haut: bool,
    odr: Niveaux,
    entree: Niveaux,
    fil: Niveaux,
    vpp: u8,
    vpp_volts: u8,
    vcc: bool,
    alimentee: usize,
    masse: bool,
    horloge: bool,
    /// une sortie de la GAL a été imposée
    conflit: bool,
    fautes: Vec<String>,
    tampon: Vec<u8>,
    rx: Vec<u8>,
}
impl Carte {
    fn neuve(texte: &str) -> Carte {
        Carte {
            gal: gal(texte),
            contacts: VINGT,
            alimentation: [1, 1, 0, 0, 0],
            tire_haut: false,
            odr: 0,
            entree: 0,
            fil: 0,
            vpp: 0,
            vpp_volts: 0,
            vcc: false,
            alimentee: 0,
            masse: false,
            horloge: true,
            conflit: false,
            fautes: vec![],
            tampon: vec![],
            rx: vec![],
        }
    }
    /// Recalcule toutes les broches après une commande.
    fn vit(&mut self) {
        self.fil = self.odr;
        if !self.vcc || !self.masse {
            return;
        }
        let ext: Vec<bool> = (0..30)
            .map(|b| {
                let z = if b > 0 { bit(b + 10) } else { 0 };
                self.odr & z != 0 || self.entree & z != 0 && self.tire_haut
            })
            .collect();
        self.gal.pose(&ext);
        let avant = std::mem::replace(&mut self.horloge, ext[1]);
        if ext[1] && !avant {
            self.gal.front(&ext);
        }
        let (v, coupee, ..) = self.gal.broches(&ext);
        for b in 12..20 {
            let z = bit(b as u8 + 10);
            if self.entree & z == 0 {
                self.conflit |= !coupee[b];
            } else if v[b] {
                self.fil |= z;
            } else {
                self.fil &= !z;
            }
        }
    }
    fn commande(&mut self, c: &[u8]) {
        match c[0] {
            0x08 if c[1] > 0 => self.odr |= bit(c[1]),
            0x09 if c[1] > 0 => self.odr &= !bit(c[1]),
            0x0b if (0x16..=0x1a).contains(&c[1]) => {
                let n = if self.vpp == 20 { self.contacts } else { self.fil };
                self.tampon.push((n >> (8 * (c[1] - 0x16))) as u8);
            }
            0x11..=0x13 => {
                for (i, p) in (9..=33).filter(|p| *p != 20).skip((c[0] - 0x11) as usize * 8).take(8).enumerate() {
                    if c[1] >> i & 1 == 1 {
                        self.odr |= bit(p);
                    } else {
                        self.odr &= !bit(p);
                    }
                }
            }
            0x07 => {
                assert!(self.tampon.len() <= 64, "tampon du programmateur dépassé");
                let mut b = std::mem::take(&mut self.tampon);
                b.resize(64, 0xff);
                self.rx.extend(b);
            }
            0x0e => match c[1] {
                0x0f => self.vpp_volts = c[2],
                0x14 => {
                    self.vpp = c[2];
                    // seul usage permis : 5,0 V sur ZIF 20, le test des contacts
                    if c[2] != 0 && (c[2] != 20 || self.vpp_volts != 0x32 || self.masse || self.vcc) {
                        self.fautes.push(format!("VPP {} sur ZIF {}", self.vpp_volts, c[2]));
                    }
                }
                0x15 => {
                    let pretes = self.entree >> 21 & 0xff == 0xff && (self.entree | self.odr) & ENTREES == 0;
                    if c[2] == 30 && (!pretes || !self.masse || self.vpp_volts != 0) {
                        self.fautes.push("GAL alimentée avant que ses broches soient prêtes".into());
                    }
                    if c[2] != 0 && c[2] != 30 {
                        self.fautes.push(format!("VCC sur ZIF {}", c[2]));
                    }
                    self.vcc = c[2] == 30;
                    self.alimentee += usize::from(self.vcc);
                    self.tampon.clear();
                }
                0x16 => self.masse = c[2] == 20,
                0x1f => self.tampon.extend(self.alimentation),
                0x1a => self.entree |= bit(c[2]),
                0x1b => self.entree &= !bit(c[2]),
                _ => {}
            },
            _ => {}
        }
        self.vit();
    }
}
struct Faux(Arc<Mutex<Carte>>);
impl Read for Faux {
    fn read(&mut self, b: &mut [u8]) -> io::Result<usize> {
        let mut c = self.0.lock().unwrap();
        let n = b.len().min(c.rx.len());
        b[..n].copy_from_slice(&c.rx[..n]);
        c.rx.drain(..n);
        Ok(n)
    }
}
impl Write for Faux {
    fn write(&mut self, b: &[u8]) -> io::Result<usize> {
        if b.starts_with(&[0x0e, 0x2d]) {
            return Ok(b.len());
        }
        let mut c = self.0.lock().unwrap();
        for q in b.chunks(64) {
            let mut i = 0;
            while i < q.len() {
                let n = match q[i] {
                    0x08 | 0x09 | 0x0b | 0x11..=0x13 | 0x3e => 2,
                    0x0e => 4,
                    0x0a | 0x57 => 3,
                    _ => 1,
                };
                assert!(i + n <= q.len(), "commande coupée entre deux paquets");
                c.commande(&q[i..i + n]);
                i += n;
            }
        }
        Ok(b.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
impl Link for Faux {
    fn available(&mut self) -> io::Result<usize> {
        Ok(self.0.lock().unwrap().rx.len())
    }
}

fn jed(texte: &str) -> String {
    let a = logigal::langage::analyse(texte, &mut Default::default());
    assert_eq!(a.erreurs, 0, "{texte}");
    logigal::jed::jed(&a).unwrap()
}
fn gal(texte: &str) -> Puce {
    Puce::neuve(lit_jed(&jed(texte)))
}
/// Joue le relevé, puis vérifie que rien d'interdit n'est parti et que tout est coupé.
fn joue(c: Carte, avant: impl FnOnce(&mut Top853)) -> (Result<Releve>, Carte) {
    let c = Arc::new(Mutex::new(c));
    let mut d = Top853::with_link(Box::new(Faux(c.clone())), Box::new(|_, _| {}));
    init_like_topwin(&mut d).unwrap();
    avant(&mut d);
    let (mut f, controle) = (0.0, d.contact_check);
    let r = analyse(&mut d, |x| {
        assert!(x >= f && x <= 1.0, "la jauge recule : {f} puis {x}");
        f = x;
    });
    assert!(r.is_err() || f == 1.0);
    assert_eq!(d.contact_check, controle);
    drop(d);
    let c = Arc::into_inner(c).unwrap().into_inner().unwrap();
    assert!(c.fautes.is_empty(), "{:?}", c.fautes);
    assert!(!c.vcc && c.vpp == 0 && c.odr & VINGT == 0);
    (r, c)
}
/// Les deux GAL se comportent pareil quelles que soient leurs 18 broches.
fn compare(texte: &str, refait: &str) {
    let (mut a, mut b) = (gal(texte), gal(refait));
    for k in (0..1u32 << 18).step_by(5) {
        let ext: Vec<bool> = (0..30)
            .map(|p| match p {
                1..=9 => k >> (p - 1) & 1 == 1,
                11..=19 => k >> (p - 2) & 1 == 1,
                _ => true,
            })
            .collect();
        a.pose(&ext);
        b.pose(&ext);
        let ((v, z, ..), (w, y, ..)) = (a.broches(&ext), b.broches(&ext));
        assert_eq!((&v[12..20], &z[12..20]), (&w[12..20], &y[12..20]), "{k:b}\n{texte}\n{refait}");
    }
}

const DECODEUR: &str = include_str!("../../crates/logigal/exemples/fr/1-decodeur.lgl");
const AFFICHEUR: &str = include_str!("../../crates/logigal/exemples/fr/2-afficheur.lgl");
const COMPTEUR: &str = include_str!("../../crates/logigal/exemples/fr/3-compteur.lgl");
/// Broche 15 en entrée, une sortie coupée relue par une autre.
const COUPEE: &str = "puce ATF16V8B\nbroche 2 = A\nbroche 3 = B\nbroche 4 = C\nbroche 15 = D\nbroche 13 = X\nbroche 14 = Y\nbroche 19 = Z\nX = A oux B\nX.valide = C\nY = X et D\nZ = non A ou D\n";

#[test]
fn le_releve_redonne_la_meme_gal() {
    for t in [DECODEUR, AFFICHEUR] {
        let (r, _) = joue(Carte::neuve(t), |_| {});
        compare(t, &r.unwrap().lgl().unwrap());
    }
}

#[test]
fn une_sortie_coupee_et_une_broche_en_entree_sont_reconnues() {
    let r = joue(Carte::neuve(COUPEE), |_| {}).0.unwrap();
    assert_eq!((r.sorties(), numeros(r.entrees), numeros(r.libres)), (vec![13, 14, 19], vec![15], vec![12, 16, 17, 18]));
    compare(COUPEE, &r.lgl().unwrap());
}

/// L'essai du 27/12/2026 sur une vraie ATF16V8B : même nombre de mesures, mêmes fusibles, aucune sortie contrariée.
#[test]
fn l_afficheur_se_retrouve_fusible_par_fusible() {
    for tire_haut in [false, true] {
        let (r, c) = joue(Carte { tire_haut, ..Carte::neuve(AFFICHEUR) }, |_| {});
        let r = r.unwrap();
        assert_eq!((r.mesures, r.sorties(), numeros(r.libres)), (17120, (13..=19).collect(), vec![12]));
        assert!(lit_jed(&jed(&r.lgl().unwrap())).f == lit_jed(&jed(AFFICHEUR)).f);
        assert!(!c.conflit);
    }
}

#[test]
fn une_gal_a_memoires_ou_muette_est_refusee() {
    assert!(joue(Carte::neuve(COMPTEUR), |_| {}).0.unwrap_err().to_string().contains("mémoires"));
    let muette = "puce ATF16V8B\nbroche 2 = A\nbroche 19 = S\nS = A ou non A\n";
    assert!(joue(Carte::neuve(muette), |_| {}).0.unwrap_err().to_string().contains("aucune sortie"));
}

/// Puce absente ou mal enfoncée, même si le contrôle des contacts est coupé dans les réglages ; alimentation refusée.
#[test]
fn une_gal_mal_placee_n_est_pas_alimentee() {
    for contacts in [0, VINGT & !bit(14)] {
        let (r, c) = joue(Carte { contacts, ..Carte::neuve(AFFICHEUR) }, |d| d.contact_check = false);
        assert!(r.is_err() && c.alimentee == 0);
    }
    let (r, c) = joue(Carte { alimentation: [1, 0, 0, 0, 0], ..Carte::neuve(AFFICHEUR) }, |_| {});
    assert!(r.unwrap_err().to_string().contains("alimentation") && c.alimentee == 1);
}

#[test]
fn l_annulation_coupe_tout() {
    let (r, c) = joue(Carte::neuve(AFFICHEUR), |d| d.cancel.store(true, std::sync::atomic::Ordering::Relaxed));
    assert!(matches!(r, Err(top853_core::Error::Cancelled)) && c.alimentee == 1);
}

/// Une opération précédente (AT89C2051, 93C66) laisse des broches relâchées : le programmateur les reprend.
#[test]
fn les_broches_relachees_avant_sont_reprises() {
    let (r, _) = joue(Carte::neuve(AFFICHEUR), |d| d.stream(&[0x0e, 0x1a, 14, 0, 0x0e, 0x1a, 18, 0, 0x0e, 0x1a, 21, 0], "").unwrap());
    assert_eq!(r.unwrap().sorties().len(), 7);
}
