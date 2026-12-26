//! AT89C2051 : Flash interne lue et programmée octet par octet, adresse avancée
//! par des impulsions sur XTAL1 (ZIF 15), programmation par la broche 6 (ZIF 16).
//! Le verrouillage (« Security » dans TopWin6) n'est volontairement pas proposé.

use crate::session::{check_blank, check_power, check_size, powered, prepare, seq, to_program, Socket};
use crate::{LogKind, Result, Top853, READ_BUFFER};

const SOCKET: Socket = Socket { pins: 20, pin1: 11, nc: &[] };

fn up(dev: &mut Top853, writing: bool) -> Result<()> {
    prepare(dev, 0x82, Some(&SOCKET), writing)?;
    power(dev)
}
fn power(dev: &mut Top853) -> Result<()> {
    dev.stream(&seq("0e2c0000 0e190f00 0e170000"), "")?;
    dev.stream(&seq("0e190900 0e1a0e00 0e1b0f00 L11 L15 H16"), "")?;
    dev.raw("0e151e00", "VCC sur la broche 20")?;
    dev.stream(&seq("1b1b1b H11 H16"), "")?;
    dev.raw("1a", "")?;
    check_power(dev)
}
fn down(dev: &mut Top853) -> Result<()> {
    dev.stream(&seq("L11"), "")?;
    dev.raw("0e140000", "VPP coupé")?;
    dev.raw("0e150000", "VCC coupé")
}

fn read_all(dev: &mut Top853, size: usize, progress: &mut dyn FnMut(f32), block: &mut dyn FnMut(usize, &[u8])) -> Result<Vec<u8>> {
    dev.stream(&seq("0e190900 L17 L18 H19 H21"), "mode lecture")?;
    let mut group = seq("25 H15 L15").repeat(64);
    group.push(READ_BUFFER);
    let mut out = Vec::with_capacity(size);
    while out.len() < size {
        dev.check_cancel()?;
        let n = (size - out.len()).min(256);
        let d = dev.transaction(&group.repeat(n / 64), n / 64, "lecture", 8000, false)?;
        block(out.len(), &d);
        out.extend(d);
        progress(out.len() as f32 / size as f32);
    }
    Ok(out)
}

/// Lit toute la puce.
pub fn read(dev: &mut Top853, size: usize, mut progress: impl FnMut(f32), mut block: impl FnMut(usize, &[u8])) -> Result<Vec<u8>> {
    powered(dev, |d| up(d, false), |d| read_all(d, size, &mut progress, &mut block), down)
}

/// Efface puis contrôle que la puce est vierge.
pub fn erase(dev: &mut Top853, size: usize, mut progress: impl FnMut(f32)) -> Result<()> {
    let back = powered(
        dev,
        |d| up(d, true),
        |d| {
            d.stream(&seq("H16 H17 L18 L19 L21"), "mode effacement")?;
            d.raw("0e140b00", "VPP sur la broche 1")?;
            d.raw("1a", "")?;
            check_power(d)?;
            d.stream(&seq("L16 1b1b1b H16"), "effacement")?;
            d.wait(200, 0.1, 0.4, &mut progress);
            down(d)?;
            d.wait(100, 0.4, 0.5, &mut progress);
            power(d)?;
            read_all(d, size, &mut |f| progress(0.5 + 0.5 * f), &mut |_, _| {})
        },
        down,
    )?;
    check_blank(&back)
}

/// Programme `data[a]` pour chaque adresse de `addrs` ; refuse si la puce n'est pas vierge là où il faut.
pub fn write(dev: &mut Top853, size: usize, data: &[u8], addrs: &[usize], mut progress: impl FnMut(f32)) -> Result<()> {
    check_size(data, size)?;
    let now = read(dev, size, |f| progress(f * 0.2), |_, _| {})?;
    let need = to_program(&now, data, addrs, "efface-la d'abord")?;
    let Some(last) = need.iter().rposition(|&n| n) else {
        dev.log(LogKind::Info, "La puce contient déjà ces données");
        progress(1.0);
        return Ok(());
    };
    powered(
        dev,
        |d| {
            up(d, true)?;
            d.stream(&seq("0e190f00 0e1a0d00 H16 L17 H18 H19 H21"), "mode programmation")?;
            d.raw("0e140b00", "VPP sur la broche 1")?;
            d.raw("1a", "")?;
            check_power(d)
        },
        |d| {
            // l'adresse n'avance que dans un sens : on parcourt tout jusqu'au dernier octet utile
            for base in (0..=last).step_by(64) {
                d.check_cancel()?;
                let mut c = Vec::new();
                for a in base..base + 64 {
                    if need[a] {
                        c.extend_from_slice(&[0x26, data[a]]);
                        c.extend(seq("L16 19 H16 1a1a"));
                    }
                    c.extend(seq("H15 L15"));
                }
                c.push(READ_BUFFER);
                d.transaction(&c, 1, "programmation", 8000, false)?;
                progress(0.2 + 0.8 * ((base + 64) as f32 / (last + 1) as f32).min(1.0));
            }
            Ok(())
        },
        down,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::{sample, Model, Sim};

    #[test]
    fn read_erase_and_program_a_2051() {
        let old = sample(2048);
        let (sim, mut dev) = Sim::new(Model::Mcs51, old.clone());
        assert!(read(&mut dev, 2048, |_| {}, |_, _| {}).unwrap() == old);
        let want: Vec<u8> = old.iter().rev().copied().collect();
        let every: Vec<usize> = (0..2048).collect();
        let e = write(&mut dev, 2048, &want, &every, |_| {}).unwrap_err().to_string();
        assert!(e.contains("efface-la d'abord"), "{e}");
        assert!(sim.get().mem == old);
        erase(&mut dev, 2048, |_| {}).unwrap();
        assert!(sim.get().mem.iter().all(|&b| b == 0xff));
        let mut steps = vec![];
        write(&mut dev, 2048, &want, &every, |f| steps.push(f)).unwrap();
        assert!(sim.get().mem == want);
        assert!(steps.len() == 40 && steps.is_sorted());
        sim.assert_clean();
    }
}
