//! TOP853 simulé pour les essais automatiques : firmware, support ZIF et puce.
//! Le test `captures` rejoue les échanges réels de TopWin6 dans ce simulateur.

use crate::transport::Link;
use crate::{cmd_len, Top853};
use std::io::{Read, Result, Write};
use std::sync::{Arc, Mutex, MutexGuard};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Model {
    Eprom,
    W27,
    Flash,
    Eeprom,
    Sram,
    Mcs51,
    Microwire,
}

pub struct Firmware {
    pub model: Model,
    pub mem: Vec<u8>,
    /// octets qui refusent la programmation tant que le compteur n'est pas à zéro
    pub weak: Vec<(usize, u32)>,
    /// impulsions d'effacement sans effet (W27C512)
    pub stubborn: u32,
    pub contacts: [u8; 5],
    pub power_ok: bool,
    pub faults: Vec<String>,
    /// réponses : octets utiles, longueur totale
    pub replies: Vec<(Vec<u8>, usize)>,
    pub written: usize,
    pins: [bool; 41],
    low: u8,
    latch: u8,
    dir: u8,
    pub vcc: u8,
    pub vcc_volts: u8,
    pub vpp: u8,
    /// broches reliées à VPP : elles s'ajoutent jusqu'à la coupure
    vpp_pins: [bool; 41],
    pub vpp_volts: u8,
    pulse: bool,
    long_pulse: bool,
    buf: Vec<u8>,
    out: Vec<u8>,
    unlock: Vec<(usize, u8)>,
    addr51: usize,
    bits: Vec<bool>,
    dout: Option<(usize, u8)>,
    do_level: bool,
    wren: bool,
}

impl Firmware {
    pub fn new(model: Model, mem: Vec<u8>) -> Self {
        let contacts = match (model, mem.len()) {
            (Model::Eprom | Model::W27 | Model::Eeprom, _) | (Model::Sram, 32768) => [0xc0, 0xff, 0xff, 0xff, 0x03],
            (Model::Flash | Model::Sram, _) => [0xf0, 0xff, 0xff, 0xff, 0x0f],
            (Model::Mcs51, _) => [0x00, 0xfc, 0xff, 0x3f, 0x00],
            (Model::Microwire, _) => [0; 5],
        };
        Firmware {
            model, mem, contacts, weak: vec![], stubborn: 0, vpp_pins: [false; 41], long_pulse: false, power_ok: true, faults: vec![], replies: vec![], written: 0, pins: [true; 41], low: 0, latch: 0,
            dir: 0, vcc: 0, vcc_volts: 50, vpp: 0, vpp_volts: 0, pulse: false, buf: vec![], out: vec![], unlock: vec![], addr51: 0, bits: vec![],
            dout: None, do_level: true, wren: false,
        }
    }
    fn addr_pins(&self) -> &'static [usize] {
        match self.model {
            Model::Eprom => &[31, 30, 27, 29, 8, 32, 33],
            Model::W27 => &[31, 30, 27, 29, 8, 32, 33, 7],
            Model::Flash => &[31, 30, 27, 29, 8, 32, 33, 7, 6, 34, 5],
            Model::Eeprom => &[31, 30, 27, 29, 8],
            _ => &[31, 30, 27, 29, 8, 32, 7, 35, 6, 34, 5],
        }
    }
    fn addr(&self) -> usize {
        let hi: usize = self.addr_pins().iter().enumerate().map(|(i, &p)| usize::from(self.pins[p]) << (8 + i)).sum();
        (hi | self.low as usize) % self.mem.len()
    }
    fn step(&mut self) {
        self.low = self.low.wrapping_add(1);
        if self.low == 0 {
            self.pins[31] = !self.pins[31];
            if !self.pins[31] {
                self.pins[30] = !self.pins[30];
            }
        }
    }
    fn vcc_pin(&self) -> u8 {
        match self.model {
            Model::Mcs51 => 30,
            Model::Eprom | Model::W27 | Model::Eeprom => 34,
            Model::Sram if self.mem.len() == 32768 => 34,
            _ => 36,
        }
    }
    fn on(&self) -> bool {
        if self.model == Model::Microwire { self.vpp == 26 && self.vpp_volts == 50 } else { self.vcc == self.vcc_pin() && self.vcc_volts == 50 }
    }
    fn we(&self) -> usize {
        if self.model == Model::Flash { 35 } else { 33 }
    }
    fn data_out(&self) -> u8 {
        let we_idle = matches!(self.model, Model::Eprom | Model::W27) || self.pins[self.we()];
        if self.vpp_pins[28] {
            return 0xff;
        }
        if self.model == Model::W27 && !self.on() {
            return 0;
        }
        if self.model == Model::W27 && self.vpp_pins[30] && self.vpp_volts == 0x78 && self.on() && !self.pins[26] && !self.pins[28] && self.dir == 0x0c {
            return if self.low & 1 == 0 { 0xda } else { 0x08 };
        }
        if self.on() && !self.pins[26] && !self.pins[28] && we_idle && self.dir == 0x0c { self.mem[self.addr()] } else { 0xff }
    }
    fn burn(&mut self, a: usize, v: u8) {
        self.written += 1;
        if let Some(w) = self.weak.iter_mut().find(|w| w.0 == a && w.1 > 0) {
            w.1 -= 1;
            return;
        }
        self.mem[a] &= v;
    }
    fn flash_cycle(&mut self, a: usize, v: u8) {
        if !self.on() || self.pins[26] || !self.pins[28] || self.dir != 0x0f {
            self.faults.push("cycle Flash hors conditions".into());
            return;
        }
        let k: Vec<(usize, u8)> = self.unlock.clone();
        let start = [(0x5555, 0xaa), (0x2aaa, 0x55)];
        if k.len() == 3 && k[..2] == start && k[2] == (0x5555, 0xa0) {
            self.unlock.clear();
            return self.burn(a, v);
        }
        self.unlock.push((a, v));
        if self.unlock.len() == 6 {
            if self.unlock[..2] == start && self.unlock[2] == (0x5555, 0x80) && self.unlock[3..5] == start && self.unlock[5] == (0x5555, 0x10) {
                self.mem.fill(0xff);
            }
            self.unlock.clear();
        }
    }
    fn pin(&mut self, p: usize, v: bool) {
        let old = std::mem::replace(&mut self.pins[p], v);
        let (rise, fall) = (v && !old, !v && old);
        match self.model {
            Model::Eprom if p == 26 => {
                if fall {
                    self.pulse = false;
                }
                if rise && self.pulse && self.on() && self.vpp == 7 && self.vpp_volts == 0x7f && self.pins[28] && self.dir == 0x0f {
                    let (a, d) = (self.addr(), self.latch);
                    self.burn(a, d);
                }
            }
            Model::W27 if p == 26 => {
                if fall {
                    self.pulse = false;
                    self.long_pulse = false;
                }
                // TopWin6 efface sans redonner VCC, la simulation l'accepte
                let ready = rise && (self.on() || self.long_pulse) && self.vpp_pins[28] && self.pins[28] && self.dir == 0x0f;
                if ready && self.pulse && self.vpp_volts == 0x78 && !self.vpp_pins[30] {
                    let (a, d) = (self.addr(), self.latch);
                    self.burn(a, d);
                }
                if ready && self.long_pulse && self.vpp_volts == 0x8c && self.vpp_pins[30] {
                    let low = self.low == 0 && [31, 27, 29, 8, 32, 33, 7].iter().all(|&p| !self.pins[p]);
                    if !low || self.latch != 0xff {
                        self.faults.push("effacement W27C512 : adresses à 0 et données à FF attendues".into());
                    }
                    if self.stubborn > 0 { self.stubborn -= 1 } else { self.mem.fill(0xff) }
                }
            }
            Model::W27 if p == 28 && fall && self.vpp_pins[28] => self.faults.push("/OE à 0 sous VPP".into()),
            Model::W27 if p == 30 && fall && self.vpp_pins[30] => self.faults.push("A9 à 0 sous VPP".into()),
            Model::Eeprom if p == 33 && rise && self.on() && !self.pins[26] && self.pins[28] => {
                let a = self.addr();
                self.mem[a] = self.latch;
                self.written += 1;
            }
            Model::Mcs51 => {
                if p == 11 && fall {
                    self.addr51 = 0;
                }
                if p == 15 && rise {
                    self.addr51 += 1;
                }
                if p == 16 && rise && self.on() && self.vpp == 11 && self.vpp_volts == 0x82 {
                    match (self.pins[17], self.pins[18], self.pins[19], self.pins[21]) {
                        (false, true, true, true) => {
                            let a = self.addr51 % self.mem.len();
                            let d = self.latch;
                            self.burn(a, d);
                        }
                        (true, false, false, false) => self.mem.fill(0xff),
                        m => self.faults.push(format!("mode AT89C2051 interdit {m:?}")),
                    }
                }
            }
            Model::Microwire => {
                if p == 15 && fall {
                    self.wire_end();
                }
                if p == 15 {
                    self.bits.clear();
                    self.dout = None;
                    self.do_level = true;
                }
                if p == 16 && rise && self.pins[15] && self.on() {
                    self.wire_clock();
                }
            }
            _ => {}
        }
    }
    fn wire_num(&self, r: std::ops::Range<usize>) -> usize {
        self.bits[r].iter().fold(0, |a, &b| a << 1 | usize::from(b))
    }
    fn wire_clock(&mut self) {
        if let Some((a, n)) = self.dout {
            self.do_level = self.mem[a % self.mem.len()] >> (7 - n) & 1 == 1;
            self.dout = Some(if n == 7 { (a + 1, 0) } else { (a, n + 1) });
            return;
        }
        if !self.bits.is_empty() || self.pins[17] {
            self.bits.push(self.pins[17]);
        }
        if self.bits.len() == 12 && self.bits[1] && !self.bits[2] {
            self.dout = Some((self.wire_num(3..12), 0));
        }
    }
    fn wire_end(&mut self) {
        if self.bits.len() < 12 {
            return;
        }
        let (op, a) = (self.wire_num(1..3), self.wire_num(3..12));
        match (op, a >> 7) {
            (0, 3) => self.wren = true,
            (0, 0) => self.wren = false,
            (0, 2) if self.wren => self.mem.fill(0xff),
            (1, _) if self.wren && self.bits.len() == 20 => {
                self.mem[a] = self.wire_num(12..20) as u8;
                self.written += 1;
            }
            (2, _) => {}
            _ => self.faults.push(format!("trame Microwire refusée ({op}, {a:03X})")),
        }
    }
    fn reply(&mut self, valid: Vec<u8>, len: usize) {
        let mut b = valid.clone();
        b.resize(len, 0xa5);
        self.out.extend(b);
        self.replies.push((valid, len));
    }
    /// Un transfert USB, traité paquet par paquet comme le fait le programmateur.
    pub fn feed(&mut self, transfer: &[u8]) {
        for packet in transfer.chunks(64) {
            if packet.starts_with(&[0x0e, 0x2d]) {
                continue;
            }
            let mut i = 0;
            while i < packet.len() {
                let n = cmd_len(packet[i]);
                if i + n > packet.len() {
                    self.faults.push(format!("commande {:02X} coupée entre deux paquets", packet[i]));
                    break;
                }
                self.command(&packet[i..i + n]);
                i += n;
            }
        }
        if transfer.windows(2).any(|w| w == [0x0e, 0x1f]) && transfer.contains(&7) {
            self.faults.push("contrôle 0E 1F accompagné d'un 07".into());
        }
    }
    fn command(&mut self, c: &[u8]) {
        match c[0] {
            0x08 | 0x09 if (1..=40).contains(&c[1]) => self.pin(c[1] as usize, c[0] == 0x08),
            0x07 => {
                let b = std::mem::take(&mut self.buf);
                self.reply(b, 64);
            }
            0x0b if (0x16..=0x1a).contains(&c[1]) => {
                let v = if self.vpp == 20 { self.contacts[c[1] as usize - 0x16] } else { 0 };
                self.buf.push(v);
            }
            0x03 => {
                // broches du bus de données ; la 93C66 répond sur ZIF 18
                let level = |p: usize| if p == 18 && self.model == Model::Microwire { self.do_level } else { self.pins[p] };
                let v = [17, 18, 19, 21, 22, 23, 24, 25].iter().enumerate().map(|(i, &p)| u8::from(level(p)) << i).sum();
                self.buf.push(if self.model == Model::W27 { self.data_out() } else { v });
            }
            0x25 => {
                let v = if self.on() && self.pins[11] { self.mem[self.addr51 % self.mem.len()] } else { 0xff };
                self.buf.push(v);
            }
            0x11 => self.low = c[1].reverse_bits(),
            0x12 | 0x26 => self.latch = c[1],
            0x19 => self.pulse = true,
            0x1c => self.long_pulse = true,
            0x27 => {
                let mut v = Vec::with_capacity(1024);
                for _ in 0..1024 {
                    v.push(self.data_out());
                    self.step();
                }
                self.reply(v, 1024);
            }
            0x28 => self.step(),
            0x29 => self.flash_cycle(0x5555, c[1]),
            0x2a => self.flash_cycle(0x2aaa, c[1]),
            0x2b => {
                let (a, d) = (self.addr(), self.latch);
                self.flash_cycle(a, d);
            }
            0x2c if self.on() && !self.pins[26] && self.pins[28] => {
                let a = self.addr();
                self.mem[a] = self.latch;
                self.written += 1;
            }
            0x0e => match c[1] {
                0x0f => {
                    self.vpp_volts = c[2];
                    // changer VPP coupe aussi VCC : TopWin6 redonne 0e15 après, et sans lui
                    // la W27C512 de l'essai du 26/12 se relisait à 00
                    self.vcc = 0;
                }
                0x13 => self.vcc_volts = c[2],
                0x14 => {
                    self.vpp = c[2];
                    if c[2] == 0 { self.vpp_pins = [false; 41] } else { self.vpp_pins[c[2] as usize] = true }
                }
                0x15 => {
                    if c[2] == 0 && self.model == Model::Sram && self.vcc != 0 {
                        self.mem.fill(0x5a); // contenu perdu
                    }
                    self.vcc = c[2];
                }
                0x19 => self.dir = c[2],
                0x1f => self.buf = if self.power_ok { vec![1, 1, 0, 0, 0] } else { vec![1, 0, 0, 0, 0] },
                _ => {}
            },
            _ => {}
        }
    }
}

#[derive(Clone)]
pub struct Sim(Arc<Mutex<Firmware>>);
impl Sim {
    pub fn new(model: Model, mem: Vec<u8>) -> (Self, Top853) {
        let s = Sim(Arc::new(Mutex::new(Firmware::new(model, mem))));
        (s.clone(), Top853::with_link(Box::new(s), Box::new(|_, _| {})))
    }
    pub fn get(&self) -> MutexGuard<'_, Firmware> {
        self.0.lock().unwrap()
    }
    /// Plus rien sous tension, aucune faute de protocole.
    pub fn assert_clean(&self) {
        let f = self.get();
        assert_eq!(f.faults, Vec::<String>::new());
        assert_eq!((f.vcc, f.vpp), (0, 0), "la puce est restée sous tension");
    }
}
impl Write for Sim {
    fn write(&mut self, b: &[u8]) -> Result<usize> {
        self.get().feed(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> Result<()> {
        Ok(())
    }
}
impl Read for Sim {
    fn read(&mut self, b: &mut [u8]) -> Result<usize> {
        let mut f = self.get();
        let n = b.len().min(f.out.len());
        b[..n].copy_from_slice(&f.out[..n]);
        f.out.drain(..n);
        Ok(n)
    }
}
impl Link for Sim {
    /// `usbser.sys` ne remonte que des blocs complets de 4096 octets.
    fn available(&mut self) -> Result<usize> {
        Ok(self.get().out.len() / 4096 * 4096)
    }
}

/// Contenu d'essai reproductible.
pub fn sample(n: usize) -> Vec<u8> {
    let mut x = 0x1234_5678u32;
    (0..n)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            x as u8
        })
        .collect()
}

mod captures {
    use super::*;

    /// Transferts « bulk » d'une capture USBPcap : (vrai si PC vers TOP853, octets).
    fn bulk(path: &std::path::Path) -> Vec<(bool, Vec<u8>)> {
        let d = std::fs::read(path).unwrap();
        let u = |o: usize| u32::from_le_bytes(d[o..o + 4].try_into().unwrap()) as usize;
        let (mut o, mut v) = (24, vec![]);
        while o + 16 <= d.len() {
            let n = u(o + 8);
            let p = &d[o + 16..(o + 16 + n).min(d.len())];
            o += 16 + n;
            let h = u16::from_le_bytes([p[0], p[1]]) as usize;
            if p[22] == 3 && p.len() > h {
                v.push((p[21] & 0x80 == 0, p[h..].to_vec()));
            }
        }
        v
    }

    /// Rejoue une capture : les réponses du simulateur doivent être celles du vrai TOP853.
    fn replay(root: &str, file: &str, model: Model, mem: Vec<u8>, contacts: [u8; 5]) -> Firmware {
        let mut f = Firmware::new(model, mem);
        f.contacts = contacts;
        f.vpp_volts = 50; // la capture de la 93C66 ne contient pas le réglage de VPP
        let mut real = vec![];
        for (out, b) in bulk(&std::path::Path::new(root).join(file)) {
            if out { f.feed(&b) } else { real.extend(b) }
        }
        let (mut o, mut compared) = (0, 0);
        for (k, (valid, len)) in f.replies.iter().enumerate() {
            if o + len > real.len() {
                break;
            }
            // 03 : seule la broche DO compte
            let same = if model == Model::Microwire && valid.len() == 8 {
                valid.iter().zip(&real[o..]).all(|(a, b)| a & 2 == b & 2)
            } else {
                valid[..] == real[o..o + valid.len()]
            };
            // vraie erreur de lecture de la TC551001, relue sans repos après l'écriture
            let same = same || (file.starts_with("16_") && k == 2);
            assert!(same, "{file} : réponse {k} différente\nsimulé {}\nréel   {}", crate::hex(&valid[..valid.len().min(32)]), crate::hex(&real[o..o + valid.len().min(32)]));
            compared += valid.len();
            o += len;
        }
        println!("{file} : {compared} octets de réponse identiques, fautes {:?}", &f.faults[..f.faults.len().min(3)]);
        assert!(compared >= 5);
        f
    }

    /// À lancer avec GC_CAPTURES = dossier des captures TopWin6 du 26/12/2026.
    #[test]
    #[ignore = "demande les captures USB (GC_CAPTURES)"]
    fn topwin_captures_replay_in_the_simulator() {
        let root = std::env::var("GC_CAPTURES").expect("GC_CAPTURES");
        let file = |f: &str| std::fs::read(std::path::Path::new(&root).join(f)).unwrap();
        for (dir, model, contacts) in [
            ("08_M27C256B", Model::Eprom, [0xc0, 0xff, 0xff, 0xff, 0x03]),
            ("10_SST39SF010A", Model::Flash, [0xe0, 0xff, 0xff, 0xff, 0x0d]),
            ("11_SST39SF040", Model::Flash, [0xf0, 0xff, 0xff, 0xff, 0x0f]),
            ("09_CAT28C64B", Model::Eeprom, [0x80, 0xff, 0xff, 0x7f, 0x03]),
            ("12_AT89C2051", Model::Mcs51, [0x00, 0xfc, 0xff, 0x3f, 0x00]),
            ("05_93C66", Model::Microwire, [0; 5]),
        ] {
            let want = file(&format!("{dir}/a_programmer.bin"));
            let go = |f: &str, mem: Vec<u8>| replay(&root, &format!("{dir}/{f}"), model, mem, contacts);
            go("01_lecture_initiale.pcap", file(&format!("{dir}/contenu_initial.BIN")));
            go("06_lecture_finale.pcap", want.clone());
            if !matches!(model, Model::Eprom | Model::Eeprom) {
                let f = go("03_effacement.pcap", file(&format!("{dir}/contenu_initial.BIN")));
                assert!(f.mem.iter().all(|&b| b == 0xff), "{dir} : effacement non reproduit");
            }
            let f = go("04_programmation.pcap", vec![0xff; want.len()]);
            assert_eq!(f.mem.iter().zip(&want).filter(|(a, b)| a != b).count(), 0, "{dir} : programmation non reproduite");
        }
        // W27C512 : la puce des captures n'a jamais répondu, seules les commandes comptent
        let (dir, contacts) = ("07_W27C512", [0xc0, 0xff, 0xff, 0xff, 0x03]);
        let want = file(&format!("{dir}/a_programmer.bin"));
        let go = |f: &str, mem: Vec<u8>| replay(&root, &format!("{dir}/{f}"), Model::W27, mem, contacts);
        go("01_lecture_initiale.pcap", vec![0xff; want.len()]);
        assert!(go("03_effacement.pcap", vec![0; want.len()]).mem.iter().all(|&b| b == 0xff));
        assert!(go("04_programmation.pcap", vec![0xff; want.len()]).mem == want);
        for (dir, f, contacts) in [("15_SRAM_32K", "01_test.pcap", [0xc0, 0xff, 0xff, 0xff, 0x03]), ("16_SRAM_128K", "01_test_2.pcap", [0xe0, 0xff, 0xff, 0xff, 0x0f]), ("17_SRAM_512K", "01_test.pcap", [0xf0, 0xff, 0xff, 0xff, 0x0f])] {
            let size = file(&format!("{dir}/a_programmer.bin")).len();
            let f = replay(&root, &format!("{dir}/{f}"), Model::Sram, vec![0; size], contacts);
            assert!(f.written >= size, "{dir}");
        }
    }
}

/// Écrit les trames de chaque pilote dans GC_TRACES, pour les comparer à celles de TopWin6.
#[test]
#[ignore = "outil : demande GC_CAPTURES et GC_TRACES"]
fn dump_driver_streams() {
    use crate::parallel::{self, Chip, Kind};
    use crate::{mcs51, microwire};
    let root = std::env::var("GC_CAPTURES").expect("GC_CAPTURES");
    let out = std::env::var("GC_TRACES").expect("GC_TRACES");
    let run = |dir: &str, op: &str, model: Model, mem: Vec<u8>, f: &dyn Fn(&mut Top853, &[u8]) -> crate::Result<()>| {
        let want = std::fs::read(format!("{root}/{dir}/a_programmer.bin")).unwrap();
        let mem = if mem.is_empty() { want.clone() } else { mem };
        let path = format!("{out}/{}_{op}.txt", &dir[..2]);
        let _ = std::fs::remove_file(&path);
        let (_sim, mut dev) = Sim::new(model, mem);
        std::env::set_var("GC_TRACE", &path);
        f(&mut dev, &want).unwrap();
        std::env::remove_var("GC_TRACE");
    };
    let every = |n: usize| (0..n).collect::<Vec<_>>();
    for (dir, model, kind, size) in [
        ("08_M27C256B", Model::Eprom, Kind::Eprom, 32768),
        ("07_W27C512", Model::W27, Kind::W27, 65536),
        ("10_SST39SF010A", Model::Flash, Kind::Flash, 131_072),
        ("09_CAT28C64B", Model::Eeprom, Kind::Eeprom, 8192),
        ("15_SRAM_32K", Model::Sram, Kind::Sram, 32768),
    ] {
        let c = Chip { kind, size };
        run(dir, "lecture", model, vec![], &|d, _| parallel::read(d, c, |_| {}, |_, _| {}).map(drop));
        run(dir, "ecriture", model, vec![0xff; size], &|d, w| parallel::write(d, c, w, &every(size), |_| {}));
        if matches!(kind, Kind::Flash | Kind::W27) {
            run(dir, "effacement", model, vec![0; size], &|d, _| parallel::erase(d, c, |_| {}));
        }
    }
    run("12_AT89C2051", "lecture", Model::Mcs51, vec![], &|d, _| mcs51::read(d, 2048, |_| {}, |_, _| {}).map(drop));
    run("12_AT89C2051", "ecriture", Model::Mcs51, vec![0xff; 2048], &|d, w| mcs51::write(d, 2048, w, &every(2048), |_| {}));
    run("12_AT89C2051", "effacement", Model::Mcs51, vec![0; 2048], &|d, _| mcs51::erase(d, 2048, |_| {}));
    run("05_93C66", "lecture", Model::Microwire, vec![], &|d, _| microwire::read(d, |_| {}, |_, _| {}).map(drop));
    run("05_93C66", "ecriture", Model::Microwire, vec![0xff; 512], &|d, w| microwire::write(d, w, &every(512), |_| {}));
    run("05_93C66", "effacement", Model::Microwire, vec![0; 512], &|d, _| microwire::erase(d, |_| {}));
}
