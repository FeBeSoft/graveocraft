//! Mémoires parallèles : EPROM 27C256 et 27C512, W27C512, Flash SST39SF0x0, EEPROM 28C64 et SRAM.
//! Séquences relevées sur TopWin6 le 26/12/2026.

use crate::session::{all, check_blank, check_power, check_size, high, low, powered, prepare, seq, to_program, Socket};
use crate::transport::Retention;
use crate::{from_hex, hex, Error, LogKind, Result, Top853, PIN_HIGH, PIN_LOW, READ_BUFFER};
use std::time::{Duration, Instant};

const BLOCK: usize = 1024;
/// Repos d'une SRAM après écriture : la TC551001 se relit mal si on enchaîne aussitôt.
const SRAM_REST_MS: u64 = 4500;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// 27C256, VPP 12,7 V
    Eprom,
    /// 27C512 : VPP 12,7 V sur la broche de /OE, effacement aux UV. Déduit de la 27C256 et de la W27C512, sans relevé.
    Eprom512,
    /// W27C512 : VPP et /OE sur la même broche, 12 V pour écrire, 14 V pour effacer
    W27,
    /// SST39SF010A / 020A / 040
    Flash,
    /// 28C64
    Eeprom,
    Sram,
}

#[derive(Debug, Clone, Copy)]
pub struct Chip {
    pub kind: Kind,
    pub size: usize,
}

type Block<'a> = &'a mut dyn FnMut(usize, &[u8]);
type Progress<'a> = &'a mut dyn FnMut(f32);

impl Chip {
    /// VPP arrive par la broche 22, celle de /OE.
    fn vpp_on_oe(&self) -> bool {
        matches!(self.kind, Kind::W27 | Kind::Eprom512)
    }
    fn wide(&self) -> bool {
        self.kind == Kind::Flash || (self.kind == Kind::Sram && self.size > 32768)
    }
    fn vcc(&self) -> String {
        format!("0e15{:02x}00", if self.wide() { 36 } else { 34 })
    }
    fn socket(&self) -> Socket {
        // broches NC selon la capacité : TopWin6 n'y voit pas de contact
        match (self.kind, self.wide()) {
            (Kind::Eeprom, _) => Socket { pins: 28, pin1: 7, nc: &[7, 32] },
            (Kind::Eprom | Kind::Eprom512 | Kind::W27, _) | (Kind::Sram, false) => Socket { pins: 28, pin1: 7, nc: &[] },
            _ if self.size <= 131_072 => Socket { pins: 32, pin1: 5, nc: &[5, 34] },
            _ if self.size <= 262_144 => Socket { pins: 32, pin1: 5, nc: &[5] },
            _ => Socket { pins: 32, pin1: 5, nc: &[] },
        }
    }
    /// Broches de A8 et plus, puis broches à laisser à 1.
    fn address_pins(&self) -> (&'static [u8], &'static [u8]) {
        match self.kind {
            Kind::Eprom => (&[31, 30, 27, 29, 8, 32, 33], &[7, 6, 34, 35, 5]),
            Kind::W27 | Kind::Eprom512 => (&[31, 30, 27, 29, 8, 32, 33, 7], &[6, 34, 35, 5]),
            Kind::Flash => (&[31, 30, 27, 29, 8, 32, 33, 7, 6, 34, 5], &[35]),
            Kind::Eeprom => (&[31, 30, 27, 29, 8], &[32, 7, 34, 33]),
            Kind::Sram => (&[31, 30, 27, 29, 8, 32, 7, 35, 6, 34, 5], &[33]),
        }
    }
    /// A0-A7 dans le compteur du programmateur, le reste broche par broche.
    fn address(&self, out: &mut Vec<u8>, a: usize) {
        out.extend_from_slice(&[0x11, (a as u8).reverse_bits()]);
        let (pins, idle) = self.address_pins();
        for (i, &p) in pins.iter().enumerate() {
            let bit = 1usize << (8 + i);
            out.extend_from_slice(&if bit >= self.size || a & bit != 0 { high(p) } else { low(p) });
        }
        for &p in idle {
            out.extend_from_slice(&high(p));
        }
    }
    /// Lecture de 1 Ko à partir de `a`, puce déjà sélectionnée.
    fn read_block(&self, a: usize) -> Vec<u8> {
        let mut c = Vec::new();
        self.address(&mut c, a);
        c.push(0x27);
        c
    }
    /// Relecture juste après l'écriture d'un bloc.
    fn read_back(&self, a: usize) -> Vec<u8> {
        let mut c = seq("0e190c00");
        self.address(&mut c, a);
        c.extend(seq(if self.kind == Kind::Flash { "L28 L26 27" } else { "L26 L28 27" }));
        c
    }
}

/// Envoie 1 à 4 lectures de 1 Ko ; le reste du bloc de 4096 octets est complété.
fn fetch(dev: &mut Top853, reads: &[Vec<u8>]) -> Result<Vec<u8>> {
    for r in reads {
        dev.stream(r, "lecture de 1 Ko")?;
    }
    let pad = (4 - reads.len()) * 16;
    if pad > 0 {
        dev.stream(&vec![READ_BUFFER; pad], "lectures de remplissage")?;
    }
    match dev.receive(4096, 10_000) {
        Ok(mut d) => {
            d.truncate(reads.len() * BLOCK);
            Ok(d)
        }
        Err(e) => {
            let _ = dev.resync();
            Err(e)
        }
    }
}

/// Met la puce sous tension, prête à être lue. `strict` : une broche sans contact arrête tout.
fn up(dev: &mut Top853, chip: Chip, writing: bool, strict: bool) -> Result<()> {
    let vpp = match chip.kind {
        Kind::Eprom | Kind::Eprom512 => 0x7f,
        Kind::W27 => 0x78,
        _ => 0,
    };
    prepare(dev, vpp, Some(&chip.socket()), strict)?;
    match chip.kind {
        Kind::Flash => dev.stream(&seq("L26 L28"), "")?,
        Kind::Eprom | Kind::Eprom512 | Kind::W27 if !writing => dev.stream(&seq("L26 L28"), "")?,
        Kind::Eeprom => dev.stream(&seq("H26 L28"), "")?,
        _ => {}
    }
    dev.raw(&chip.vcc(), "VCC")?;
    dev.raw("1b1a", "")?;
    check_power(dev)
}

fn select_read(dev: &mut Top853, chip: Chip) -> Result<()> {
    let mut c = seq("0e190c00");
    match chip.kind {
        Kind::Flash => {
            chip.address(&mut c, 0);
            c.extend(seq("L28 H26 L26"));
        }
        Kind::Eprom | Kind::Eprom512 | Kind::W27 | Kind::Eeprom => {
            chip.address(&mut c, 0);
            c.extend(seq("H35 L28 L26"));
        }
        Kind::Sram => {
            chip.address(&mut c, 0);
            c.extend(seq("L26 L28"));
        }
    }
    dev.stream(&c, "mode lecture")
}

fn read_all(dev: &mut Top853, chip: Chip, progress: Progress, block: Block) -> Result<Vec<u8>> {
    select_read(dev, chip)?;
    let mut out = Vec::with_capacity(chip.size);
    while out.len() < chip.size {
        dev.check_cancel()?;
        let base = out.len();
        let end = (base + 4 * BLOCK).min(chip.size);
        let d = fetch(dev, &(base..end).step_by(BLOCK).map(|a| chip.read_block(a)).collect::<Vec<_>>())?;
        block(base, &d);
        out.extend(d);
        progress(end as f32 / chip.size as f32);
    }
    dev.log(LogKind::Info, format!("{} Ko lus", chip.size / 1024));
    Ok(out)
}

/// Coupure : VPP d'abord. Les broches ne passent à 0 que si aucune ne commande une écriture.
fn down(dev: &mut Top853, chip: Chip, wrote: bool) -> Result<()> {
    dev.raw("0e140000", "VPP coupé")?;
    match chip.kind {
        Kind::Eprom => dev.stream(&all(PIN_LOW), "broches à 0")?,
        Kind::Flash | Kind::W27 | Kind::Eprom512 if !wrote => dev.stream(&all(PIN_LOW), "broches à 0")?,
        _ => dev.stream(&seq("H26"), "puce désélectionnée")?,
    }
    dev.raw("0e150000", "VCC coupé")?;
    dev.raw("0e150000", "")
}

/// Lit toute la puce ; `block(adresse, octets)` reçoit chaque bloc de 4 Ko dès sa lecture.
pub fn read(dev: &mut Top853, chip: Chip, mut progress: impl FnMut(f32), mut block: impl FnMut(usize, &[u8])) -> Result<Vec<u8>> {
    if chip.kind == Kind::Sram {
        return sram_read(dev, chip, &mut progress, &mut block);
    }
    read_with(dev, chip, false, &mut progress, &mut block)
}

fn read_with(dev: &mut Top853, chip: Chip, strict: bool, progress: Progress, block: Block) -> Result<Vec<u8>> {
    powered(dev, |d| up(d, chip, false, strict), |d| read_all(d, chip, progress, block), |d| down(d, chip, false))
}

/// Écrit `data[a]` pour chaque adresse de `addrs`, avec relecture de chaque bloc.
pub fn write(dev: &mut Top853, chip: Chip, data: &[u8], addrs: &[usize], mut progress: impl FnMut(f32)) -> Result<()> {
    check_size(data, chip.size)?;
    let mut need = vec![false; chip.size];
    match chip.kind {
        Kind::Eprom | Kind::Eprom512 | Kind::W27 | Kind::Flash => {
            // l'écriture ne sait que passer des bits de 1 à 0 : on relit avant de toucher à la puce
            let now = read_with(dev, chip, true, &mut |f| progress(f * 0.1), &mut |_, _| {})?;
            let remedy = if matches!(chip.kind, Kind::Eprom | Kind::Eprom512) { "efface-la aux UV" } else { "efface-la d'abord" };
            need = to_program(&now, data, addrs, remedy)?;
        }
        Kind::Eeprom | Kind::Sram => {
            for &a in addrs {
                *need.get_mut(a).ok_or_else(|| Error::Other(format!("adresse 0x{a:X} hors de la puce")))? = true;
            }
        }
    }
    let step = if chip.kind == Kind::Eeprom { 64 } else { BLOCK };
    let blocks: Vec<usize> = (0..chip.size).step_by(step).filter(|&b| need[b..b + step].contains(&true)).collect();
    if blocks.is_empty() {
        dev.log(LogKind::Info, "La puce contient déjà ces données");
        progress(1.0);
        return Ok(());
    }
    if chip.kind == Kind::Sram {
        return sram_write(dev, chip, data, &need, &blocks, &mut progress);
    }
    let from = if chip.kind == Kind::Eeprom { 0.0 } else { 0.1 };
    let tries = if matches!(chip.kind, Kind::Eprom | Kind::Eprom512 | Kind::W27) { 10 } else { 3 };
    powered(
        dev,
        |d| {
            up(d, chip, true, true)?;
            if chip.kind == Kind::Eprom {
                d.stream(&seq("H26 1b 1a"), "")?;
                check_power(d)?;
            }
            Ok(())
        },
        |d| {
            for (i, &base) in blocks.iter().enumerate() {
                let mut left: Vec<usize> = (base..base + step).filter(|&a| need[a]).collect();
                for attempt in 1.. {
                    d.check_cancel()?;
                    write_block(d, chip, data, base, &left)?;
                    let back = fetch(d, &[chip.read_back(base)])?;
                    left.retain(|&a| back[a - base] != data[a]);
                    let Some(&a) = left.first() else { break };
                    if attempt == tries {
                        return Err(Error::Other(format!("l'octet 0x{a:04X} ne se programme pas (lu {:02X}, attendu {:02X}) après {tries} essais", back[a - base], data[a])));
                    }
                }
                progress(from + (1.0 - from) * (i + 1) as f32 / blocks.len() as f32);
            }
            Ok(())
        },
        |d| down(d, chip, true),
    )?;
    dev.log(LogKind::Info, format!("{} blocs de {step} octets écrits et relus", blocks.len()));
    Ok(())
}

/// Écrit les octets `todo` (triés) d'un bloc.
#[allow(clippy::needless_range_loop)]
fn write_block(dev: &mut Top853, chip: Chip, data: &[u8], base: usize, todo: &[usize]) -> Result<()> {
    let mut c = Vec::new();
    match chip.kind {
        Kind::Eprom | Kind::Eprom512 | Kind::W27 => {
            c.extend(seq("H26 0e190f00"));
            chip.address(&mut c, base);
            c.extend(seq("H26 H26 H28"));
            dev.stream(&c, "bloc")?;
            if chip.vpp_on_oe() {
                dev.raw("0e141c00", "VPP sur la broche 22")?;
            } else {
                dev.raw("0e140700", "VPP sur la broche 1")?;
            }
            c = vec![0x1b];
            for a in base..base + BLOCK {
                // FF ne programme rien : octets déjà bons ou non demandés
                c.extend_from_slice(&[0x12, if todo.binary_search(&a).is_ok() { data[a] } else { 0xff }]);
                c.extend(seq("L26 L26 19 H26 28"));
            }
            dev.stream(&c, "programmation de 1 Ko")?;
            dev.raw("0e140000", "VPP coupé")?;
            // /OE partage la broche de VPP : on la laisse redescendre avant de relire
            if chip.vpp_on_oe() { dev.raw("1b1b", "attente 20 ms") } else { Ok(()) }
        }
        Kind::Flash => {
            c.extend(seq("H26 0e190f00"));
            chip.address(&mut c, base);
            c.extend(seq("L26 H28"));
            for &a in todo {
                c.extend(seq("29aa 2a55 29a0"));
                chip.address(&mut c, a);
                c.extend_from_slice(&[0x12, data[a], 0x2b, 0, 0, 0, 0, 0]);
            }
            dev.stream(&c, "programmation de 1 Ko")
        }
        Kind::Eeprom => {
            c.extend(seq("0e190f00"));
            chip.address(&mut c, base);
            c.extend(seq("L26 H28"));
            for a in base..base + 64 {
                if todo.binary_search(&a).is_ok() {
                    c.extend_from_slice(&[0x12, data[a]]);
                    c.extend(seq("H28 L26 L33 H33 H26 L28 1a1a1a1a1a1a1a1a1a1a"));
                }
                c.push(0x28);
            }
            c.extend([0x1b; 5]);
            dev.stream(&c, "écriture de 64 octets")
        }
        Kind::Sram => {
            c.extend(high(33));
            chip.address(&mut c, base);
            c.extend(seq("L26 H28"));
            for a in base..base + BLOCK {
                if todo.binary_search(&a).is_ok() {
                    c.extend_from_slice(&[0x12, data[a], 0x2c]);
                }
                c.push(0x28);
            }
            c.extend(seq("H26 L28"));
            dev.stream(&c, "écriture de 1 Ko")
        }
    }
}

/// Efface toute la puce (Flash, W27C512) puis contrôle qu'elle est vierge.
pub fn erase(dev: &mut Top853, chip: Chip, mut progress: impl FnMut(f32)) -> Result<()> {
    if chip.kind == Kind::W27 {
        return w27_erase(dev, chip, &mut progress);
    }
    if chip.kind != Kind::Flash {
        return Err(Error::Other("cette puce ne s'efface pas par une commande".into()));
    }
    let p: Progress = &mut progress;
    let back = powered(
        dev,
        |d| {
            prepare(d, 0, Some(&chip.socket()), true)?;
            d.stream(&all(PIN_LOW), "broches à 0")?;
            d.stream(&all(PIN_HIGH), "broches relâchées")?;
            d.raw(&chip.vcc(), "VCC")?;
            d.raw("1b", "")?;
            d.raw("1a", "")?;
            check_power(d)
        },
        |d| {
            let mut c = Vec::new();
            chip.address(&mut c, 0);
            c.extend(seq("0e190f00 H28 L26 29aa 2a55 2980 29aa 2a55 2910"));
            d.stream(&c, "effacement")?;
            d.log(LogKind::Info, "Effacement en cours…");
            d.wait(4100, 0.05, 0.5, p);
            // coupure et remise sous tension avant de relire, comme TopWin6
            d.stream(&seq("H26"), "")?;
            d.raw("0e150000", "VCC coupé")?;
            d.wait(900, 0.5, 0.6, p);
            d.stream(&seq("L26 L28"), "")?;
            d.raw(&chip.vcc(), "VCC")?;
            d.raw("1b1a", "")?;
            check_power(d)?;
            read_all(d, chip, &mut |f| p(0.6 + 0.4 * f), &mut |_, _| {})
        },
        |d| down(d, chip, false),
    )?;
    check_blank(&back)
}

/// Impulsions d'effacement avant abandon (fiche technique Winbond).
const W27_TRIES: u32 = 20;

/// Effacement électrique : 14 V sur /OE et A9, adresses à 0, données à FF, /CE à 0 pendant 100 ms.
fn w27_erase(dev: &mut Top853, chip: Chip, p: Progress) -> Result<()> {
    powered(
        dev,
        |d| {
            up(d, chip, true, true)?;
            w27_identify(d, chip)
        },
        |d| {
            d.log(LogKind::Info, "Effacement en cours…");
            for i in 0..W27_TRIES {
                d.check_cancel()?;
                // l'essai habituel occupe la jauge, les suivants se partagent la fin
                let (from, to) = if i == 0 { (0.0, 0.9) } else { (0.9 + 0.1 * (i - 1) as f32 / W27_TRIES as f32, 0.9 + 0.1 * i as f32 / W27_TRIES as f32) };
                let mut c = seq("H26 0e190f00");
                chip.address(&mut c, 0);
                c.extend(seq("12ff H28 H30"));
                d.stream(&c, "effacement")?;
                w27_volts(d, chip, "8c")?;
                d.raw("0e141c00", "14 V sur la broche 22")?;
                d.raw("0e141e00", "14 V sur la broche 24")?;
                d.stream(&seq("1b L26 1c H26"), "impulsion de 100 ms")?;
                d.wait(150, from, from + (to - from) * 0.1, p);
                d.raw("0e140000", "VPP coupé")?;
                w27_volts(d, chip, "78")?;
                let back = read_all(d, chip, &mut |f| p(from + (to - from) * (0.1 + 0.9 * f)), &mut |_, _| {})?;
                match check_blank(&back) {
                    Err(e) if i + 1 == W27_TRIES => return Err(e),
                    Err(_) => {}
                    Ok(()) => break,
                }
            }
            p(1.0);
            Ok(())
        },
        |d| down(d, chip, true),
    )
}

/// Règle VPP, sortie coupée. Ce réglage coupe aussi VCC : on le redonne, comme TopWin6 avant sa relecture.
fn w27_volts(dev: &mut Top853, chip: Chip, v: &str) -> Result<()> {
    dev.raw("0e0f0000", "")?;
    dev.raw(&"1b".repeat(25), "attente 250 ms")?;
    dev.raw(&format!("0e0f{v}00"), "réglage de VPP")?;
    dev.raw("1b1b1b", "attente 30 ms")?;
    dev.raw(&chip.vcc(), "VCC")?;
    dev.raw("1b1a", "")?;
    check_power(dev)
}

/// Identifiant du fabricant puis de la puce, avec 12 V sur A9. Il renseigne le journal sans rien bloquer.
fn w27_identify(dev: &mut Top853, chip: Chip) -> Result<()> {
    let mut c = seq("H26 0e190c00");
    chip.address(&mut c, 0);
    c.extend(seq("H30 L28"));
    dev.stream(&c, "")?;
    dev.raw("0e141e00", "12 V sur la broche 24")?;
    // la commande 03 lit le bus de données sans toucher aux adresses ; 11 80 met A0 à 1
    let r = dev.transaction(&from_hex("1b 091a 1b 03 1180 1b 03 081a 07"), 1, "identifiant", 4000, false);
    dev.raw("0e140000", "VPP coupé")?;
    dev.raw("1b1b", "attente 20 ms")?;
    let id = r?;
    if id[..2] == [0xda, 0x08] {
        dev.log(LogKind::Ok, "Identifiant DA 08 : W27C512 reconnue");
    } else {
        dev.log(LogKind::Info, format!("Identifiant lu : {} (DA 08 attendu pour une W27C512)", hex(&id[..2])));
    }
    Ok(())
}

/// Remet en service une SRAM restée sous 2,5 V.
fn sram_resume(dev: &mut Top853, chip: Chip, dir: &str) -> Result<()> {
    dev.raw("0e133200", "VCC = 5,0 V")?;
    dev.raw("1b", "")?;
    dev.stream(&seq(&format!("H33 H26 L28 {dir}")), "")?;
    dev.raw(&chip.vcc(), "VCC")?;
    dev.raw("1b1b1a", "")?;
    check_power(dev)
}

/// Laisse la SRAM sous 2,5 V ; en cas d'échec, tout est coupé.
fn sram_end<T>(dev: &mut Top853, chip: Chip, written: Option<Instant>, r: Result<T>) -> Result<T> {
    dev.quiet = false;
    dev.stream(&seq("H26 L28"), "puce au repos")?;
    dev.retention = Some(Retention { size: chip.size, written });
    if r.is_err() {
        dev.release()?;
        return r;
    }
    dev.raw("0e131900", "SRAM gardée sous 2,5 V")?;
    dev.raw("1b", "")?;
    r
}

fn sram_kept(dev: &Top853, chip: Chip) -> Option<Retention> {
    dev.retention.filter(|r| r.size == chip.size)
}

fn sram_first(dev: &mut Top853, chip: Chip, writing: bool) -> Result<()> {
    prepare(dev, 0, Some(&chip.socket()), writing)?;
    dev.stream(&all(PIN_LOW), "broches à 0")?;
    dev.raw("1c", "attente 100 ms")?;
    // la puce est désélectionnée avant de recevoir VCC
    sram_resume(dev, chip, if writing { "0e190f00" } else { "0e190c00" })
}

fn sram_read(dev: &mut Top853, chip: Chip, progress: Progress, block: Block) -> Result<Vec<u8>> {
    let mut from = 0.0;
    let kept = sram_kept(dev, chip);
    if let Some(t) = kept.and_then(|k| k.written) {
        let rest = Duration::from_millis(SRAM_REST_MS).saturating_sub(t.elapsed()).as_millis() as u64;
        from = 0.3;
        for i in 0..rest.div_ceil(100) {
            dev.check_cancel()?;
            dev.wait(100, from * i as f32 / 45.0, from * (i + 1) as f32 / 45.0, progress);
        }
    }
    let r = match kept {
        Some(_) => sram_resume(dev, chip, "0e190c00"),
        None => sram_first(dev, chip, false),
    };
    dev.quiet = true;
    let r = r.and_then(|()| read_all(dev, chip, &mut |f| progress(from + (1.0 - from) * f), block));
    sram_end(dev, chip, None, r)
}

fn sram_write(dev: &mut Top853, chip: Chip, data: &[u8], need: &[bool], blocks: &[usize], progress: Progress) -> Result<()> {
    let r = match sram_kept(dev, chip) {
        Some(_) => sram_resume(dev, chip, "0e190f00"),
        None => sram_first(dev, chip, true),
    };
    dev.quiet = true;
    let r = r.and_then(|()| {
        for (i, &base) in blocks.iter().enumerate() {
            dev.check_cancel()?;
            let todo: Vec<usize> = (base..base + BLOCK).filter(|&a| need[a]).collect();
            write_block(dev, chip, data, base, &todo)?;
            progress((i + 1) as f32 / blocks.len() as f32);
        }
        Ok(())
    });
    let r = sram_end(dev, chip, Some(Instant::now()), r);
    if r.is_ok() {
        dev.log(LogKind::Info, "SRAM gardée sous tension : son contenu disparaît à la prochaine opération sur une autre puce ou à la déconnexion");
    }
    r
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::{sample, Model, Sim};

    const EPROM: Chip = Chip { kind: Kind::Eprom, size: 32768 };
    const E512: Chip = Chip { kind: Kind::Eprom512, size: 65536 };
    const W27: Chip = Chip { kind: Kind::W27, size: 65536 };
    const FLASH: Chip = Chip { kind: Kind::Flash, size: 131_072 };
    const EEPROM: Chip = Chip { kind: Kind::Eeprom, size: 8192 };
    const SRAM: Chip = Chip { kind: Kind::Sram, size: 32768 };

    fn every(c: Chip) -> Vec<usize> {
        (0..c.size).collect()
    }
    fn text(e: Error) -> String {
        e.to_string()
    }

    #[test]
    fn every_kind_reads_back_its_content() {
        for (chip, model) in [
            (EPROM, Model::Eprom),
            (E512, Model::Eprom512),
            (W27, Model::W27),
            (FLASH, Model::Flash),
            (Chip { size: 524_288, ..FLASH }, Model::Flash),
            (EEPROM, Model::Eeprom),
        ] {
            let mem = sample(chip.size);
            let (sim, mut dev) = Sim::new(model, mem.clone());
            let mut seen = vec![0; chip.size];
            let mut steps = vec![];
            let got = read(&mut dev, chip, |f| steps.push(f), |o, b| seen[o..o + b.len()].copy_from_slice(b)).unwrap();
            assert!(got == mem && seen == mem, "{chip:?}");
            assert_eq!(steps.len(), chip.size / 4096, "une avancée de la jauge par bloc de 4 Ko");
            assert!(steps.is_sorted() && steps.last() == Some(&1.0));
            sim.assert_clean();
        }
    }

    #[test]
    fn blank_eprom_and_flash_are_programmed() {
        for (chip, model) in [(W27, Model::W27), (E512, Model::Eprom512), (EPROM, Model::Eprom), (FLASH, Model::Flash)] {
            let want = sample(chip.size);
            let (sim, mut dev) = Sim::new(model, vec![0xff; chip.size]);
            let mut steps = vec![];
            write(&mut dev, chip, &want, &every(chip), |f| steps.push(f)).unwrap();
            assert!(sim.get().mem == want, "{chip:?}");
            assert!(steps.len() > chip.size / 1024 && steps.is_sorted());
            sim.assert_clean();
        }
    }

    #[test]
    fn programming_never_touches_a_chip_that_is_not_blank() {
        for (chip, model) in [(W27, Model::W27), (E512, Model::Eprom512), (EPROM, Model::Eprom), (FLASH, Model::Flash)] {
            let mut mem = vec![0xff; chip.size];
            mem[0x1234] = 0;
            let (sim, mut dev) = Sim::new(model, mem.clone());
            let e = text(write(&mut dev, chip, &vec![0x55; chip.size], &every(chip), |_| {}).unwrap_err());
            assert!(e.contains("0x1234") && e.contains("efface-la"), "{e}");
            assert!(sim.get().mem == mem);
            assert_eq!(sim.get().written, 0);
            sim.assert_clean();
        }
    }

    #[test]
    fn only_requested_bytes_change() {
        for (chip, model) in [(W27, Model::W27), (E512, Model::Eprom512), (EPROM, Model::Eprom), (FLASH, Model::Flash), (EEPROM, Model::Eeprom)] {
            let (sim, mut dev) = Sim::new(model, vec![0xff; chip.size]);
            write(&mut dev, chip, &vec![0x12; chip.size], &[5, 0x1fff], |_| {}).unwrap();
            let f = sim.get();
            assert_eq!((f.mem[5], f.mem[0x1fff], f.mem[6], f.mem[0x1ffe]), (0x12, 0x12, 0xff, 0xff), "{chip:?}");
            assert_eq!(f.mem.iter().filter(|&&b| b != 0xff).count(), 2);
        }
    }

    #[test]
    fn stubborn_byte_is_retried_then_reported() {
        let (sim, mut dev) = Sim::new(Model::Eprom, vec![0xff; EPROM.size]);
        sim.get().weak.push((0x700, 3));
        write(&mut dev, EPROM, &vec![0x12; EPROM.size], &every(EPROM), |_| {}).unwrap();
        assert_eq!(sim.get().mem[0x700], 0x12);

        let (sim, mut dev) = Sim::new(Model::Eprom, vec![0xff; EPROM.size]);
        sim.get().weak.push((0x700, u32::MAX));
        let e = text(write(&mut dev, EPROM, &vec![0x12; EPROM.size], &every(EPROM), |_| {}).unwrap_err());
        assert!(e.contains("0x0700"), "{e}");
        sim.assert_clean();
    }

    /// VPP et /OE se partagent la broche 22 : 12,7 V seulement, jamais sur A9, et la puce écrite se relit.
    #[test]
    fn eprom_27c512_is_programmed_through_oe() {
        let (sim, mut dev) = Sim::new(Model::Eprom512, vec![0xff; E512.size]);
        sim.get().weak.push((0x8700, 3));
        write(&mut dev, E512, &vec![0x12; E512.size], &every(E512), |_| {}).unwrap();
        assert!(sim.get().mem.iter().all(|&b| b == 0x12));
        assert_eq!(sim.get().vpp_volts, 0x7f);
        sim.assert_clean();
        // une puce non vierge n'est pas touchée, et le remède est la lampe UV
        let e = text(write(&mut dev, E512, &vec![0x55; E512.size], &every(E512), |_| {}).unwrap_err());
        assert!(e.contains("UV"), "{e}");
        assert!(sim.get().mem.iter().all(|&b| b == 0x12));
    }

    #[test]
    fn eeprom_is_overwritten_without_erasing() {
        let want = sample(EEPROM.size);
        let (sim, mut dev) = Sim::new(Model::Eeprom, vec![0; EEPROM.size]);
        let mut n = 0;
        write(&mut dev, EEPROM, &want, &every(EEPROM), |_| n += 1).unwrap();
        assert!(sim.get().mem == want);
        assert_eq!(n, 128);
        sim.assert_clean();
    }

    #[test]
    fn flash_erase_gives_a_blank_chip_and_moves_the_gauge() {
        let (sim, mut dev) = Sim::new(Model::Flash, sample(FLASH.size));
        let mut steps = vec![];
        erase(&mut dev, FLASH, |f| steps.push(f)).unwrap();
        assert!(sim.get().mem.iter().all(|&b| b == 0xff));
        assert!(steps.len() > 70 && steps.is_sorted(), "{}", steps.len());
        sim.assert_clean();
        assert!(erase(&mut dev, EPROM, |_| {}).is_err());
        assert!(erase(&mut dev, E512, |_| {}).is_err());
    }

    #[test]
    fn w27c512_is_erased_electrically_with_retries() {
        for stubborn in [0, 3] {
            let (sim, mut dev) = Sim::new(Model::W27, sample(W27.size));
            sim.get().stubborn = stubborn;
            let mut steps = vec![];
            erase(&mut dev, W27, |f| steps.push(f)).unwrap();
            assert!(sim.get().mem.iter().all(|&b| b == 0xff));
            assert!(steps.is_sorted() && steps.len() > 16 && steps.last() == Some(&1.0));
            sim.assert_clean();
        }
        let (sim, mut dev) = Sim::new(Model::W27, vec![0; W27.size]);
        sim.get().stubborn = 1000;
        assert!(text(erase(&mut dev, W27, |_| {}).unwrap_err()).contains("effacement incomplet"));
        assert_eq!(sim.get().stubborn, 1000 - W27_TRIES);
        sim.assert_clean();
    }

    #[test]
    fn w27c512_identifier_is_logged() {
        let (sim, _) = Sim::new(Model::W27, vec![0xff; W27.size]);
        let seen = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
        let s = seen.clone();
        let mut dev = Top853::with_link(Box::new(sim), Box::new(move |_, t| s.lock().unwrap().push_str(&t)));
        erase(&mut dev, W27, |_| {}).unwrap();
        assert!(seen.lock().unwrap().contains("Identifiant DA 08"));
    }

    #[test]
    fn missing_contact_blocks_writing_but_not_reading() {
        let (sim, mut dev) = Sim::new(Model::Flash, vec![0xff; FLASH.size]);
        sim.get().contacts[1] = 0xfe; // ZIF 9 = broche 5
        read(&mut dev, FLASH, |_| {}, |_, _| {}).unwrap();
        let e = text(erase(&mut dev, FLASH, |_| {}).unwrap_err());
        assert!(e.contains("5 (ZIF 9)"), "{e}");
        sim.assert_clean();
        // avant de programmer, le contact passe avant « pas vierge » : la relecture serait fausse
        sim.get().mem.fill(0);
        let e = text(write(&mut dev, FLASH, &vec![0x55; FLASH.size], &every(FLASH), |_| {}).unwrap_err());
        assert!(e.contains("5 (ZIF 9)"), "{e}");
        dev.contact_check = false;
        erase(&mut dev, FLASH, |_| {}).unwrap();
    }

    #[test]
    fn empty_socket_and_bad_supply_stop_before_power() {
        let (sim, mut dev) = Sim::new(Model::Eprom, sample(EPROM.size));
        sim.get().contacts = [0; 5];
        assert!(text(read(&mut dev, EPROM, |_| {}, |_, _| {}).unwrap_err()).contains("aucune puce"));
        sim.assert_clean();
        let (sim, mut dev) = Sim::new(Model::Eprom, sample(EPROM.size));
        sim.get().power_ok = false;
        assert!(text(read(&mut dev, EPROM, |_| {}, |_, _| {}).unwrap_err()).contains("alimentation"));
        sim.assert_clean();
    }

    #[test]
    fn cancelling_cuts_the_power() {
        let (sim, mut dev) = Sim::new(Model::Flash, sample(FLASH.size));
        let c = dev.cancel.clone();
        let r = read(&mut dev, FLASH, |f| if f > 0.3 { c.store(true, std::sync::atomic::Ordering::Relaxed) }, |_, _| {});
        assert!(matches!(r, Err(Error::Cancelled)));
        sim.assert_clean();
    }

    #[test]
    fn sram_keeps_its_content_until_another_operation() {
        for size in [32768, 131_072, 524_288] {
            let chip = Chip { size, ..SRAM };
            let want = sample(size);
            let (sim, mut dev) = Sim::new(Model::Sram, vec![0; size]);
            write(&mut dev, chip, &want, &every(chip), |_| {}).unwrap();
            assert_eq!(sim.get().vcc_volts, 0x19);
            assert!(read(&mut dev, chip, |_| {}, |_, _| {}).unwrap() == want);
            // écriture partielle : le reste est gardé
            write(&mut dev, chip, &vec![7; size], &[9], |_| {}).unwrap();
            let back = read(&mut dev, chip, |_| {}, |_, _| {}).unwrap();
            assert_eq!((back[8], back[9], back[10]), (want[8], 7, want[10]));
            drop(dev);
            sim.assert_clean();
            assert_eq!(sim.get().vcc_volts, 0x32);
        }
    }
}
