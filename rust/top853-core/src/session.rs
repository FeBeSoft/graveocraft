//! Mise en route commune aux puces parallèles et à l'AT89C2051 : test des
//! contacts, choix de VPP, contrôle d'alimentation (relevé sur TopWin6).

use crate::{from_hex, hex, Error, LogKind, Result, Top853, PIN_HIGH, PIN_LOW, READ_BUFFER};

/// Boîtier dans le support : nombre de broches, position de la broche 1,
/// broches non connectées à l'intérieur (numéros du ZIF).
pub(crate) struct Socket {
    pub pins: u8,
    pub pin1: u8,
    pub nc: &'static [u8],
}

pub(crate) fn low(p: u8) -> [u8; 2] {
    [PIN_LOW, p]
}
pub(crate) fn high(p: u8) -> [u8; 2] {
    [PIN_HIGH, p]
}
pub(crate) fn all(level: u8) -> Vec<u8> {
    (1..=40u8).flat_map(|p| [level, p]).collect()
}
/// Écrit une suite de commandes à partir de l'hexadécimal, `H26` / `L26` pour les broches.
pub(crate) fn seq(text: &str) -> Vec<u8> {
    text.split_whitespace()
        .flat_map(|w| match w.as_bytes()[0] {
            b'H' => high(w[1..].parse().expect("broche")).to_vec(),
            b'L' => low(w[1..].parse().expect("broche")).to_vec(),
            _ => from_hex(w),
        })
        .collect()
}

/// Séquence de départ de TopWin6 : tout couper, tester les contacts, régler VPP, GND sur ZIF 20.
/// `writing` : une broche sans contact interdit l'opération.
pub(crate) fn prepare(dev: &mut Top853, vpp: u8, socket: Option<&Socket>, writing: bool) -> Result<()> {
    dev.release()?;
    for h in ["0a1d86", "0e160000", "0e140000", "0e150000", "1b"] {
        dev.raw(h, "")?;
    }
    let mut missing = Ok(());
    if let Some(s) = socket {
        for h in ["0e2c0100", "0e280000", "0e0f0000", "1b", "0e0f3200"] {
            dev.raw(h, "")?;
        }
        dev.raw(&"1b".repeat(21), "attente 210 ms")?;
        dev.raw("0e141400", "test des contacts")?;
        let r = dev.transaction(&from_hex("1b1b0b160b170b180b190b1a0b1b07"), 1, "test des contacts", 4000, false);
        dev.raw("0e140000", "")?;
        dev.raw("0e150000", "")?;
        missing = check_contacts(dev, &r?, s, writing);
    }
    for h in ["0e280100", "0e2c0000", "0e0f0000", "1b"] {
        dev.raw(h, "")?;
    }
    missing?;
    dev.raw(&format!("0e0f{vpp:02x}00"), &format!("VPP = {:.1} V", f32::from(vpp) / 10.0))?;
    dev.raw(&"1b".repeat(21), "attente 210 ms")?;
    dev.raw("0e161400", "GND sur ZIF 20")?;
    dev.raw("1b", "")
}

fn check_contacts(dev: &mut Top853, r: &[u8], s: &Socket, writing: bool) -> Result<()> {
    let h = hex(&r[..5]);
    dev.log(LogKind::Rx, format!("← contacts {h}"));
    let half = s.pins / 2;
    let wanted: Vec<u8> = (s.pin1..s.pin1 + half).chain(41 - s.pin1 - half..41 - s.pin1).filter(|p| !s.nc.contains(p)).collect();
    // broche ZIF -> numéro de broche de la puce
    let chip_pin = |z: u8| if z <= 20 { z - s.pin1 + 1 } else { s.pins - (41 - s.pin1 - 1 - z) };
    let bad: Vec<u8> = wanted.iter().copied().filter(|z| r[(z - 1) as usize / 8] >> ((z - 1) % 8) & 1 == 0).collect();
    if bad.is_empty() || !dev.contact_check {
        return Ok(());
    }
    if bad.len() * 2 > wanted.len() {
        return Err(Error::Other("aucune puce détectée dans le support : vérifie la position, le sens et le levier".into()));
    }
    let list = bad.iter().map(|z| format!("{} (ZIF {z})", chip_pin(*z))).collect::<Vec<_>>().join(", ");
    let text = format!("pas de contact sur la broche {list}");
    if writing {
        return Err(Error::Other(format!("{text} : rien n'a été écrit, nettoie les broches et replace la puce")));
    }
    dev.log(LogKind::Err, format!("Attention, {text} : la lecture peut être fausse"));
    Ok(())
}

/// Contrôle d'alimentation : TopWin6 obtient toujours 01 01 00 00 00.
pub(crate) fn check_power(dev: &mut Top853) -> Result<()> {
    let r = dev.transaction(&[0x0e, 0x1f, 0x00, 0x00, READ_BUFFER], 1, "contrôle d'alimentation", 4000, true)?;
    if r[..5] != [1, 1, 0, 0, 0] {
        return Err(Error::Other(format!("contrôle d'alimentation refusé ({}) : puce à l'envers, mal placée ou en court-circuit ?", hex(&r[..5]))));
    }
    Ok(())
}

/// Exécute `body` entre la mise sous tension et la coupure ; la coupure a lieu dans tous les cas.
pub(crate) fn powered<T>(
    dev: &mut Top853,
    up: impl FnOnce(&mut Top853) -> Result<()>,
    body: impl FnOnce(&mut Top853) -> Result<T>,
    down: impl FnOnce(&mut Top853) -> Result<()>,
) -> Result<T> {
    let r = up(dev).and_then(|()| {
        dev.quiet = true;
        body(dev)
    });
    dev.quiet = false;
    let off = down(dev);
    let v = r?;
    off?;
    Ok(v)
}

/// Adresses à écrire, et refus si un bit à 0 devrait repasser à 1.
pub(crate) fn to_program(current: &[u8], data: &[u8], addrs: &[usize], remedy: &str) -> Result<Vec<bool>> {
    let mut need = vec![false; current.len()];
    for &a in addrs {
        if a >= current.len() {
            return Err(Error::Other(format!("adresse 0x{a:X} hors de la puce")));
        }
        if data[a] & !current[a] != 0 {
            return Err(Error::Other(format!(
                "la puce n'est pas vierge (0x{a:04X} contient {:02X}, {:02X} demandé) : {remedy}. Rien n'a été écrit",
                current[a], data[a]
            )));
        }
        need[a] = data[a] != current[a];
    }
    Ok(need)
}

pub(crate) fn check_blank(back: &[u8]) -> Result<()> {
    match back.iter().position(|&b| b != 0xff) {
        None => Ok(()),
        Some(a) => Err(Error::Other(format!("effacement incomplet : 0x{a:04X} contient encore {:02X}", back[a]))),
    }
}

pub(crate) fn check_size(data: &[u8], size: usize) -> Result<()> {
    if data.len() < size {
        return Err(Error::Other("tampon plus petit que la puce".into()));
    }
    Ok(())
}
