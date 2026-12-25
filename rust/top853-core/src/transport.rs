//! Transport : port COM du TOP853 (pilote CDC `usbser.sys` de Windows).

use crate::{from_hex, hex, packetize, Error, LogKind, Result, READ_BUFFER};
use serialport::{SerialPort, SerialPortType};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::sleep;
use std::time::{Duration, Instant};

pub type LogFn = Box<dyn FnMut(LogKind, String) + Send>;

/// Port COM candidat.
#[derive(Debug, Clone)]
pub struct PortInfo {
    pub name: String,
    pub vid: u16,
    pub pid: u16,
    pub product: Option<String>,
}

/// Liste les ports COM ; ceux du TOP853 (VID 2472, ou 2471 pour la famille TOP) en premier.
pub fn find_ports() -> Vec<PortInfo> {
    let mut v: Vec<PortInfo> = serialport::available_ports()
        .unwrap_or_default()
        .into_iter()
        .map(|p| match p.port_type {
            SerialPortType::UsbPort(u) => PortInfo { name: p.port_name, vid: u.vid, pid: u.pid, product: u.product },
            _ => PortInfo { name: p.port_name, vid: 0, pid: 0, product: None },
        })
        .collect();
    v.sort_by_key(|p| !(p.vid == 0x2472 || p.vid == 0x2471));
    v
}

pub struct Top853 {
    port: Box<dyn SerialPort>,
    rx: Vec<u8>,
    log: LogFn,
    /// Mis à `true` depuis un autre fil pour interrompre une lecture/écriture.
    pub cancel: Arc<AtomicBool>,
    /// N'affiche plus chaque envoi (pendant les longues opérations).
    pub quiet: bool,
    /// Affiche les trames envoyées / reçues dans le journal.
    pub frames: bool,
    /// Pause après chaque morceau de 4 Ko (la page web validée laisse 15 ms).
    pub chunk_pause_ms: u64,
}

impl Top853 {
    /// Ouvre le port et resynchronise le flux.
    pub fn open(name: &str, log: LogFn) -> Result<Self> {
        Self::open_with(name, log, 10, true)
    }

    /// Ouvre le port avec un délai d'attente (`timeout_s`) et, si demandé, resynchronise le flux.
    pub fn open_with(name: &str, log: LogFn, timeout_s: u64, resync: bool) -> Result<Self> {
        // délai long : pendant une programmation le TOP853 fait patienter le PC
        // (≈ 10 ms par octet écrit) ; les lectures, elles, ne bloquent jamais (voir `pull`).
        let port = serialport::new(name, 115_200).timeout(Duration::from_secs(timeout_s.max(1))).open()?;
        let mut dev = Top853 { port, rx: Vec::new(), log, cancel: Arc::new(AtomicBool::new(false)), quiet: false, frames: true, chunk_pause_ms: 15 };
        // comme Chrome (Web Serial) à l'ouverture : DTR et RTS actifs
        let dtr = std::env::var("GC_DTR").map(|v| v != "0").unwrap_or(true);
        let _ = dev.port.write_data_terminal_ready(dtr);
        let _ = dev.port.write_request_to_send(dtr);
        if let Ok(v) = std::env::var("GC_PAUSE") { dev.chunk_pause_ms = v.parse().unwrap_or(15); }
        dev.log(LogKind::Info, format!("Port {name} ouvert"));
        if resync {
            dev.resync()?;
        }
        Ok(dev)
    }

    pub fn log(&mut self, kind: LogKind, text: impl Into<String>) {
        if !self.frames && matches!(kind, LogKind::Tx | LogKind::Rx) {
            return;
        }
        (self.log)(kind, text.into());
    }

    pub fn check_cancel(&self) -> Result<()> {
        if self.cancel.load(Ordering::Relaxed) { Err(Error::Cancelled) } else { Ok(()) }
    }

    /// Écrit en morceaux de 4 Ko (multiples de 64 : l'alignement des paquets est conservé).
    fn write_chunks(&mut self, data: &[u8]) -> Result<()> {
        if let Ok(path) = std::env::var("GC_TRACE") {
            use std::io::Write as _;
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
                let _ = writeln!(f, "{}", crate::hex(data));
            }
        }
        // même rythme que la page web validée : pause après chaque morceau, y compris le dernier
        let many = data.len() > 4096;
        for chunk in data.chunks(4096) {
            self.port.write_all(chunk)?;
            self.port.flush()?;
            if many && self.chunk_pause_ms > 0 {
                sleep(Duration::from_millis(self.chunk_pause_ms));
            }
        }
        Ok(())
    }

    fn describe(data: &[u8], label: &str) -> String {
        let head = hex(&data[..data.len().min(12)]);
        let more = if data.len() > 12 { format!(" … ({} o)", data.len()) } else { String::new() };
        let lab = if label.is_empty() { String::new() } else { format!("   ({label})") };
        format!("→ {head}{more}{lab}")
    }

    /// Envoi brut : une écriture = un transfert USB (trames copiées de TopWin6).
    pub fn raw(&mut self, hexstr: &str, label: &str) -> Result<()> {
        let data = from_hex(hexstr);
        if !self.quiet {
            let d = Self::describe(&data, label);
            self.log(LogKind::Tx, d);
        }
        self.write_chunks(&data)?;
        sleep(Duration::from_millis(20));
        Ok(())
    }

    /// Envoi d'un flux de commandes généré, découpé selon la règle des 64 octets.
    pub fn stream(&mut self, bytes: &[u8], label: &str) -> Result<()> {
        let data = packetize(bytes);
        if !self.quiet {
            let d = Self::describe(&data, label);
            self.log(LogKind::Tx, d);
        }
        self.write_chunks(&data)?;
        sleep(Duration::from_millis(if data.len() > 4096 { 5 } else { self.chunk_pause_ms + 5 }));
        Ok(())
    }

    /// Récupère sans attendre les octets déjà reçus par le pilote ; renvoie leur nombre.
    fn pull(&mut self) -> Result<usize> {
        let avail = self.port.bytes_to_read()? as usize;
        if avail == 0 {
            return Ok(0);
        }
        let start = self.rx.len();
        self.rx.resize(start + avail, 0);
        let k = match self.port.read(&mut self.rx[start..]) {
            Ok(k) => k,
            Err(e) if e.kind() == std::io::ErrorKind::TimedOut => 0,
            Err(e) => {
                self.rx.truncate(start);
                return Err(e.into());
            }
        };
        self.rx.truncate(start + k);
        Ok(k)
    }

    /// Lit sur le port jusqu'à disposer de `n` octets.
    pub fn receive(&mut self, n: usize, timeout_ms: u64) -> Result<Vec<u8>> {
        let t0 = Instant::now();
        while self.rx.len() < n {
            if t0.elapsed() > Duration::from_millis(timeout_ms) {
                let got = self.rx.len();
                self.rx.clear();
                return Err(Error::Timeout { got, want: n });
            }
            if self.pull()? == 0 {
                sleep(Duration::from_millis(1));
            }
        }
        Ok(self.rx.drain(..n).collect())
    }

    fn drain(&mut self, ms: u64) -> usize {
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_millis(ms) {
            if self.pull().unwrap_or(0) == 0 {
                sleep(Duration::from_millis(2));
            }
        }
        let n = self.rx.len();
        self.rx.clear();
        n
    }

    /// Si des réponses manquent, le pilote garde un bloc incomplet : on envoie
    /// des 0x07 un par un jusqu'à ce qu'il se libère, puis on jette ce bloc.
    pub fn resync(&mut self) -> Result<()> {
        self.log(LogKind::Info, "Resynchronisation du flux…");
        let _ = self.drain(30);
        for _ in 0..64 {
            self.port.write_all(&[READ_BUFFER])?;
            self.port.flush()?;
            sleep(Duration::from_millis(15));
            let _ = self.pull();
            if self.rx.len() >= 4096 {
                break;
            }
        }
        let n = self.rx.len() + self.drain(50);
        self.rx.clear();
        if n > 0 {
            self.log(LogKind::Info, format!("Flux aligné ({n} octets écartés)"));
        } else {
            self.log(LogKind::Err, "Aucune réponse : débranche puis rebranche le TOP853");
        }
        Ok(())
    }

    /// Envoie `bytes` (qui contiennent `reads` commandes 0x07) complétés à 64 lectures
    /// et renvoie les `reads × 64` octets utiles. `alone` : la commande part seule,
    /// les 0x07 dans un envoi séparé (indispensable pour 0E 1F).
    pub fn transaction(&mut self, bytes: &[u8], reads: usize, label: &str, timeout_ms: u64, alone: bool) -> Result<Vec<u8>> {
        let pad = (64 - reads % 64) % 64;
        let tag = if pad > 0 { format!("{label} + {pad} lectures de remplissage") } else { label.to_string() };
        if alone {
            self.stream(&bytes[..bytes.len() - 1], label)?;
            sleep(Duration::from_millis(15));
            self.stream(&vec![READ_BUFFER; 1 + pad], &tag)?;
        } else {
            let mut all = bytes.to_vec();
            all.extend(std::iter::repeat_n(READ_BUFFER, pad));
            self.stream(&all, &tag)?;
        }
        match self.receive((reads + pad) * 64, timeout_ms) {
            Ok(mut d) => {
                d.truncate(reads * 64);
                Ok(d)
            }
            Err(e) => {
                let _ = self.resync();
                Err(e)
            }
        }
    }

    /// Commande + lecture du tampon (64 octets).
    pub fn query(&mut self, hexstr: &str, label: &str) -> Result<Vec<u8>> {
        let mut b = from_hex(hexstr);
        b.push(READ_BUFFER);
        let r = self.transaction(&b, 1, label, 4000, false)?;
        let h = hex(&r[..16]);
        self.log(LogKind::Rx, format!("← {h} …"));
        Ok(r)
    }
}
