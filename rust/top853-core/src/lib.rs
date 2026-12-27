//! Protocole du programmateur universel TOP853 (VID 2472 / PID 0103).
//!
//! Relevé sur les captures USB de TopWin6 et validé sur le matériel avec la
//! page GraveoCraft (Web Serial). Ce module reprend le même comportement en
//! Rust, au-dessus du port COM créé par `usbser.sys` (CDC-ACM) :
//!
//! * `usbser.sys` ne remonte les données reçues que par blocs de 4096 octets :
//!   chaque échange est complété par des commandes `07` (lecture du tampon,
//!   64 octets de réponse) jusqu'à 64 réponses ;
//! * le firmware traite les commandes paquet USB par paquet (64 octets) :
//!   aucune commande ne doit chevaucher deux paquets, on comble avec `00` ;
//! * certaines commandes (trames `0E 2D`, contrôle `0E 1F`) doivent partir
//!   seules dans leur transfert : on laisse une courte pause après chaque envoi.

pub mod gal;
pub mod i2c;
pub mod mcs51;
pub mod microwire;
pub mod parallel;
pub mod releve;
mod session;
#[cfg(test)]
mod sim;
mod transport;

pub use transport::{find_ports, Link, PortInfo, Top853};

use thiserror::Error;

#[derive(Debug, Error)]
pub enum Error {
    #[error("port série : {0}")]
    Serial(#[from] serialport::Error),
    #[error("liaison USB perdue : déconnecte, rebranche le programmateur, puis reconnecte ({0})")]
    Io(#[from] std::io::Error),
    #[error("délai dépassé : {got}/{want} octets reçus")]
    Timeout { got: usize, want: usize },
    #[error("opération annulée")]
    Cancelled,
    #[error("{0}")]
    Other(String),
}
pub type Result<T> = std::result::Result<T, Error>;

/// Nature d'une ligne de journal (mêmes catégories que la page web).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogKind {
    Tx,
    Rx,
    Info,
    Ok,
    Err,
}
impl LogKind {
    pub fn as_str(self) -> &'static str {
        match self {
            LogKind::Tx => "tx",
            LogKind::Rx => "rx",
            LogKind::Info => "info",
            LogKind::Ok => "ok",
            LogKind::Err => "err",
        }
    }
}

/// Résultat de l'identification.
#[derive(Debug, Clone)]
pub struct Ident {
    pub version: String,
    pub status: [u8; 3],
}
impl Ident {
    /// TopWin6 obtient `69 0C 02`.
    pub fn is_ok(&self) -> bool {
        self.status == [0x69, 0x0c, 0x02]
    }
}

pub(crate) const READ_BUFFER: u8 = 0x07;
pub(crate) const PIN_LOW: u8 = 0x09;
pub(crate) const PIN_HIGH: u8 = 0x08;

/// Longueur d'une commande d'après son premier octet.
pub(crate) fn cmd_len(b: u8) -> usize {
    match b {
        0x08 | 0x09 | 0x0b | 0x11..=0x13 | 0x26 | 0x29 | 0x2a | 0x3e => 2,
        0x0e => 4,
        0x0a | 0x57 => 3,
        _ => 1,
    }
}

/// Découpe un flux de commandes en paquets de 64 octets sans chevauchement,
/// en comblant avec `00` (commande neutre) ; la fin est alignée sur 64.
pub fn packetize(stream: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(stream.len() + stream.len() / 16 + 64);
    let mut i = 0;
    while i < stream.len() {
        let n = cmd_len(stream[i]).min(stream.len() - i);
        let room = 64 - out.len() % 64;
        if n > room {
            out.resize(out.len() + room, 0);
        }
        out.extend_from_slice(&stream[i..i + n]);
        i += n;
    }
    while out.len() % 64 != 0 {
        out.push(0);
    }
    out
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(" ")
}

pub(crate) fn from_hex(s: &str) -> Vec<u8> {
    let s: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    (0..s.len() / 2)
        .map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap_or(0))
        .collect()
}

/// Somme sur 16 bits, comme le « Sum » de TopWin6.
pub fn checksum(data: &[u8]) -> u16 {
    data.iter().fold(0u16, |s, &b| s.wrapping_add(b as u16))
}

/// Identification : version du firmware puis état.
pub fn identify(dev: &mut Top853) -> Result<Ident> {
    let v = dev.query("0e110000", "demande version")?;
    let s = dev.query("0d", "demande état")?;
    let end = v.iter().take(16).position(|&b| b == 0).unwrap_or(16);
    let version = String::from_utf8_lossy(&v[..end]).trim().to_string();
    Ok(Ident { version, status: [s[0], s[1], s[2]] })
}

/// Initialisation identique à celle de TopWin6 au démarrage.
pub fn init_like_topwin(dev: &mut Top853) -> Result<()> {
    for h in ["0e2c0100", "0e0f0000", "1b", "0e0f0000"] {
        dev.raw(h, "")?;
    }
    let mut pins = from_hex("1b");
    for p in 0..=0x17u8 {
        pins.extend_from_slice(&[0x3e, p]);
    }
    pins.push(READ_BUFFER);
    dev.transaction(&pins, 1, "état des broches", 4000, false)?;
    for h in [
        "0e0f0000", "1b", "0e0f7800", "1b", "0e200000", "1b", "0e130000", "1b", "0a1d86",
        "0e160000", "0e140000", "0e150000", "0e0f0000", "1b", "0e0f7800", "1b", "0e200000", "1b",
    ] {
        dev.raw(h, "")?;
    }
    dev.transaction(&[0x57, 0x00, 0x50, READ_BUFFER], 1, "contrôle 57", 4000, false)?;
    dev.transaction(&[0x57, 0x00, 0x50, READ_BUFFER], 1, "contrôle 57", 4000, false)?;
    dev.raw("0e100000", "")?;
    dev.raw(&format!("0e2d01000000{}", "33".repeat(57)), "configuration des broches 1/3")?;
    dev.raw(&format!("0e2d0200{}", "33".repeat(56)), "configuration des broches 2/3")?;
    dev.raw(&format!("0e2d030028{}00000000", "33".repeat(31)), "configuration des broches 3/3")?;
    dev.raw("0e133200", "VCC = 5,0 V")?;
    dev.raw("1b", "")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packetize_never_straddles() {
        let mut s = vec![0x1b; 63];
        s.extend_from_slice(&[0x0e, 0x13, 0x32, 0x00]);
        let p = packetize(&s);
        assert_eq!(p.len(), 128);
        assert_eq!(p[63], 0x00);
        assert_eq!(&p[64..68], &[0x0e, 0x13, 0x32, 0x00]);
    }

    #[test]
    fn checksum_wraps() {
        assert_eq!(checksum(&[0xff; 0x101]), 0xffu16.wrapping_mul(0x101));
    }
}
