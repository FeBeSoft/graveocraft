//! GAL 16V8 et 20V8 : lecture seule des fusibles (relevé sur les captures de l'ATF16V8B et de la GAL20V8B).
//!
//! Sous tension de lecture, la GAL se lit ligne par ligne : numéro de ligne sur 6 broches, front bas de STB
//! (ZIF 21), puis un bit par coup d'horloge (ZIF 18). La ligne 61 (protection) et la ligne 63 (effacement)
//! ne sont jamais demandées, et rien ici n'écrit dans la puce.

use crate::session::{all, check_power, powered, prepare, Socket};
use crate::{LogKind, Result, Top853, PIN_HIGH, READ_BUFFER};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Chip {
    /// fusibles par ligne de la matrice : 32 (16V8) ou 40 (20V8)
    pub width: usize,
    /// tension de lecture en dixièmes de volt
    pub vpp: u8,
}
pub const ATF16V8B: Chip = Chip { width: 32, vpp: 120 };
pub const GAL20V8B: Chip = Chip { width: 40, vpp: 140 };

/// Ligne de configuration, la même pour les deux familles : 82 bits.
const CONFIG: u8 = 60;
const LINES_PER_TRANSFER: usize = 4;

/// Ce qui change dans le support entre les deux familles.
struct Wiring {
    socket: Socket,
    vcc: u8,
    vpp: u8,
    /// broche de sortie des données, et son bit dans un échantillon `03`
    sdo: u8,
    bit: u8,
}

impl Chip {
    /// Nombre de fusibles, numérotés comme dans un fichier JEDEC.
    pub fn fuses(self) -> usize {
        self.width * 64 + 146
    }
    /// Octets rendus par `read` : le fusible 0 est le bit 0 du premier octet.
    pub fn size(self) -> usize {
        self.fuses().div_ceil(8)
    }
    fn wiring(self) -> Wiring {
        if self.width == 32 {
            Wiring { socket: Socket { pins: 20, pin1: 11, nc: &[] }, vcc: 30, vpp: 12, sdo: 22, bit: 0x10 }
        } else {
            Wiring { socket: Socket { pins: 24, pin1: 9, nc: &[] }, vcc: 32, vpp: 10, sdo: 23, bit: 0x20 }
        }
    }
    /// Numéro de ligne sur les ports 11, 12 et 13, puis front bas de STB.
    fn select(self, row: u8) -> Vec<u8> {
        let (p11, p13, idle) = if self.width == 32 {
            ((row >> 1 & 15) << 4, (row & 1) << 2, 0x18)
        } else {
            ((row >> 1 & 7) << 2 | (row >> 4 & 1) << 7, (row & 1) << 3, 0x28)
        };
        let p12 = idle | row >> 5;
        vec![0x11, p11, 0x13, p13, 0x12, p12, 0x12, p12 & !8, 0x12, p12, 0x0e, 0x1a, self.wiring().sdo, 0]
    }
    /// Lignes à lire, avec les fusibles dans l'ordre où la puce les sort.
    fn lines(self) -> Vec<(u8, Vec<usize>)> {
        let w = self.width;
        // après la matrice : polarités (8), signature (64), AC1 (8), termes actifs (64), SYN, AC0
        let base = w * 64;
        let (sign, ac1, terms, syn, ac0) = (base + 8, base + 72, base + 80, base + 144, base + 145);
        let mut v: Vec<(u8, Vec<usize>)> = (0..w).map(|r| (r as u8, (0..64).map(|k| k * w + r).collect())).collect();
        let mut c: Vec<usize> = (base..base + 4).collect();
        c.push(ac0);
        c.extend(ac1..ac1 + 4);
        c.extend(terms..syn);
        c.extend(ac1 + 4..terms);
        c.push(syn);
        c.extend(base + 4..sign);
        v.push((CONFIG, c));
        v.push((w as u8, (sign..ac1).collect()));
        v
    }
}

fn up(dev: &mut Top853, c: Chip) -> Result<()> {
    let w = c.wiring();
    // une broche sans contact fausserait le numéro de ligne sous 12 ou 14 V : lecture refusée
    prepare(dev, c.vpp, Some(&w.socket), true)?;
    dev.stream(&all(PIN_HIGH), "broches relâchées")?;
    dev.raw(&format!("0e15{:02x}00", w.vcc), "VCC")?;
    dev.raw("1b1b1a", "")?;
    check_power(dev)?;
    dev.raw(&format!("0e14{:02x}00", w.vpp), &format!("{} V sur la broche {}", c.vpp / 10, w.vpp - w.socket.pin1 + 1))?;
    dev.raw("1b1b1b", "attente 30 ms")
}
fn down(dev: &mut Top853) -> Result<()> {
    dev.raw("0e140000", "tension de lecture coupée")?;
    dev.raw("0e150000", "VCC coupé")
}

/// Lit tous les fusibles, signature et configuration comprises.
pub fn read(dev: &mut Top853, c: Chip, mut progress: impl FnMut(f32), mut block: impl FnMut(usize, &[u8])) -> Result<Vec<u8>> {
    let (lines, bit) = (c.lines(), c.wiring().bit);
    let mut out = vec![0; c.size()];
    powered(
        dev,
        |d| up(d, c),
        |d| {
            let mut done = 0;
            for part in lines.chunks(LINES_PER_TRANSFER) {
                d.check_cancel()?;
                let mut cmd = vec![];
                // le tampon du programmateur contient 64 échantillons
                let slices: Vec<&[usize]> = part.iter().flat_map(|(_, f)| f.chunks(64)).collect();
                for (row, fuses) in part {
                    cmd.extend(c.select(*row));
                    for s in fuses.chunks(64) {
                        cmd.extend([0x03, 0x08, 18, 0x09, 18].repeat(s.len()));
                        cmd.push(READ_BUFFER);
                    }
                }
                let r = d.transaction(&cmd, slices.len(), "lecture", 8000, false)?;
                for (samples, s) in r.chunks(64).zip(slices) {
                    for (v, f) in samples.iter().zip(s) {
                        out[f / 8] |= u8::from(v & bit != 0) << (f % 8);
                    }
                }
                done += part.len();
                progress(done as f32 / lines.len() as f32);
            }
            Ok(())
        },
        down,
    )?;
    block(0, &out);
    if (0..c.fuses()).all(|f| out[f / 8] >> (f % 8) & 1 == 1) {
        dev.log(LogKind::Info, "Tous les fusibles sont à 1 : la GAL est vierge ou protégée en lecture".to_string());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::{sample, Model, Sim};

    fn content(c: Chip) -> Vec<u8> {
        let mut m = sample(c.size());
        *m.last_mut().unwrap() &= 3; // 2194 et 2706 fusibles : deux bits dans le dernier octet
        m
    }

    #[test]
    fn reads_every_fuse_of_both_families() {
        for (c, model, size, id_row) in [(ATF16V8B, Model::Gal16, 275, 32), (GAL20V8B, Model::Gal20, 339, 40)] {
            assert_eq!(c.size(), size);
            let want = content(c);
            let (sim, mut dev) = Sim::new(model, want.clone());
            let (mut last, mut got) = (0.0, vec![]);
            let back = read(&mut dev, c, |f| { assert!(f >= last); last = f }, |o, b| { assert_eq!(o, 0); got = b.to_vec() }).unwrap();
            assert!(back == want && got == want);
            assert_eq!(last, 1.0);
            // ni 61 (protection) ni 63 (effacement) : les seules lignes hors matrice sont la signature et la configuration
            let mut rows = sim.get().rows.clone();
            rows.sort_unstable();
            assert_eq!(rows, (0..=id_row).chain([60]).collect::<Vec<u8>>());
            sim.assert_clean();
        }
    }

    #[test]
    fn a_missing_contact_or_a_refused_supply_stops_before_the_high_voltage() {
        for bad_supply in [false, true] {
            let (sim, mut dev) = Sim::new(Model::Gal20, content(GAL20V8B));
            if bad_supply { sim.get().power_ok = false } else { sim.get().contacts[1] = 0xfb }
            assert!(read(&mut dev, GAL20V8B, |_| {}, |_, _| {}).is_err());
            assert!(sim.get().rows.is_empty());
            sim.assert_clean();
        }
    }
}
