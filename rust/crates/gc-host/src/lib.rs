//! Côté application : découverte et chargement des pilotes `gc_driver_*`,
//! et emplacements des dossiers de GraveoCraft.
//!
//! Arborescence d'une installation :
//!
//! ```text
//! GraveoCraft\
//! ├─ GraveoCraft.exe
//! ├─ drivers\<modèle>\gc_driver_<modèle>.dll   un dossier par programmateur
//! └─ library\                                   données communes (brochages, fiches, boîtiers)
//! %APPDATA%\GraveoCraft\                        réglages, favoris, journaux, bibliothèque perso
//! Documents\GraveoCraft\                        lectures (.bin / .hex)
//! ```

use gc_plugin_api::{
    parse_devices_csv, DeviceDef, DriverInfo, FnAbiVersion, FnBuf, FnCall, FnFree, FnHandle, FnOpen, GcBuf, GcCallbacks,
    PortCandidate, ProgrammerSheet, Request, SettingsSchema, ABI_VERSION,
};
use libloading::Library;
use std::ffi::{c_char, c_void, CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::Arc;

pub use gc_plugin_api as api;

/// Ce que l'application reçoit d'un pilote pendant une opération.
pub trait Sink: Send + Sync {
    fn log(&self, kind: &'static str, text: &str);
    fn progress(&self, fraction: f32);
    /// Morceau du contenu lu, à l'adresse `offset` (affichage en direct).
    fn data(&self, _offset: usize, _bytes: &[u8]) {}
}

struct Fns {
    devices: FnBuf,
    sheet: FnBuf,
    photo: FnBuf,
    settings: FnBuf,
    detect: FnBuf,
    open: FnOpen,
    call: FnCall,
    cancel: FnHandle,
    close: FnHandle,
    free: FnFree,
}

/// Un pilote chargé.
pub struct Driver {
    pub info: DriverInfo,
    pub path: PathBuf,
    fns: Fns,
    _lib: Arc<Library>,
}

fn dll_name_ok(p: &Path) -> bool {
    let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let stem = name.strip_prefix("lib").unwrap_or(name);
    stem.starts_with("gc_driver_") && (name.ends_with(".dll") || name.ends_with(".so") || name.ends_with(".dylib"))
}

impl Driver {
    /// Charge une bibliothèque de pilote.
    ///
    /// # Safety
    /// Charger une bibliothèque exécute son code : n'ouvrir que des pilotes de confiance.
    pub unsafe fn load(path: &Path) -> Result<Driver, String> {
        let lib = Library::new(path).map_err(|e| format!("{} : {e}", path.display()))?;
        let abi: FnAbiVersion = *lib.get::<FnAbiVersion>(b"gc_abi_version\0").map_err(|e| e.to_string())?;
        let v = abi();
        if v != ABI_VERSION {
            return Err(format!("{} : contrat v{v}, GravéoCraft attend v{ABI_VERSION}", path.display()));
        }
        macro_rules! sym {
            ($t:ty, $n:literal) => {
                *lib.get::<$t>(concat!($n, "\0").as_bytes()).map_err(|e| format!("{} : {}", $n, e))?
            };
        }
        let info_fn: FnBuf = sym!(FnBuf, "gc_info");
        let fns = Fns {
            devices: sym!(FnBuf, "gc_devices"),
            sheet: sym!(FnBuf, "gc_sheet"),
            photo: sym!(FnBuf, "gc_photo"),
            settings: sym!(FnBuf, "gc_settings"),
            detect: sym!(FnBuf, "gc_detect"),
            open: sym!(FnOpen, "gc_open"),
            call: sym!(FnCall, "gc_call"),
            cancel: sym!(FnHandle, "gc_cancel"),
            close: sym!(FnHandle, "gc_close"),
            free: sym!(FnFree, "gc_free"),
        };
        let raw = take(info_fn(), fns.free);
        let info: DriverInfo = serde_json::from_slice(&raw).map_err(|e| format!("gc_info : {e}"))?;
        Ok(Driver { info, path: path.to_path_buf(), fns, _lib: Arc::new(lib) })
    }

    fn buf(&self, f: FnBuf) -> Vec<u8> {
        unsafe { take(f(), self.fns.free) }
    }

    /// Base de puces (CSV fourni par le pilote).
    pub fn devices(&self) -> Result<Vec<DeviceDef>, String> {
        let raw = self.buf(self.fns.devices);
        parse_devices_csv(&String::from_utf8_lossy(&raw)).map_err(|e| format!("{} : {e}", self.info.id))
    }
    /// CSV brut, tel que fourni par le pilote.
    pub fn devices_csv(&self) -> String {
        String::from_utf8_lossy(&self.buf(self.fns.devices)).into_owned()
    }
    pub fn sheet(&self) -> ProgrammerSheet {
        serde_json::from_slice(&self.buf(self.fns.sheet)).unwrap_or_default()
    }
    pub fn photo(&self) -> Vec<u8> {
        self.buf(self.fns.photo)
    }
    pub fn settings(&self) -> SettingsSchema {
        serde_json::from_slice(&self.buf(self.fns.settings)).unwrap_or_default()
    }
    pub fn detect(&self) -> Vec<PortCandidate> {
        serde_json::from_slice(&self.buf(self.fns.detect)).unwrap_or_default()
    }

    /// Ouvre le programmateur sur `port` avec les réglages `settings`.
    pub fn open(&self, port: &str, settings: &serde_json::Value, sink: Arc<dyn Sink>) -> Result<Session, String> {
        let ctx = Box::new(SinkCtx { sink });
        let cb = GcCallbacks { user: &*ctx as *const SinkCtx as *mut c_void, log: log_cb, progress: progress_cb, data: data_cb };
        let cport = CString::new(port).map_err(|e| e.to_string())?;
        let cset = CString::new(settings.to_string()).map_err(|e| e.to_string())?;
        let mut err = GcBuf::empty();
        let h = unsafe { (self.fns.open)(cport.as_ptr(), cset.as_ptr(), cb, &mut err) };
        if h.is_null() {
            let msg = unsafe { take(err, self.fns.free) };
            return Err(String::from_utf8_lossy(&msg).into_owned());
        }
        Ok(Session {
            h: h as usize,
            call: self.fns.call,
            cancel: self.fns.cancel,
            close: self.fns.close,
            free: self.fns.free,
            _ctx: ctx,
            _lib: self._lib.clone(),
        })
    }
}

unsafe fn take(b: GcBuf, free: FnFree) -> Vec<u8> {
    let v = b.to_vec();
    free(b);
    v
}

struct SinkCtx {
    sink: Arc<dyn Sink>,
}
extern "C" fn log_cb(user: *mut c_void, kind: u32, text: *const c_char) {
    let ctx = unsafe { &*(user as *const SinkCtx) };
    let t = unsafe { CStr::from_ptr(text) }.to_string_lossy();
    let k = match kind { 0 => "tx", 1 => "rx", 3 => "ok", 4 => "err", 5 => "warn", _ => "info" };
    ctx.sink.log(k, &t);
}
extern "C" fn progress_cb(user: *mut c_void, f: f32) {
    let ctx = unsafe { &*(user as *const SinkCtx) };
    ctx.sink.progress(f);
}
extern "C" fn data_cb(user: *mut c_void, offset: u64, ptr: *const u8, len: usize) {
    let ctx = unsafe { &*(user as *const SinkCtx) };
    if ptr.is_null() {
        return;
    }
    let b = unsafe { std::slice::from_raw_parts(ptr, len) };
    ctx.sink.data(offset as usize, b);
}

/// Programmateur ouvert.
pub struct Session {
    h: usize,
    call: FnCall,
    cancel: FnHandle,
    close: FnHandle,
    free: FnFree,
    _ctx: Box<SinkCtx>,
    _lib: Arc<Library>,
}
unsafe impl Send for Session {}
unsafe impl Sync for Session {}

/// Permet d'annuler depuis un autre fil pendant qu'une opération tourne.
#[derive(Clone, Copy)]
pub struct Canceller {
    h: usize,
    cancel: FnHandle,
}
impl Canceller {
    pub fn cancel(&self) {
        unsafe { (self.cancel)(self.h as *mut c_void) }
    }
}

impl Session {
    pub fn canceller(&self) -> Canceller {
        Canceller { h: self.h, cancel: self.cancel }
    }
    /// Exécute une requête ; `data` : tampon d'entrée éventuel.
    pub fn call(&self, req: &Request, data: &[u8]) -> Result<Vec<u8>, String> {
        let js = CString::new(serde_json::to_string(req).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        let mut out = GcBuf::empty();
        let code = unsafe { (self.call)(self.h as *mut c_void, js.as_ptr(), data.as_ptr(), data.len(), &mut out) };
        let bytes = unsafe { take(out, self.free) };
        if code == 0 { Ok(bytes) } else { Err(String::from_utf8_lossy(&bytes).into_owned()) }
    }
}
impl Drop for Session {
    fn drop(&mut self) {
        unsafe { (self.close)(self.h as *mut c_void) }
    }
}

/// Cherche et charge les pilotes : dans chaque dossier donné et dans ses sous-dossiers
/// directs (`drivers\top853\gc_driver_top853.dll`), sans doublon d'identifiant.
pub fn load_all(dirs: &[PathBuf], errors: &mut Vec<String>) -> Vec<Driver> {
    let mut out: Vec<Driver> = Vec::new();
    for d in dirs {
        let mut paths = Vec::new();
        let Ok(rd) = std::fs::read_dir(d) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                if let Ok(sub) = std::fs::read_dir(&p) {
                    paths.extend(sub.flatten().map(|e| e.path()).filter(|p| dll_name_ok(p)));
                }
            } else if dll_name_ok(&p) {
                paths.push(p);
            }
        }
        paths.sort();
        for p in paths {
            match unsafe { Driver::load(&p) } {
                Ok(drv) if out.iter().any(|o| o.info.id == drv.info.id) => drop(drv),
                Ok(drv) => out.push(drv),
                Err(e) => errors.push(e),
            }
        }
    }
    out
}

/// Emplacements utilisés par GraveoCraft.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Paths {
    /// dossier de l'exécutable
    pub app: PathBuf,
    /// dossiers où chercher les pilotes, dans l'ordre
    pub drivers: Vec<PathBuf>,
    /// bibliothèque commune (brochages, fiches…), si trouvée
    pub library: Option<PathBuf>,
    /// données de l'utilisateur (%APPDATA%\GraveoCraft)
    pub user: PathBuf,
    /// bibliothèque personnelle (prioritaire sur la commune)
    pub user_library: PathBuf,
    /// journaux enregistrés
    pub logs: PathBuf,
    /// lectures (.bin / .hex)
    pub documents: PathBuf,
}

impl Paths {
    pub fn detect() -> Paths {
        let app = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_default();
        // en développement, l'exécutable est dans rust\target\debug : on remonte jusqu'à trouver library\
        let library = app.ancestors().take(6).map(|a| a.join("library")).find(|p| p.join("pinouts.json").is_file());
        let user = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .unwrap_or_else(|| app.clone())
            .join("GraveoCraft");
        let documents = std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(|h| PathBuf::from(h).join("Documents").join("GraveoCraft"))
            .unwrap_or_else(|| user.join("lectures"));
        Paths {
            drivers: vec![app.join("drivers"), app.clone()],
            library,
            user_library: user.join("library"),
            logs: user.join("logs"),
            user,
            documents,
            app,
        }
    }

    /// Crée les dossiers de l'utilisateur s'ils n'existent pas.
    pub fn ensure_user_dirs(&self) {
        for d in [&self.user, &self.user_library, &self.logs, &self.documents] {
            let _ = std::fs::create_dir_all(d);
        }
    }
}

/// Dossiers où chercher les pilotes : `drivers\` à côté de l'exécutable, puis le dossier de l'exécutable.
pub fn default_dirs() -> Vec<PathBuf> {
    Paths::detect().drivers
}
