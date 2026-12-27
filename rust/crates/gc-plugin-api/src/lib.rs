//! Contrat entre GraveoCraft et ses pilotes de programmateurs.
//!
//! Un pilote est une bibliothèque dynamique (`gc_driver_<nom>.dll` sous
//! Windows), rangée dans `drivers\<nom>\`, qui exporte quelques fonctions en
//! ABI C. Les données structurées circulent en JSON UTF-8, la base de puces
//! en CSV (séparateur `;`), le contenu des puces en tampons d'octets.
//!
//! Côté pilote, il suffit d'implémenter [`Driver`] puis d'appeler
//! [`export_driver!`] : la macro génère toutes les fonctions exportées.
//!
//! Fonctions exportées (version d'ABI [`ABI_VERSION`]) :
//!
//! | symbole | rôle |
//! |---|---|
//! | `gc_abi_version() -> u32` | version du contrat |
//! | `gc_info() -> GcBuf` | [`DriverInfo`] en JSON |
//! | `gc_devices() -> GcBuf` | base de puces en CSV (voir [`DeviceDef`]) |
//! | `gc_sheet() -> GcBuf` | fiche du programmateur ([`ProgrammerSheet`]) en JSON |
//! | `gc_photo() -> GcBuf` | photo du programmateur (PNG/JPEG, peut être vide) |
//! | `gc_settings() -> GcBuf` | description des réglages ([`SettingsSchema`]) en JSON |
//! | `gc_detect() -> GcBuf` | `Vec<PortCandidate>` en JSON |
//! | `gc_open(port, settings_json, callbacks, err) -> handle` | ouvre le programmateur |
//! | `gc_call(handle, req_json, data, len, out) -> i32` | exécute une [`Request`] |
//! | `gc_cancel(handle)` | demande l'arrêt (depuis un autre fil) |
//! | `gc_close(handle)` | ferme |
//! | `gc_free(buf)` | libère un tampon rendu par le pilote |

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::ffi::{c_char, c_void, CStr, CString};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub use serde_json;

/// Version du contrat ; l'hôte refuse un pilote d'une autre version.
pub const ABI_VERSION: u32 = 3;

/* ------------------------------------------------------------------ */
/* Types C                                                             */
/* ------------------------------------------------------------------ */

/// Tampon alloué par le pilote, à rendre avec `gc_free`.
#[repr(C)]
pub struct GcBuf {
    pub ptr: *mut u8,
    pub len: usize,
}
impl GcBuf {
    pub fn empty() -> Self {
        GcBuf { ptr: std::ptr::null_mut(), len: 0 }
    }
    pub fn from_vec(v: Vec<u8>) -> Self {
        let mut b = v.into_boxed_slice();
        let r = GcBuf { ptr: b.as_mut_ptr(), len: b.len() };
        std::mem::forget(b);
        r
    }
    /// # Safety
    /// `self` doit venir de [`GcBuf::from_vec`] dans la même bibliothèque.
    pub unsafe fn free(self) {
        if !self.ptr.is_null() {
            drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(self.ptr, self.len)));
        }
    }
    /// # Safety
    /// `ptr`/`len` doivent désigner une zone valide.
    pub unsafe fn to_vec(&self) -> Vec<u8> {
        if self.ptr.is_null() { Vec::new() } else { std::slice::from_raw_parts(self.ptr, self.len).to_vec() }
    }
}

/// Fonctions de rappel fournies par l'hôte (journal, progression, données lues).
#[repr(C)]
#[derive(Clone, Copy)]
pub struct GcCallbacks {
    pub user: *mut c_void,
    /// `kind` : 0 tx, 1 rx, 2 info, 3 ok, 4 err, 5 warn ; `text` : UTF-8 terminé par 0.
    pub log: extern "C" fn(user: *mut c_void, kind: u32, text: *const c_char),
    /// fraction de 0.0 à 1.0
    pub progress: extern "C" fn(user: *mut c_void, fraction: f32),
    /// octets lus pendant une opération, à l'adresse `offset` de la puce
    pub data: extern "C" fn(user: *mut c_void, offset: u64, ptr: *const u8, len: usize),
}
unsafe impl Send for GcCallbacks {}

pub type FnAbiVersion = unsafe extern "C" fn() -> u32;
pub type FnBuf = unsafe extern "C" fn() -> GcBuf;
pub type FnOpen = unsafe extern "C" fn(port: *const c_char, settings: *const c_char, cb: GcCallbacks, err: *mut GcBuf) -> *mut c_void;
pub type FnCall = unsafe extern "C" fn(h: *mut c_void, req: *const c_char, data: *const u8, len: usize, out: *mut GcBuf) -> i32;
pub type FnHandle = unsafe extern "C" fn(h: *mut c_void);
pub type FnFree = unsafe extern "C" fn(b: GcBuf);

/* ------------------------------------------------------------------ */
/* Données échangées                                                   */
/* ------------------------------------------------------------------ */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriverInfo {
    /// identifiant court, ex. "top853"
    pub id: String,
    pub name: String,
    pub vendor: String,
    pub version: String,
    /// couples (VID, PID) reconnus
    pub usb_ids: Vec<(u16, u16)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortCandidate {
    pub port: String,
    pub label: String,
}

/// Fiche du programmateur, affichée par GraveoCraft (fenêtre « programmateur »).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ProgrammerSheet {
    /// modèle, ex. "TOP853"
    pub model: String,
    /// une ligne de description
    pub description: String,
    /// groupes d'informations (Fabricant, Fournisseur, Matériel…)
    pub groups: Vec<SheetGroup>,
    /// type MIME de la photo rendue par `gc_photo` (vide si pas de photo)
    #[serde(default)]
    pub photo_mime: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SheetGroup {
    pub title: String,
    /// lignes (libellé, valeur)
    pub rows: Vec<(String, String)>,
}

/// Réglages du programmateur : GraveoCraft construit la page d'options à partir de cette description.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SettingsSchema {
    pub tabs: Vec<SettingsTab>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SettingsTab {
    pub title: String,
    pub fields: Vec<SettingField>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingField {
    /// clé de la valeur dans l'objet de réglages
    pub key: String,
    pub label: String,
    #[serde(default)]
    pub help: String,
    /// "bool", "number", "choice" ou "text"
    pub kind: String,
    pub default: serde_json::Value,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub unit: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

impl SettingsSchema {
    /// Objet JSON des valeurs par défaut.
    pub fn defaults(&self) -> serde_json::Value {
        let mut m = serde_json::Map::new();
        for t in &self.tabs {
            for f in &t.fields {
                m.insert(f.key.clone(), f.default.clone());
            }
        }
        serde_json::Value::Object(m)
    }
}

/// Une puce de la base d'un programmateur (une ligne du CSV).
///
/// Colonnes du CSV, dans n'importe quel ordre (la première ligne les nomme) :
/// `cle;categorie;groupe;marque;nom;boitier;broches;broche1_zif;taille;algo;statut;operations;vcc;vpp;parametres`
///
/// * `statut` : `validee`, `famille` (même famille qu'une validée) ou `a_venir`
/// * `operations` : liste séparée par `|` (read, write, erase, blank, verify, detect)
/// * `parametres` : `cle=valeur` séparés par `,` (propres au pilote)
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DeviceDef {
    pub key: String,
    pub cat: String,
    pub group: String,
    pub maker: String,
    pub name: String,
    pub package: String,
    pub pins: u8,
    /// broche du ZIF en face de la broche 1 de la puce (0 : placement inconnu)
    pub pin1: u8,
    pub size: usize,
    pub algo: String,
    pub status: String,
    pub ops: Vec<String>,
    pub vcc: Option<f32>,
    pub vpp: Option<f32>,
    pub params: BTreeMap<String, String>,
}

impl DeviceDef {
    pub fn param(&self, k: &str) -> Option<&str> {
        self.params.get(k).map(String::as_str)
    }
    pub fn can(&self, op: &str) -> bool {
        self.ops.iter().any(|o| o == op)
    }
}

/// Lit une base de puces au format CSV de GraveoCraft.
pub fn parse_devices_csv(text: &str) -> Result<Vec<DeviceDef>, String> {
    let mut lines = text.lines().enumerate().filter(|(_, l)| !l.trim().is_empty() && !l.trim_start().starts_with('#'));
    let (_, head) = lines.next().ok_or("CSV vide")?;
    let cols: Vec<String> = head.trim_start_matches('\u{feff}').split(';').map(|c| c.trim().to_lowercase()).collect();
    let idx = |name: &str| cols.iter().position(|c| c == name);
    let need = |name: &str| idx(name).ok_or_else(|| format!("colonne « {name} » absente du CSV"));
    let (ck, cn) = (need("cle")?, need("nom")?);
    let get = |v: &[&str], name: &str| idx(name).and_then(|i| v.get(i)).map(|s| s.trim().to_string()).unwrap_or_default();
    let mut out = Vec::new();
    for (no, l) in lines {
        let v: Vec<&str> = l.split(';').collect();
        if v.len() <= ck.max(cn) {
            return Err(format!("ligne {} : colonnes manquantes", no + 1));
        }
        let num = |s: String| s.replace(',', ".").parse::<f32>().ok();
        let params = get(&v, "parametres")
            .split(',')
            .filter_map(|kv| kv.split_once('=').map(|(k, v)| (k.trim().to_string(), v.trim().to_string())))
            .collect();
        out.push(DeviceDef {
            key: v[ck].trim().to_string(),
            cat: get(&v, "categorie"),
            group: get(&v, "groupe"),
            maker: get(&v, "marque"),
            name: v[cn].trim().to_string(),
            package: get(&v, "boitier"),
            pins: get(&v, "broches").parse().unwrap_or(0),
            pin1: get(&v, "broche1_zif").parse().unwrap_or(0),
            size: get(&v, "taille").parse().unwrap_or(0),
            algo: get(&v, "algo"),
            status: match get(&v, "statut").as_str() { "" => "a_venir".into(), s => s.to_string() },
            ops: get(&v, "operations").split('|').map(str::trim).filter(|s| !s.is_empty()).map(String::from).collect(),
            vcc: num(get(&v, "vcc")),
            vpp: num(get(&v, "vpp")),
            params,
        });
    }
    Ok(out)
}

/// Requête envoyée à `gc_call`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Request {
    /// réponse : JSON { "version", "status": [..], "ok" }
    Identify,
    /// prépare le programmateur (séquence de démarrage)
    Init,
    /// réponse : contenu de la puce
    Read { device: String },
    /// données : tampon complet de la puce ; `addrs` vide = toutes les adresses
    Write { device: String, #[serde(default)] addrs: Vec<usize>, #[serde(default)] params: serde_json::Value },
    Erase { device: String },
    /// Relève le fonctionnement d'une GAL par ses broches, sans lire ses fusibles.
    /// Réponse : JSON { "lgl" : équations LogiGAL, "outputs": [broche…], "unused": [broche…], "samples" }
    Analyze { device: String },
    /// Recherche la puce présente dans le support. Réponse : JSON { "found", "family", "acks", "candidates": [clé…], "detail" }
    Detect { #[serde(default)] family: Option<String> },
    /// Applique de nouveaux réglages (mêmes clés que [`SettingsSchema`]).
    Configure { values: serde_json::Value },
}

/* ------------------------------------------------------------------ */
/* Côté pilote                                                         */
/* ------------------------------------------------------------------ */

#[derive(Debug, Clone, Copy)]
pub enum LogKind {
    Tx = 0,
    Rx = 1,
    Info = 2,
    Ok = 3,
    Err = 4,
    Warn = 5,
}

/// Accès aux rappels de l'hôte, donné au pilote.
#[derive(Clone)]
pub struct Host {
    cb: GcCallbacks,
    pub cancel: Arc<AtomicBool>,
}
impl Host {
    pub fn log(&self, kind: LogKind, text: &str) {
        let c = CString::new(text.replace('\0', " ")).unwrap_or_default();
        (self.cb.log)(self.cb.user, kind as u32, c.as_ptr());
    }
    pub fn progress(&self, f: f32) {
        (self.cb.progress)(self.cb.user, f);
    }
    /// Transmet à l'hôte un morceau du contenu lu (affichage en direct).
    pub fn data(&self, offset: usize, bytes: &[u8]) {
        (self.cb.data)(self.cb.user, offset as u64, bytes.as_ptr(), bytes.len());
    }
    pub fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }
}

/// À implémenter par chaque pilote.
pub trait Driver: Sized + Send {
    fn info() -> DriverInfo;
    /// base de puces au format CSV (voir [`DeviceDef`])
    fn devices_csv() -> &'static str;
    fn sheet() -> ProgrammerSheet;
    /// photo du programmateur (vide si aucune)
    fn photo() -> &'static [u8] {
        &[]
    }
    fn settings() -> SettingsSchema {
        SettingsSchema::default()
    }
    fn detect() -> Vec<PortCandidate>;
    /// `settings` : valeurs des réglages (objet JSON, éventuellement incomplet)
    fn open(port: &str, settings: &serde_json::Value, host: Host) -> Result<Self, String>;
    /// exécute une requête ; `data` = tampon d'entrée (écriture) ; renvoie les octets de réponse
    fn call(&mut self, req: Request, data: &[u8]) -> Result<Vec<u8>, String>;
}

/// Poignée opaque rendue par `gc_open`.
pub struct Handle<D> {
    pub cancel: Arc<AtomicBool>,
    pub inner: std::sync::Mutex<D>,
}

fn json_buf<T: Serialize>(v: &T) -> GcBuf {
    GcBuf::from_vec(serde_json::to_vec(v).unwrap_or_default())
}

#[doc(hidden)]
pub mod rt {
    use super::*;

    pub fn info<D: Driver>() -> GcBuf {
        json_buf(&D::info())
    }
    pub fn devices<D: Driver>() -> GcBuf {
        GcBuf::from_vec(D::devices_csv().as_bytes().to_vec())
    }
    pub fn sheet<D: Driver>() -> GcBuf {
        json_buf(&D::sheet())
    }
    pub fn photo<D: Driver>() -> GcBuf {
        GcBuf::from_vec(D::photo().to_vec())
    }
    pub fn settings<D: Driver>() -> GcBuf {
        json_buf(&D::settings())
    }
    pub fn detect<D: Driver>() -> GcBuf {
        json_buf(&D::detect())
    }
    /// # Safety
    /// pointeurs fournis par l'hôte selon le contrat.
    pub unsafe fn open<D: Driver>(port: *const c_char, settings: *const c_char, cb: GcCallbacks, err: *mut GcBuf) -> *mut c_void {
        let port = if port.is_null() { String::new() } else { CStr::from_ptr(port).to_string_lossy().into_owned() };
        let settings: serde_json::Value =
            if settings.is_null() { serde_json::Value::Null } else { serde_json::from_slice(CStr::from_ptr(settings).to_bytes()).unwrap_or_default() };
        let cancel = Arc::new(AtomicBool::new(false));
        let host = Host { cb, cancel: cancel.clone() };
        match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| D::open(&port, &settings, host))) {
            Ok(Ok(d)) => Box::into_raw(Box::new(Handle { cancel, inner: std::sync::Mutex::new(d) })) as *mut c_void,
            Ok(Err(e)) => {
                if !err.is_null() { *err = GcBuf::from_vec(e.into_bytes()); }
                std::ptr::null_mut()
            }
            Err(_) => {
                if !err.is_null() { *err = GcBuf::from_vec("le pilote a planté à l'ouverture".as_bytes().to_vec()); }
                std::ptr::null_mut()
            }
        }
    }
    /// # Safety
    /// `h` vient de `open` ; autres pointeurs selon le contrat.
    pub unsafe fn call<D: Driver>(h: *mut c_void, req: *const c_char, data: *const u8, len: usize, out: *mut GcBuf) -> i32 {
        let h = &*(h as *const Handle<D>);
        let set = |b: GcBuf| if !out.is_null() { *out = b };
        let req: Request = match serde_json::from_slice(CStr::from_ptr(req).to_bytes()) {
            Ok(r) => r,
            Err(e) => { set(GcBuf::from_vec(format!("requête invalide : {e}").into_bytes())); return 2; }
        };
        let data = if data.is_null() { &[][..] } else { std::slice::from_raw_parts(data, len) };
        h.cancel.store(false, Ordering::Relaxed);
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let mut d = h.inner.lock().map_err(|_| "pilote verrouillé".to_string())?;
            d.call(req, data)
        }));
        match r {
            Ok(Ok(v)) => { set(GcBuf::from_vec(v)); 0 }
            Ok(Err(e)) => { set(GcBuf::from_vec(e.into_bytes())); 1 }
            Err(_) => { set(GcBuf::from_vec("le pilote a planté".as_bytes().to_vec())); 3 }
        }
    }
    /// # Safety
    /// `h` vient de `open`.
    pub unsafe fn cancel<D: Driver>(h: *mut c_void) {
        if !h.is_null() { (*(h as *const Handle<D>)).cancel.store(true, Ordering::Relaxed); }
    }
    /// # Safety
    /// `h` vient de `open` et n'est plus utilisé ensuite.
    pub unsafe fn close<D: Driver>(h: *mut c_void) {
        if !h.is_null() { drop(Box::from_raw(h as *mut Handle<D>)); }
    }
}

/// Génère les fonctions exportées d'un pilote.
#[macro_export]
macro_rules! export_driver {
    ($t:ty) => {
        #[no_mangle] pub extern "C" fn gc_abi_version() -> u32 { $crate::ABI_VERSION }
        #[no_mangle] pub extern "C" fn gc_info() -> $crate::GcBuf { $crate::rt::info::<$t>() }
        #[no_mangle] pub extern "C" fn gc_devices() -> $crate::GcBuf { $crate::rt::devices::<$t>() }
        #[no_mangle] pub extern "C" fn gc_sheet() -> $crate::GcBuf { $crate::rt::sheet::<$t>() }
        #[no_mangle] pub extern "C" fn gc_photo() -> $crate::GcBuf { $crate::rt::photo::<$t>() }
        #[no_mangle] pub extern "C" fn gc_settings() -> $crate::GcBuf { $crate::rt::settings::<$t>() }
        #[no_mangle] pub extern "C" fn gc_detect() -> $crate::GcBuf { $crate::rt::detect::<$t>() }
        /// # Safety
        /// contrat GraveoCraft
        #[no_mangle] pub unsafe extern "C" fn gc_open(p: *const ::std::ffi::c_char, s: *const ::std::ffi::c_char, cb: $crate::GcCallbacks, err: *mut $crate::GcBuf) -> *mut ::std::ffi::c_void { $crate::rt::open::<$t>(p, s, cb, err) }
        /// # Safety
        /// contrat GraveoCraft
        #[no_mangle] pub unsafe extern "C" fn gc_call(h: *mut ::std::ffi::c_void, r: *const ::std::ffi::c_char, d: *const u8, l: usize, o: *mut $crate::GcBuf) -> i32 { $crate::rt::call::<$t>(h, r, d, l, o) }
        /// # Safety
        /// contrat GraveoCraft
        #[no_mangle] pub unsafe extern "C" fn gc_cancel(h: *mut ::std::ffi::c_void) { $crate::rt::cancel::<$t>(h) }
        /// # Safety
        /// contrat GraveoCraft
        #[no_mangle] pub unsafe extern "C" fn gc_close(h: *mut ::std::ffi::c_void) { $crate::rt::close::<$t>(h) }
        /// # Safety
        /// tampon rendu par ce pilote
        #[no_mangle] pub unsafe extern "C" fn gc_free(b: $crate::GcBuf) { b.free() }
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_roundtrip() {
        let csv = "cle;categorie;groupe;marque;nom;boitier;broches;broche1_zif;taille;algo;statut;operations;vcc;vpp;parametres\n\
                   # commentaire\n\
                   G_24C65;Mémoires série;I²C (24Cxx);Générique;24C65;DIP-8;8;17;8192;P24C853;validee;read|write;5,0;;engine=i2c,ab=2\n";
        let d = parse_devices_csv(csv).unwrap();
        assert_eq!(d.len(), 1);
        assert_eq!((d[0].pins, d[0].pin1, d[0].size), (8, 17, 8192));
        assert_eq!(d[0].vcc, Some(5.0));
        assert_eq!(d[0].vpp, None);
        assert_eq!(d[0].param("ab"), Some("2"));
        assert!(d[0].can("write"));
    }
}
