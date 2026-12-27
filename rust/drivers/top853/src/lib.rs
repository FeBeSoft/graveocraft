//! Pilote GraveoCraft du programmateur TOP853 (`drivers\top853\gc_driver_top853.dll`).
//!
//! Tout ce qui est propre au TOP853 vit ici et est embarqué dans la DLL :
//!
//! * `devices.csv` : puces gérées, placement dans le ZIF, algorithme, paramètres ;
//! * la fiche du programmateur (fabricant, fournisseur…) et `photo.png` ;
//! * la description des réglages (page « TOP853 » des options de GraveoCraft) ;
//! * les routines (protocole relevé sur TopWin6, dans `top853-core`).

use gc_plugin_api::{
    export_driver, parse_devices_csv, serde_json, DeviceDef, Driver, DriverInfo, Host, LogKind, PortCandidate, ProgrammerSheet,
    Request, SettingField, SettingsSchema, SettingsTab, SheetGroup,
};
use serde_json::{json, Value};
use std::sync::OnceLock;
use top853_core::{gal, i2c, mcs51, microwire, parallel, releve, LogKind as CoreKind, Top853};

static DEVICES_CSV: &str = include_str!("devices.csv");
static PHOTO: &[u8] = include_bytes!("photo.png");

fn db() -> &'static Vec<DeviceDef> {
    static DB: OnceLock<Vec<DeviceDef>> = OnceLock::new();
    DB.get_or_init(|| parse_devices_csv(DEVICES_CSV).expect("devices.csv invalide"))
}

fn find(key: &str) -> Result<&'static DeviceDef, String> {
    db().iter().find(|d| d.key == key).ok_or_else(|| format!("puce inconnue : {key}"))
}

/// Moteur qui sait piloter une puce, d'après `engine=` dans `devices.csv`.
#[derive(Debug, Clone, Copy)]
enum Engine {
    I2c(i2c::Chip),
    Parallel(parallel::Chip),
    Mcs51(usize),
    Microwire,
    Gal(gal::Chip),
}

fn engine(d: &DeviceDef) -> Result<Engine, String> {
    let parallel = |kind| Ok(Engine::Parallel(parallel::Chip { kind, size: d.size }));
    match d.param("engine") {
        Some("i2c") => {
            let ab = d.param("ab").and_then(|v| v.parse().ok()).unwrap_or(2);
            Ok(Engine::I2c(i2c::Chip { size: d.size, addr_bytes: ab }))
        }
        Some("eprom") => parallel(parallel::Kind::Eprom),
        Some("eprom512") => parallel(parallel::Kind::Eprom512),
        Some("w27") => parallel(parallel::Kind::W27),
        Some("flash") => parallel(parallel::Kind::Flash),
        Some("eeprom") => parallel(parallel::Kind::Eeprom),
        Some("sram") => parallel(parallel::Kind::Sram),
        Some("mcs51") => Ok(Engine::Mcs51(d.size)),
        Some("microwire") if d.size == microwire::SIZE => Ok(Engine::Microwire),
        Some("gal") => [gal::ATF16V8B, gal::GAL20V8B]
            .into_iter()
            .find(|c| c.size() == d.size && d.vpp.is_some_and(|v| (v * 10.0).round() as u8 == c.vpp))
            .map(Engine::Gal)
            .ok_or_else(|| format!("{} : taille ou tension de lecture inconnue", d.name)),
        _ => Err(format!("{} : algorithme pas encore pris en charge", d.name)),
    }
}

/// Puce demandée, si l'opération est déclarée dans `devices.csv`.
fn device_for(key: &str, op: &str) -> Result<(&'static DeviceDef, Engine), String> {
    let d = find(key)?;
    let e = engine(d)?;
    if !d.can(op) {
        return Err(format!("{} : opération « {op} » non disponible", d.name));
    }
    Ok((d, e))
}

fn num(v: &Value, k: &str, def: f64) -> f64 {
    v.get(k).and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.replace(',', ".").parse().ok()))).unwrap_or(def)
}
fn flag(v: &Value, k: &str, def: bool) -> bool {
    v.get(k).and_then(Value::as_bool).unwrap_or(def)
}

fn field(key: &str, label: &str, help: &str, kind: &str, default: Value) -> SettingField {
    SettingField { key: key.into(), label: label.into(), help: help.into(), kind: kind.into(), default, unit: String::new(), choices: vec![], min: None, max: None }
}
fn number(key: &str, label: &str, help: &str, default: f64, unit: &str, min: f64, max: f64) -> SettingField {
    let mut f = field(key, label, help, "number", json!(default));
    f.unit = unit.into();
    f.min = Some(min);
    f.max = Some(max);
    f
}

pub struct Top853Driver {
    dev: Top853,
    host: Host,
    inited: bool,
}

impl Top853Driver {
    fn ensure_init(&mut self) -> Result<(), String> {
        if !self.inited {
            self.host.log(LogKind::Info, "Initialisation du programmateur (séquence TopWin6)…");
            top853_core::init_like_topwin(&mut self.dev).map_err(|e| e.to_string())?;
            self.inited = true;
        }
        Ok(())
    }

    fn apply(&mut self, v: &Value) {
        self.dev.chunk_pause_ms = num(v, "chunk_pause_ms", 15.0).clamp(0.0, 200.0) as u64;
        self.dev.frames = flag(v, "log_frames", true);
        self.dev.contact_check = flag(v, "contact_check", true);
        i2c::set_slow(num(v, "i2c_slow", 3.0) as usize);
    }
}

impl Driver for Top853Driver {
    fn info() -> DriverInfo {
        DriverInfo {
            id: "top853".into(),
            name: "TOP853".into(),
            vendor: "TOP".into(),
            version: env!("CARGO_PKG_VERSION").into(),
            usb_ids: vec![(0x2472, 0x0103)],
        }
    }

    fn devices_csv() -> &'static str {
        DEVICES_CSV
    }

    fn sheet() -> ProgrammerSheet {
        let g = |t: &str, rows: &[(&str, &str)]| SheetGroup { title: t.into(), rows: rows.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect() };
        ProgrammerSheet {
            model: "TOP853".into(),
            description: "Programmateur universel USB · support ZIF 40 broches".into(),
            groups: vec![
                g("Fabricant", &[
                    ("Marque", "Topwin (Topwin Software / Top Electronic)"),
                    ("Modèle", "TOP853"),
                    ("Logiciel d'origine", "TopWin6"),
                    ("Site", "topwin6.com · top2048.com"),
                    ("Documentation", "http://www.primrosebank.net/computers/maint/tools/top853.htm (page obsolète)"),
                ]),
                g("Fournisseur", &[
                    ("Revendeurs", "SainSmart, Aidetek, vendeurs eBay et AliExpress"),
                    ("Fiche revendeur", "https://www.sainsmart.com/products/sainsmart-top853-universal-interface-usb-programmer-usb-universal-programmer-top853"),
                    ("Référence", "TOP853 (TopUSB / TopUSB3 selon le lot de pilotes)"),
                    ("Notice", "http://www.primrosebank.net/computers/maint/tools/documents/TopWin6Manual_e.pdf"),
                    ("Manuel TopWin", "https://www.mantech.co.za/Datasheets/Products/TOP2005.pdf"),
                    ("Garantie", "1 à 2 ans à l'achat · appareil plus fabriqué"),
                ]),
                g("Matériel", &[("Support", "ZIF 40 broches"), ("Connexion", "USB · port COM (usbser)"), ("Identifiants USB", "VID 2472 / PID 0103")]),
            ],
            photo_mime: "image/png".into(),
        }
    }

    fn photo() -> &'static [u8] {
        PHOTO
    }

    fn settings() -> SettingsSchema {
        SettingsSchema {
            tabs: vec![
                SettingsTab {
                    title: "Connexion".into(),
                    fields: vec![
                        field("port", "Port", "« auto » : détection par VID/PID 2472:0103 ; sinon le nom du port (COM5…).", "text", json!("auto")),
                        number("timeout_s", "Délai d'attente", "Durée maximale d'un envoi vers le programmateur.", 10.0, "s", 3.0, 60.0),
                        field("resync", "Resynchroniser à la connexion", "Écarte les réponses restées d'une session précédente.", "bool", json!(true)),
                    ],
                },
                SettingsTab {
                    title: "Avancé".into(),
                    fields: vec![
                        number("chunk_pause_ms", "Pause entre deux envois", "Rythme de la page web validée sur le matériel : 15 ms.", 15.0, "ms", 0.0, 200.0),
                        number("i2c_slow", "Ralentissement de l'horloge I²C", "La 24C65 a besoin de ×2 au minimum ; ×3 garde une marge.", 3.0, "×", 2.0, 8.0),
                        field("contact_check", "Contrôler les contacts", "Refuse d'écrire ou d'effacer si une broche de la puce ne touche pas le support (puces parallèles et AT89C2051).", "bool", json!(true)),
                        field("log_frames", "Trames USB dans le journal", "Affiche les commandes envoyées et les réponses.", "bool", json!(true)),
                    ],
                },
            ],
        }
    }

    fn detect() -> Vec<PortCandidate> {
        top853_core::find_ports()
            .into_iter()
            .filter(|p| p.vid == 0x2472 && p.pid == 0x0103)
            .map(|p| PortCandidate { label: format!("TOP853 ({})", p.name), port: p.name })
            .collect()
    }

    fn open(port: &str, settings: &Value, host: Host) -> Result<Self, String> {
        let h = host.clone();
        let log = Box::new(move |k: CoreKind, t: String| {
            let kind = match k {
                CoreKind::Tx => LogKind::Tx,
                CoreKind::Rx => LogKind::Rx,
                CoreKind::Info => LogKind::Info,
                CoreKind::Ok => LogKind::Ok,
                CoreKind::Err => LogKind::Err,
            };
            h.log(kind, &t);
        });
        let timeout = num(settings, "timeout_s", 10.0).clamp(3.0, 60.0) as u64;
        let mut dev = Top853::open_with(port, log, timeout, flag(settings, "resync", true)).map_err(|e| e.to_string())?;
        dev.cancel = host.cancel.clone();
        let mut d = Top853Driver { dev, host, inited: false };
        d.apply(settings);
        Ok(d)
    }

    fn call(&mut self, req: Request, data: &[u8]) -> Result<Vec<u8>, String> {
        let host = self.host.clone();
        let prog = move |f: f32| host.progress(f);
        match req {
            Request::Identify => {
                let i = top853_core::identify(&mut self.dev).map_err(|e| e.to_string())?;
                Ok(serde_json::to_vec(&json!({ "version": i.version, "status": i.status, "ok": i.is_ok() })).unwrap())
            }
            Request::Init => {
                self.inited = false;
                self.ensure_init()?;
                Ok(Vec::new())
            }
            Request::Configure { values } => {
                self.apply(&values);
                self.host.log(LogKind::Info, "Réglages du TOP853 appliqués");
                Ok(Vec::new())
            }
            Request::Read { device } => {
                let (_, e) = device_for(&device, "read")?;
                self.ensure_init()?;
                let h = self.host.clone();
                let block = move |o: usize, b: &[u8]| h.data(o, b);
                let dev = &mut self.dev;
                match e {
                    Engine::I2c(c) => i2c::read(dev, c, prog, block),
                    Engine::Parallel(c) => parallel::read(dev, c, prog, block),
                    Engine::Mcs51(size) => mcs51::read(dev, size, prog, block),
                    Engine::Microwire => microwire::read(dev, prog, block),
                    Engine::Gal(c) => gal::read(dev, c, prog, block),
                }
                .map_err(|e| e.to_string())
            }
            Request::Write { device, addrs, params } => {
                let (d, e) = device_for(&device, "write")?;
                if data.len() < d.size {
                    return Err(format!("tampon de {} octets, la puce en fait {}", data.len(), d.size));
                }
                let mut addrs: Vec<usize> = if addrs.is_empty() { (0..d.size).collect() } else { addrs };
                addrs.sort_unstable();
                let wait = params.get("wait").and_then(|v| v.as_u64()).unwrap_or(10) as usize;
                self.ensure_init()?;
                let dev = &mut self.dev;
                match e {
                    Engine::I2c(c) => i2c::write(dev, c, data, &addrs, wait, prog),
                    Engine::Parallel(c) => parallel::write(dev, c, data, &addrs, prog),
                    Engine::Mcs51(size) => mcs51::write(dev, size, data, &addrs, prog),
                    Engine::Microwire => microwire::write(dev, data, &addrs, prog),
                    Engine::Gal(c) => gal::write(dev, c, data, &addrs, prog),
                }
                .map_err(|e| e.to_string())?;
                Ok(Vec::new())
            }
            Request::Erase { device } => {
                let (_, e) = device_for(&device, "erase")?;
                self.ensure_init()?;
                let dev = &mut self.dev;
                match e {
                    // une 24Cxx n'a pas de commande d'effacement : on y écrit FF
                    Engine::I2c(c) => i2c::write(dev, c, &vec![0xff; c.size], &(0..c.size).collect::<Vec<_>>(), 10, prog),
                    Engine::Parallel(c) => parallel::erase(dev, c, prog),
                    Engine::Mcs51(size) => mcs51::erase(dev, size, prog),
                    Engine::Microwire => microwire::erase(dev, prog),
                    Engine::Gal(c) => gal::erase(dev, c, prog),
                }
                .map_err(|e| e.to_string())?;
                Ok(Vec::new())
            }
            Request::Analyze { device } => {
                let (d, e) = device_for(&device, "analyze")?;
                if !matches!(e, Engine::Gal(gal::ATF16V8B)) {
                    return Err(format!("{} : opération « analyze » non disponible", d.name));
                }
                self.ensure_init()?;
                let r = releve::analyse(&mut self.dev, prog).map_err(|e| e.to_string())?;
                let lgl = r.lgl().map_err(|e| e.to_string())?;
                Ok(serde_json::to_vec(&json!({ "lgl": lgl, "outputs": r.sorties(), "unused": releve::numeros(r.libres), "samples": r.mesures })).unwrap())
            }
            Request::Detect { family } => {
                if family.as_deref().is_some_and(|f| f != "i2c") {
                    return Err("détection disponible pour l'instant sur les EEPROM I²C (24Cxx) seulement".into());
                }
                self.ensure_init()?;
                let acks = i2c::scan(&mut self.dev).map_err(|e| e.to_string())?;
                let all = |pfx: &[&str]| -> Vec<String> {
                    db().iter().filter(|d| d.can("read") && pfx.iter().any(|p| d.name.to_uppercase().contains(p))).map(|d| d.key.clone()).collect()
                };
                let (found, detail, cands) = match acks.len() {
                    0 => (false, "Aucune EEPROM I²C ne répond : vérifie le placement (broche 1 en face de ZIF 17, encoche vers le levier) et le sens de la puce.".to_string(), vec![]),
                    8 => (true, "Répond sur les 8 blocs (A0…AE) : 24C16 (2 Ko).".into(), all(&["24C16", "24LC16"])),
                    4 => (true, "Répond sur 4 blocs : 24C08 (1 Ko).".into(), all(&["24C08", "24LC08"])),
                    2 => (true, "Répond sur 2 blocs : 24C04 (512 o).".into(), all(&["24C04", "24LC04"])),
                    1 => (true, "Répond sur une seule adresse (A0) : 24C01/02 ou 24C32 à 24C512. Une 24Cxx n'a pas d'identifiant : choisis la référence imprimée sur le boîtier.".into(), vec![]),
                    _ => (true, format!("Réponse inhabituelle ({} adresses) : puce à adresse A0-A2 non nulle ?", acks.len()), vec![]),
                };
                let a: Vec<String> = acks.iter().map(|c| format!("{c:02X}")).collect();
                Ok(serde_json::to_vec(&json!({ "found": found, "family": "i2c", "acks": a, "candidates": cands, "detail": detail })).unwrap())
            }
        }
    }
}

export_driver!(Top853Driver);

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn database_loads() {
        let d = db();
        assert!(d.len() > 1000);
        let c = find("Generique_24C65_8KX8").unwrap();
        assert_eq!((c.pins, c.pin1, c.size), (8, 17, 8192));
        assert!(matches!(engine(c), Ok(Engine::I2c(i2c::Chip { size: 8192, addr_bytes: 2 }))));
        assert!(matches!(engine(find("ATMEL_AT24C16").unwrap()), Ok(Engine::I2c(i2c::Chip { addr_bytes: 1, .. }))));
        assert!(!Top853Driver::settings().tabs.is_empty());
        assert!(PHOTO.starts_with(b"\x89PNG"));
    }
    /// Toute puce proposée à l'utilisateur a un moteur, une taille et un placement cohérents.
    #[test]
    fn usable_devices_have_an_engine() {
        for d in db().iter().filter(|d| !d.ops.is_empty()) {
            let e = engine(d).unwrap();
            let place = match e {
                Engine::I2c(_) => (8, 17),
                Engine::Microwire => (8, 15),
                Engine::Gal(c) => if c.width == 32 { (20, 11) } else { (24, 9) },
                Engine::Mcs51(size) => { assert_eq!(size, 2048); (20, 11) }
                Engine::Parallel(c) => match c.kind {
                    parallel::Kind::Eprom => { assert_eq!(c.size, 32768); (28, 7) }
                    parallel::Kind::W27 | parallel::Kind::Eprom512 => { assert_eq!(c.size, 65536); (28, 7) }
                    parallel::Kind::Eeprom => { assert_eq!(c.size, 8192); (28, 7) }
                    parallel::Kind::Sram if c.size == 32768 => (28, 7),
                    _ => (32, 5),
                },
            };
            assert_eq!((d.pins, d.pin1), place, "{}", d.key);
            assert!(d.can("read") && d.can("write") && d.status != "a_venir", "{}", d.key);
        }
    }

    #[test]
    fn chips_captured_on_topwin_are_enabled() {
        for (key, ops) in [
            ("AMD_Am27C256_12_75V", "read|write|blank|verify"),
            ("SGS_THOMSON_M27CC512", "read|write|blank|verify"),
            ("WINBOND_W27C512", "read|write|erase|blank|verify"),
            ("SST_SST39SF010", "read|write|erase|blank|verify"),
            ("SST_SST39SF040", "read|write|erase|blank|verify"),
            ("CATALYST_CAT28C64", "read|write|blank|verify"),
            ("ATMEL_AT89C2051_2K", "read|write|erase|blank|verify"),
            ("G_n_rique_93C66_512x8", "read|write|erase|blank|verify"),
            ("STAND_62256_32Kx8", "read|write|verify"),
            ("STAND_628128_128Kx8", "read|write|verify"),
            ("STAND_628512_512Kx8", "read|write|verify"),
            ("ATMEL_ATF16V8B", "read|write|erase|blank|verify|analyze"),
            ("LATTICE_GAL20V8B", "read|write|erase|blank|verify"),
        ] {
            assert_eq!(find(key).unwrap().ops.join("|"), ops, "{key}");
        }
        assert!(matches!(engine(find("ATMEL_ATF16V8B").unwrap()), Ok(Engine::Gal(gal::ATF16V8B))));
        assert!(matches!(engine(find("LATTICE_GAL20V8B").unwrap()), Ok(Engine::Gal(gal::GAL20V8B))));
        for k in ["AMD_Am27C256_12_75V", "SGS_THOMSON_M27CC512"] {
            assert!(device_for(k, "erase").is_err(), "une EPROM ne s'efface qu'aux UV");
        }
    }
}
