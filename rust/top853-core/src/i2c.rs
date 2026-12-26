//! EEPROM I²C 24Cxx, pilotées broche par broche (bit-banging) comme TopWin6.
//!
//! Puce à 8 broches en bas du support ZIF : GND = ZIF 20, VCC = ZIF 24,
//! A0/A1/A2 = ZIF 17/18/19, SDA = ZIF 21, SCL = ZIF 22, WP = ZIF 23.
//! L'horloge est ralentie (chaque commande d'horloge répétée 3 fois) : à la
//! vitesse de TopWin6, la 24C65 n'a pas le temps de présenter ses bits.

use crate::{hex, Error, LogKind, Result, Top853, PIN_HIGH, PIN_LOW, READ_BUFFER};

const SDA: u8 = 0x15;
const SCL: u8 = 0x16;
const LD: [u8; 2] = [PIN_LOW, SDA];
const HD: [u8; 2] = [PIN_HIGH, SDA];
const LC: [u8; 2] = [PIN_LOW, SCL];
const HC: [u8; 2] = [PIN_HIGH, SCL];
const SAMPLE: u8 = 0x03;
const SDA_IN: [u8; 4] = [0x0e, 0x1a, SDA, 0x00];
const SDA_OUT: [u8; 4] = [0x0e, 0x1b, SDA, 0x00];
use std::sync::atomic::{AtomicUsize, Ordering};

/// Ralentissement de l'horloge : chaque commande d'horloge est répétée `SLOW` fois (×2 minimum pour la 24C65).
static SLOW_FACTOR: AtomicUsize = AtomicUsize::new(3);
/// Règle le ralentissement de l'horloge I²C (2 à 8).
pub fn set_slow(n: usize) {
    SLOW_FACTOR.store(n.clamp(2, 8), Ordering::Relaxed);
}
#[allow(non_snake_case)]
fn SLOW() -> usize {
    SLOW_FACTOR.load(Ordering::Relaxed)
}

/// Description d'une 24Cxx : taille et nombre d'octets d'adresse.
#[derive(Debug, Clone, Copy)]
pub struct Chip {
    pub size: usize,
    /// 2 pour les 24C32 et plus ; 1 pour les 24C01 à 24C16 (bits de bloc dans l'octet de contrôle)
    pub addr_bytes: u8,
}

fn rep(out: &mut Vec<u8>, cmd: &[u8], n: usize) {
    for _ in 0..n {
        out.extend_from_slice(cmd);
    }
}
fn start(out: &mut Vec<u8>) {
    for c in [LD, HD, HC, LD, LC] {
        out.extend_from_slice(&c);
    }
}
fn stop(out: &mut Vec<u8>) {
    for c in [LD, HC, HD] {
        out.extend_from_slice(&c);
    }
}
fn byte_slow(out: &mut Vec<u8>, v: u8) {
    for k in (0..8).rev() {
        out.extend_from_slice(if (v >> k) & 1 == 1 { &HD } else { &LD });
        rep(out, &HC, SLOW());
        rep(out, &LC, SLOW());
    }
    // 9e coup d'horloge : SDA relâchée, la puce acquitte
    out.extend_from_slice(&HD);
    rep(out, &HC, SLOW());
    rep(out, &LC, SLOW());
}
fn address(out: &mut Vec<u8>, addr: usize, ab: u8, read: bool) {
    let ctl = if ab == 2 { 0xa0 } else { 0xa0 | ((((addr >> 8) & 7) as u8) << 1) };
    start(out);
    byte_slow(out, ctl);
    if ab == 2 {
        byte_slow(out, (addr >> 8) as u8);
    }
    byte_slow(out, (addr & 0xff) as u8);
    if read {
        start(out);
        byte_slow(out, ctl | 1);
    }
}

/// Lecture aléatoire d'un octet : 8 échantillons de SDA dans le tampon.
fn read_frame(out: &mut Vec<u8>, addr: usize, ab: u8) {
    address(out, addr, ab, true);
    out.extend_from_slice(&SDA_IN);
    for _ in 0..8 {
        rep(out, &LC, SLOW() - 1);
        rep(out, &HC, SLOW());
        out.push(SAMPLE);
        out.extend_from_slice(&LC);
    }
    stop(out);
    out.extend_from_slice(&SDA_OUT);
}

/// Écriture d'un octet puis attente du cycle interne (`wait_ms` × 1A ≈ 1 ms).
fn write_frame(out: &mut Vec<u8>, addr: usize, val: u8, ab: u8, wait_ms: usize) {
    address(out, addr, ab, false);
    byte_slow(out, val);
    stop(out);
    rep(out, &[0x1a], wait_ms);
}

/// 64 échantillons = 8 octets ; bit 3 de chaque échantillon = niveau de SDA.
fn decode(samples: &[u8]) -> [u8; 8] {
    let mut o = [0u8; 8];
    for (j, v) in o.iter_mut().enumerate() {
        for k in 0..8 {
            *v = (*v << 1) | u8::from(samples[j * 8 + k] & 0x08 != 0);
        }
    }
    o
}

fn power_up(dev: &mut Top853) -> Result<()> {
    dev.release()?;
    dev.raw("0e140000", "alimentations coupées")?;
    dev.raw("0e150000", "alimentations coupées")?;
    let low: Vec<u8> = (1..=40u8).flat_map(|i| [PIN_LOW, i]).collect();
    let high: Vec<u8> = (1..=40u8).flat_map(|i| [PIN_HIGH, i]).collect();
    dev.stream(&low, "toutes les broches à 0")?;
    dev.stream(&high, "toutes les broches relâchées")?;
    dev.raw("0e2c0000", "")?;
    dev.raw("0e161400", "GND sur ZIF 20")?;
    dev.raw("0e151800", "VCC sur ZIF 24")?;
    dev.raw("1b081809110912091309171a", "A0-A2 et WP à 0")?;
    dev.raw("1b", "attente 10 ms")?;
    let r = dev.transaction(&[0x0e, 0x1f, 0x00, 0x00, READ_BUFFER], 1, "contrôle avant opération", 4000, true)?;
    let h = hex(&r[..5]);
    dev.log(LogKind::Rx, format!("← {h}"));
    if r[..5] != [1, 1, 0, 0, 0] {
        dev.log(LogKind::Err, "Contrôle inattendu (TopWin6 obtient 01 01 00 00 00) - on continue");
    }
    Ok(())
}

fn power_down(dev: &mut Top853) -> Result<()> {
    dev.raw("0e150000", "VCC coupé")?;
    dev.raw("0918", "")?;
    dev.raw("0e140000", "")?;
    Ok(())
}

/// Exécute `f` entre la mise sous tension et la coupure, en mode silencieux.
fn powered<T>(dev: &mut Top853, f: impl FnOnce(&mut Top853) -> Result<T>) -> Result<T> {
    power_up(dev)?;
    dev.quiet = true;
    let r = f(dev);
    dev.quiet = false;
    let p = power_down(dev);
    let v = r?;
    p?;
    Ok(v)
}

/// Lit toute la puce. `progress` reçoit une fraction de 0 à 1.
/// `block(adresse, octets)` reçoit chaque bloc dès sa lecture.
pub fn read(dev: &mut Top853, chip: Chip, mut progress: impl FnMut(f32), mut block: impl FnMut(usize, &[u8])) -> Result<Vec<u8>> {
    let size = chip.size;
    let per_block = size.min(512); // 64 groupes de 8 octets = 4096 octets reçus
    powered(dev, |dev| {
        let mut out = vec![0u8; size];
        // amorce : un premier groupe de 8 octets, comme TopWin6
        let mut warm = Vec::new();
        for k in 0..8 {
            read_frame(&mut warm, k, chip.addr_bytes);
        }
        warm.push(READ_BUFFER);
        let w = dev.transaction(&warm, 1, "amorce", 5000, false)?;
        let b0 = decode(&w[..64])[0];
        dev.log(LogKind::Info, format!("Amorce OK (octet 0 = {b0:02X})"));
        for base in (0..size).step_by(per_block) {
            dev.check_cancel()?;
            let mut cmds = Vec::new();
            for a in (base..base + per_block).step_by(8) {
                for k in 0..8 {
                    read_frame(&mut cmds, a + k, chip.addr_bytes);
                }
                cmds.push(READ_BUFFER);
            }
            let s = dev.transaction(&cmds, per_block / 8, "lecture", 15_000, false)?;
            for g in 0..per_block / 8 {
                out[base + g * 8..base + g * 8 + 8].copy_from_slice(&decode(&s[g * 64..g * 64 + 64]));
            }
            block(base, &out[base..base + per_block]);
            progress((base + per_block) as f32 / size as f32);
            dev.log(LogKind::Info, format!("Bloc {base:04X}-{:04X} lu", base + per_block - 1));
        }
        Ok(out)
    })
}

/// Diagnostic : lit les 8 premiers octets et renvoie aussi les 64 échantillons bruts.
pub fn probe(dev: &mut Top853, chip: Chip) -> Result<(Vec<u8>, [u8; 8])> {
    powered(dev, |dev| {
        let mut warm = Vec::new();
        for k in 0..8 {
            read_frame(&mut warm, k, chip.addr_bytes);
        }
        warm.push(READ_BUFFER);
        let w = dev.transaction(&warm, 1, "sonde", 5000, false)?;
        let d = decode(&w[..64]);
        Ok((w[..64].to_vec(), d))
    })
}

/// Sonde le bus : renvoie les octets de contrôle (A0, A2 … AE) acquittés par la puce.
/// Aucune écriture : START, octet de contrôle, lecture de l'ACK, STOP.
pub fn scan(dev: &mut Top853) -> Result<Vec<u8>> {
    powered(dev, |dev| {
        let mut f = Vec::new();
        let ctls: Vec<u8> = (0..8u8).map(|b| 0xa0 | (b << 1)).collect();
        for &ctl in &ctls {
            start(&mut f);
            for k in (0..8).rev() {
                f.extend_from_slice(if (ctl >> k) & 1 == 1 { &HD } else { &LD });
                rep(&mut f, &HC, SLOW());
                rep(&mut f, &LC, SLOW());
            }
            f.extend_from_slice(&HD);
            f.extend_from_slice(&SDA_IN);
            rep(&mut f, &HC, SLOW());
            f.push(SAMPLE);
            f.extend_from_slice(&LC);
            f.extend_from_slice(&SDA_OUT);
            stop(&mut f);
        }
        f.push(READ_BUFFER);
        let w = dev.transaction(&f, 1, "recherche I²C", 5000, false)?;
        let acks: Vec<u8> = ctls.iter().zip(&w[..8]).filter(|(_, s)| *s & 0x08 == 0).map(|(c, _)| *c).collect();
        let h = hex(&w[..8]);
        dev.log(LogKind::Rx, format!("← ACK {h}"));
        Ok(acks)
    })
}

/// Écrit `data[a]` pour chaque adresse de `addrs` (octet par octet, comme TopWin6).
pub fn write(dev: &mut Top853, chip: Chip, data: &[u8], addrs: &[usize], wait_ms: usize, mut progress: impl FnMut(f32)) -> Result<()> {
    if data.len() < chip.size {
        return Err(Error::Other("tampon plus petit que la puce".into()));
    }
    powered(dev, |dev| {
        for (i, part) in addrs.chunks(64).enumerate() {
            dev.check_cancel()?;
            let mut cmds = Vec::new();
            for &a in part {
                write_frame(&mut cmds, a, data[a], chip.addr_bytes, wait_ms);
            }
            cmds.push(READ_BUFFER);
            dev.transaction(&cmds, 1, "écriture", 15_000, false)?;
            let done = (i * 64 + part.len()).min(addrs.len());
            progress(done as f32 / addrs.len() as f32);
            if i % 16 == 15 || done == addrs.len() {
                dev.log(LogKind::Info, format!("{done} / {} octets écrits", addrs.len()));
            }
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// La trame de lecture doit être identique à celle de la page web validée
    /// (start, A0, adrH, adrL, start, A1, SDA_IN, 8 bits, stop, SDA_OUT).
    #[test]
    fn read_frame_shape() {
        let mut v = Vec::new();
        read_frame(&mut v, 0x0123, 2);
        assert_eq!(&v[..10], &[9, 0x15, 8, 0x15, 8, 0x16, 9, 0x15, 9, 0x16]);
        assert_eq!(&v[v.len() - 4..], &SDA_OUT);
        let mut w = Vec::new();
        read_frame(&mut w, 0x0123, 1);
        // une adresse en moins (9 bits × 14 octets de commandes)
        assert_eq!(v.len() - w.len(), 9 * 14);
    }

    #[test]
    fn decode_bits() {
        let mut s = [0x50u8; 64];
        s[0] = 0x58; // MSB du premier octet
        s[63] = 0x58; // LSB du dernier
        assert_eq!(decode(&s), [0x80, 0, 0, 0, 0, 0, 0, 1]);
    }
}
