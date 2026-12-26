//! 93C66 en mode 512 x 8 (Microwire). Broche 1 de la puce sur ZIF 15.
//! CS = 15, SK = 16, DI = 17, DO = 18, GND = 23, ORG = 24 à 0, VCC = 26.
//! La puce est alimentée par la sortie VPP, réglée d'abord sur 5,0 V.

use crate::session::{all, check_blank, check_power, check_size, powered, prepare, seq};
use crate::{Error, Result, Top853, PIN_HIGH, READ_BUFFER};

pub const SIZE: usize = 512;
/// Un échantillon donne ZIF 17, 18, 19, 21 à 25 (bits 0 à 7) : DO est le bit 1.
const DO: u8 = 0x02;

fn up(dev: &mut Top853) -> Result<()> {
    // pas de test des contacts : il passe par ZIF 20, où cette puce n'a pas de broche
    prepare(dev, 0x32, None, true)?;
    dev.raw("0e140000", "")?;
    dev.stream(&all(PIN_HIGH), "broches relâchées")?;
    dev.stream(&seq("0e1b1100 0e1a1200 H25 L16 L15 L23"), "")?;
    dev.raw("0e141a00", "5,0 V sur la broche 8")?;
    dev.stream(&seq("L24"), "mode 8 bits")?;
    dev.raw("1a", "")?;
    check_power(dev)
}
fn down(dev: &mut Top853) -> Result<()> {
    dev.stream(&seq("L15"), "")?;
    dev.raw("0e150000", "")?;
    dev.raw("0e140000", "alimentation coupée")
}

/// CS à 1 puis les `n` bits de `v`, poids fort en tête.
fn frame(out: &mut Vec<u8>, v: u32, n: u32) {
    out.extend(seq("H15"));
    for k in (0..n).rev() {
        out.extend(seq(if v >> k & 1 == 1 { "H17 H16 L16" } else { "L17 H16 L16" }));
    }
}
/// Bit de départ, code sur 2 bits, adresse sur 9 bits.
fn order(op: u32, a: usize) -> u32 {
    (4 | op) << 9 | a as u32
}
// départ 1, code 00, puis 11 / 00 / 10 en tête d'adresse
const ENABLE: u32 = 0b1001_1000_0000;
const DISABLE: u32 = 0b1000_0000_0000;
const ERASE_ALL: u32 = 0b1001_0000_0000;

fn command(out: &mut Vec<u8>, v: u32) {
    frame(out, v, 12);
    out.extend(seq("L15"));
}

fn read_all(dev: &mut Top853, progress: &mut dyn FnMut(f32), block: &mut dyn FnMut(usize, &[u8])) -> Result<Vec<u8>> {
    let mut out = Vec::with_capacity(SIZE);
    for base in (0..SIZE).step_by(64) {
        dev.check_cancel()?;
        let mut c = Vec::new();
        for a in base..base + 64 {
            frame(&mut c, order(2, a), 12);
            c.extend(seq("H16 L16 03").repeat(8));
            c.extend(seq("L15"));
            if a % 8 == 7 {
                c.push(READ_BUFFER);
            }
        }
        let s = dev.transaction(&c, 8, "lecture", 8000, false)?;
        out.extend(s.chunks(8).map(|b| b.iter().fold(0, |v, x| v << 1 | u8::from(x & DO != 0))));
        block(base, &out[base..]);
        progress((base + 64) as f32 / SIZE as f32);
    }
    Ok(out)
}

/// Lit toute la puce.
pub fn read(dev: &mut Top853, mut progress: impl FnMut(f32), mut block: impl FnMut(usize, &[u8])) -> Result<Vec<u8>> {
    powered(dev, up, |d| read_all(d, &mut progress, &mut block), down)
}

/// Écrit `data[a]` pour chaque adresse (la puce efface elle-même chaque octet).
pub fn write(dev: &mut Top853, data: &[u8], addrs: &[usize], mut progress: impl FnMut(f32)) -> Result<()> {
    check_size(data, SIZE)?;
    if let Some(a) = addrs.iter().find(|&&a| a >= SIZE) {
        return Err(Error::Other(format!("adresse 0x{a:X} hors de la puce")));
    }
    powered(
        dev,
        up,
        |d| {
            let mut c = Vec::new();
            command(&mut c, ENABLE);
            d.stream(&c, "écriture autorisée")?;
            let r = addrs.chunks(16).enumerate().try_for_each(|(i, part)| {
                d.check_cancel()?;
                let mut c = Vec::new();
                for &a in part {
                    frame(&mut c, order(1, a) << 8 | u32::from(data[a]), 20);
                    c.extend(seq("L15 1a1a1a1a1a1a1a1a1a1a"));
                }
                c.push(READ_BUFFER);
                d.transaction(&c, 1, "écriture", 8000, false)?;
                progress((i * 16 + part.len()) as f32 / addrs.len() as f32);
                Ok(())
            });
            let mut c = Vec::new();
            command(&mut c, DISABLE);
            d.stream(&c, "écriture interdite")?;
            r
        },
        down,
    )
}

/// Efface puis contrôle que la puce est vierge.
pub fn erase(dev: &mut Top853, mut progress: impl FnMut(f32)) -> Result<()> {
    let back = powered(
        dev,
        up,
        |d| {
            let mut c = Vec::new();
            command(&mut c, ENABLE);
            command(&mut c, ERASE_ALL);
            d.stream(&c, "effacement")?;
            d.wait(300, 0.1, 0.4, &mut progress);
            c.clear();
            command(&mut c, DISABLE);
            d.stream(&c, "écriture interdite")?;
            read_all(d, &mut |f| progress(0.4 + 0.6 * f), &mut |_, _| {})
        },
        down,
    )?;
    check_blank(&back)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::{sample, Model, Sim};

    #[test]
    fn read_write_and_erase_a_93c66() {
        let old = sample(SIZE);
        let (sim, mut dev) = Sim::new(Model::Microwire, old.clone());
        // tension d'avant : 12 V. La puce ne doit jamais la recevoir.
        sim.get().vpp_volts = 120;
        assert!(read(&mut dev, |_| {}, |_, _| {}).unwrap() == old);
        let want: Vec<u8> = old.iter().rev().copied().collect();
        write(&mut dev, &want, &(0..SIZE).collect::<Vec<_>>(), |_| {}).unwrap();
        assert!(sim.get().mem == want);
        write(&mut dev, &vec![1; SIZE], &[300], |_| {}).unwrap();
        assert_eq!(sim.get().mem[299..301], [want[299], 1]);
        erase(&mut dev, |_| {}).unwrap();
        assert!(sim.get().mem.iter().all(|&b| b == 0xff));
        sim.assert_clean();
    }
}
