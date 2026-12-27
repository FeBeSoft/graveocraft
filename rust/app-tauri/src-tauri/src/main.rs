// GraveoCraft - application Tauri.
//
// L'application ne connaît aucun programmateur : elle charge au démarrage les
// pilotes `drivers\<modèle>\gc_driver_<modèle>.dll` et leur transmet les
// requêtes de l'interface. Elle gère aussi la bibliothèque commune
// (`library\`), les réglages de l'utilisateur (%APPDATA%\GraveoCraft) et les
// fichiers (.bin / .hex, journaux).
// Pas de console noire, même en version de développement : tout passe par le journal de l'interface.
#![windows_subsystem = "windows"]

mod dialogue;
mod equations;
mod lectures;
mod rapport;
mod web;

use base64::Engine;
use gc_host::api::{DeviceDef, Request};
use gc_host::{Canceller, Driver, Paths, Session, Sink};
use serde::Serialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

/// Étape de la version, affichée après le numéro : à mettre à jour à chaque publication (vide pour une version finale).
const STAGE: &str = "bêta 20261228";

struct AppState {
    drivers: Vec<Driver>,
    load_errors: Vec<String>,
    paths: Paths,
    session: Mutex<Option<(String, Session)>>,
    canceller: Mutex<Option<Canceller>>,
}

#[derive(Serialize, Clone)]
struct LogLine {
    kind: &'static str,
    text: String,
}

#[derive(Serialize, Clone)]
struct DataChunk {
    offset: usize,
    bytes: Vec<u8>,
}

struct EventSink(AppHandle);
impl Sink for EventSink {
    fn log(&self, kind: &'static str, text: &str) {
        let _ = self.0.emit("gc-log", LogLine { kind, text: text.to_string() });
    }
    fn progress(&self, fraction: f32) {
        let _ = self.0.emit("gc-progress", fraction);
    }
    fn data(&self, offset: usize, bytes: &[u8]) {
        let _ = self.0.emit("gc-data", DataChunk { offset, bytes: bytes.to_vec() });
    }
}

#[derive(Serialize)]
struct DriverView {
    id: String,
    name: String,
    vendor: String,
    version: String,
    path: String,
}

#[derive(Serialize)]
struct Connected {
    driver: String,
    name: String,
    port: String,
}

fn driver<'a>(st: &'a AppState, id: &str) -> Result<&'a Driver, String> {
    st.drivers.iter().find(|d| d.info.id == id).ok_or_else(|| format!("pilote « {id} » absent"))
}

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/* ------------------------------------------------------------------ */
/* bibliothèque commune + personnelle                                  */
/* ------------------------------------------------------------------ */

/// Lit `name` (ex. pinouts.json) dans la bibliothèque personnelle puis commune et
/// concatène la liste `key` : les entrées personnelles passent en premier.
fn library_list(paths: &Paths, name: &str, key: &str) -> Vec<Value> {
    let mut out = Vec::new();
    for dir in [Some(paths.user_library.clone()), paths.library.clone()].into_iter().flatten() {
        let Ok(text) = std::fs::read_to_string(dir.join(name)) else { continue };
        match serde_json::from_str::<Value>(&text) {
            Ok(v) => {
                if let Some(a) = v.get(key).and_then(Value::as_array) {
                    out.extend(a.iter().cloned().map(|mut e| {
                        if let Some(o) = e.as_object_mut() {
                            o.insert("_dir".into(), json!(dir.display().to_string()));
                        }
                        e
                    }));
                }
            }
            Err(e) => eprintln!("{} : {e}", dir.join(name).display()),
        }
    }
    out
}

fn settings_path(p: &Paths) -> PathBuf {
    p.user.join("settings.json")
}

/* ------------------------------------------------------------------ */
/* commandes                                                           */
/* ------------------------------------------------------------------ */

/// Tout ce dont l'interface a besoin au démarrage.
#[tauri::command]
fn boot(state: State<AppState>) -> Value {
    let p = &state.paths;
    let mut settings: Value = std::fs::read_to_string(settings_path(p)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(json!({}));
    // configuration de chaque programmateur : %APPDATA%\GraveoCraft\drivers\<id>.json
    let mut drv = serde_json::Map::new();
    if let Ok(rd) = std::fs::read_dir(p.user.join("drivers")) {
        for e in rd.flatten() {
            let path = e.path();
            if path.extension().and_then(|x| x.to_str()) != Some("json") {
                continue;
            }
            if let (Some(id), Some(v)) = (path.file_stem().and_then(|x| x.to_str()), std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok())) {
                drv.insert(id.to_string(), v);
            }
        }
    }
    if let Some(o) = settings.as_object_mut() {
        o.insert("drivers".into(), Value::Object(drv));
    }
    let drivers: Vec<DriverView> = state
        .drivers
        .iter()
        .map(|d| DriverView {
            id: d.info.id.clone(),
            name: d.info.name.clone(),
            vendor: d.info.vendor.clone(),
            version: d.info.version.clone(),
            path: d.path.display().to_string(),
        })
        .collect();
    json!({
        "drivers": drivers,
        "errors": state.load_errors,
        "paths": p,
        "settings": settings,
        "library": {
            "pinouts": library_list(p, "pinouts.json", "pinouts"),
            "chips": library_list(p, "chips.json", "chips"),
            "packages": library_list(p, "packages.json", "packages"),
            "templates": library_list(p, "templates.json", "templates"),
        },
        "version": env!("CARGO_PKG_VERSION"),
        "stage": STAGE,
    })
}

/// Titre de la fenêtre : fichier, puce et version de l'appli.
#[tauri::command]
fn set_title(window: tauri::Window, title: String) -> Result<(), String> {
    window.set_title(&title).map_err(|e| e.to_string())
}

/// Base de puces d'un pilote (lue dans son CSV).
#[tauri::command]
async fn devices(state: State<'_, AppState>, driver_id: String) -> Result<Vec<DeviceDef>, String> {
    driver(&state, &driver_id)?.devices()
}

/// Fiche du programmateur, photo (data URL) et description de ses réglages.
#[tauri::command]
async fn driver_sheet(state: State<'_, AppState>, driver_id: String) -> Result<Value, String> {
    let d = driver(&state, &driver_id)?;
    let sheet = d.sheet();
    let photo = d.photo();
    let mime = if sheet.photo_mime.is_empty() { "image/png".to_string() } else { sheet.photo_mime.clone() };
    let photo = if photo.is_empty() { String::new() } else { format!("data:{mime};base64,{}", b64(&photo)) };
    let schema = d.settings();
    Ok(json!({ "sheet": sheet, "photo": photo, "settings": schema, "defaults": schema.defaults(), "path": d.path.display().to_string() }))
}

/// Ouvre un programmateur : sur le port demandé, sinon sur le premier détecté.
#[tauri::command]
async fn connect(app: AppHandle, state: State<'_, AppState>, driver_id: Option<String>, port: Option<String>, settings: Option<Value>) -> Result<Connected, String> {
    let settings = settings.unwrap_or(Value::Null);
    let wanted = port.filter(|p| !p.is_empty() && !p.eq_ignore_ascii_case("auto"));
    let (drv, port) = match (driver_id, wanted) {
        (Some(id), Some(p)) => (driver(&state, &id)?, p),
        (id, _) => {
            let mut found = None;
            for d in state.drivers.iter().filter(|d| id.as_ref().is_none_or(|i| &d.info.id == i)) {
                if let Some(c) = d.detect().into_iter().next() {
                    found = Some((d, c.port));
                    break;
                }
            }
            found.ok_or("aucun programmateur détecté : vérifie qu'il est branché")?
        }
    };
    *state.canceller.lock().unwrap() = None;
    *state.session.lock().unwrap() = None;
    let sess = drv.open(&port, &settings, Arc::new(EventSink(app)))?;
    *state.canceller.lock().unwrap() = Some(sess.canceller());
    *state.session.lock().unwrap() = Some((drv.info.id.clone(), sess));
    Ok(Connected { driver: drv.info.id.clone(), name: drv.info.name.clone(), port })
}

#[tauri::command]
async fn disconnect(state: State<'_, AppState>) -> Result<(), String> {
    *state.canceller.lock().unwrap() = None;
    *state.session.lock().unwrap() = None;
    Ok(())
}

/// Transmet une requête au pilote du programmateur ouvert, dans un fil réservé :
/// une lecture ou une écriture peut durer plusieurs minutes sans gêner l'interface.
#[tauri::command]
async fn call(app: AppHandle, req: Request, data: Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let g = state.session.lock().map_err(|_| "session verrouillée".to_string())?;
        let (_, sess) = g.as_ref().ok_or("aucun programmateur connecté")?;
        sess.call(&req, data.as_deref().unwrap_or(&[]))
    })
    .await
    .map_err(|e| format!("opération interrompue : {e}"))?
}

/// Demande l'arrêt de l'opération en cours.
#[tauri::command]
fn cancel(state: State<AppState>) {
    if let Some(c) = state.canceller.lock().unwrap().as_ref() {
        c.cancel();
    }
}

/// Enregistre les réglages de l'utilisateur (%APPDATA%\GraveoCraft\settings.json).
#[tauri::command]
fn save_settings(state: State<AppState>, settings: Value) -> Result<(), String> {
    let mut settings = settings;
    // la configuration des programmateurs va dans un fichier par programmateur
    if let Some(Value::Object(drivers)) = settings.as_object_mut().and_then(|o| o.remove("drivers")) {
        let dir = state.paths.user.join("drivers");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        for (id, v) in drivers {
            if id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
                let f = dir.join(format!("{id}.json"));
                std::fs::write(&f, serde_json::to_string_pretty(&v).unwrap_or_default()).map_err(|e| format!("{} : {e}", f.display()))?;
            }
        }
    }
    let p = settings_path(&state.paths);
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(&p, text).map_err(|e| format!("{} : {e}", p.display()))
}

/// Avancement d'un enregistrement (`gc-save`) ou d'une ouverture (`gc-open`).
#[derive(Clone, Serialize)]
struct FileStep {
    path: String,
    done: f32,
}

/// Écrit `bytes` par blocs dans un fil à part et annonce l'avancement à l'interface.
async fn write_steps(app: AppHandle, path: PathBuf, bytes: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shown = path.display().to_string();
        write_blocks(&path, &bytes, |done| {
            let _ = app.emit("gc-save", FileStep { path: shown.clone(), done });
        })
        .map_err(|e| format!("{shown} : {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Écrit `bytes` par blocs de 64 Ko ; `step` reçoit 0 au départ, puis la part écrite après chaque bloc.
fn write_blocks(path: &Path, bytes: &[u8], mut step: impl FnMut(f32)) -> std::io::Result<()> {
    use std::io::Write;
    step(0.0);
    let mut f = std::fs::File::create(path)?;
    let mut n = 0;
    for bloc in bytes.chunks(64 * 1024) {
        f.write_all(bloc)?;
        n += bloc.len();
        step(n as f32 / bytes.len() as f32);
    }
    f.sync_all()
}

/// Lit un fichier par blocs de 64 Ko ; `step` reçoit 0 au départ, puis la part lue après chaque bloc.
fn read_blocks(path: &Path, mut step: impl FnMut(f32)) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    step(0.0);
    let mut f = std::fs::File::open(path)?;
    let size = f.metadata()?.len();
    let mut out = Vec::new();
    while f.by_ref().take(64 * 1024).read_to_end(&mut out)? > 0 {
        step((out.len() as f32 / size.max(1) as f32).min(1.0));
    }
    Ok(out)
}

/// Lit un fichier dans un fil à part et annonce l'avancement à l'interface.
async fn read_steps(app: AppHandle, path: PathBuf) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shown = path.display().to_string();
        read_blocks(&path, |done| {
            let _ = app.emit("gc-open", FileStep { path: shown.clone(), done });
        })
        .map_err(|e| format!("{shown} : {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Écrit `bytes` dans `path` (enregistrement sans boîte de dialogue).
#[tauri::command]
async fn write_file(app: AppHandle, path: String, bytes: Vec<u8>) -> Result<(), String> {
    write_steps(app, path.into(), bytes).await
}

/// Lit un fichier (datasheet locale pour la visionneuse interne…).
#[tauri::command]
async fn read_file(app: AppHandle, path: String) -> Result<Vec<u8>, String> {
    read_steps(app, path.into()).await
}

/// Interroge l'adresse de mise à jour (fichier version.json sur le site ou GitHub).
#[tauri::command]
async fn check_update(url: String) -> Result<Value, String> {
    // pas de site : un version.json local (dossier partagé, clé USB…) fait l'affaire
    if !url.starts_with("http://") && !url.starts_with("https://") {
        let t = std::fs::read_to_string(&url).map_err(|e| format!("{url} : {e}"))?;
        return serde_json::from_str(&t).map_err(|e| format!("{url} illisible : {e}"));
    }
    let r = web::agent().get(&url).timeout(std::time::Duration::from_secs(8)).call().map_err(|e| e.to_string())?;
    r.into_json::<Value>().map_err(|e| format!("réponse illisible : {e}"))
}

#[derive(Serialize)]
struct OpenedFile {
    name: String,
    path: String,
    bytes: Vec<u8>,
}

/// Dossier de départ d'« Ouvrir » : le dernier utilisé s'il existe encore, sinon `documents`.
fn start_dir(last: Option<String>, documents: &Path) -> PathBuf {
    last.map(PathBuf::from).filter(|d| d.is_dir()).unwrap_or_else(|| documents.into())
}

/// Choisit et lit un fichier (.bin, .hex…). Titre et filtres viennent de l'interface, déjà traduits.
#[tauri::command]
async fn open_file(app: AppHandle, state: State<'_, AppState>, title: String, dir: Option<String>, filters: Vec<(String, Vec<String>)>) -> Result<Option<OpenedFile>, String> {
    let choice = dialogue::Choice { title: Some(title), dir: Some(start_dir(dir, &state.paths.documents)), name: None, filters };
    let Some(path) = dialogue::open(choice).await else { return Ok(None) };
    let bytes = read_steps(app, path.clone()).await?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(Some(OpenedFile { name, path: path.display().to_string(), bytes }))
}

/// Choisit l'emplacement et écrit `bytes` ; renvoie le chemin choisi. `label` : type de fichier, déjà traduit.
#[tauri::command]
async fn save_file(app: AppHandle, state: State<'_, AppState>, name: String, bytes: Vec<u8>, kind: Option<String>, label: String) -> Result<Option<String>, String> {
    let (dir, ext): (&Path, &[&str]) = match kind.as_deref() {
        Some("log") => (&state.paths.logs, &["txt", "log"]),
        Some("hex") => (&state.paths.documents, &["hex"]),
        Some("jed") => (&state.paths.documents, &["jed"]),
        Some("lgl") => (&state.paths.documents, &["lgl"]),
        Some("pdf") => (&state.paths.documents, &["pdf"]),
        Some("gci") | Some("gcimg") => (&state.paths.documents, &["gci"]),
        Some("gcp") => (&state.paths.documents, &["gcp"]),
        Some("txt") => (&state.paths.documents, &["txt", "c", "h"]),
        Some("json") => (&state.paths.user, &["json"]),
        _ => (&state.paths.documents, &["bin"]),
    };
    let _ = std::fs::create_dir_all(dir);
    let filters = vec![(label, ext.iter().map(|e| e.to_string()).collect())];
    let Some(path) = dialogue::save(dialogue::Choice { title: None, dir: Some(dir.into()), name: Some(name), filters }).await else {
        return Ok(None);
    };
    let shown = path.display().to_string();
    write_steps(app, path, bytes).await?;
    Ok(Some(shown))
}

/// Ouvre un dossier, un fichier ou une adresse web avec le programme par défaut.
#[tauri::command]
fn open_path(target: String) -> Result<(), String> {
    // l'explorateur coupe les adresses mailto: longues ou avec objet : le gestionnaire d'adresses de Windows les prend entières
    #[cfg(windows)]
    let r = if target.starts_with("mailto:") {
        std::process::Command::new("rundll32").arg("url.dll,FileProtocolHandler").arg(&target).spawn()
    } else {
        std::process::Command::new("explorer").arg(&target).spawn()
    };
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(&target).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// Datasheet locale (`library\datasheets\<titre>.pdf`, personnelle d'abord), si elle existe.
#[tauri::command]
fn find_datasheet(state: State<AppState>, names: Vec<String>) -> Option<String> {
    let p = &state.paths;
    for dir in [Some(p.user_library.clone()), p.library.clone()].into_iter().flatten() {
        for n in &names {
            let f = dir.join("datasheets").join(format!("{n}.pdf"));
            if f.is_file() {
                return Some(f.display().to_string());
            }
        }
    }
    None
}

/// Dossier des datasheets de l'utilisateur, créé s'il manque.
#[tauri::command]
fn datasheet_folder(state: State<AppState>) -> Result<String, String> {
    let d = state.paths.user_library.join("datasheets");
    std::fs::create_dir_all(&d).map_err(|e| format!("{} : {e}", d.display()))?;
    Ok(d.display().to_string())
}

/// Copie un PDF choisi par l'utilisateur dans sa bibliothèque, sous le nom de la puce. Ne remplace jamais un PDF déjà là.
#[tauri::command]
async fn add_datasheet(state: State<'_, AppState>, name: String, title: String, label: String) -> Result<Option<String>, String> {
    let choice = dialogue::Choice { title: Some(title), dir: None, name: None, filters: vec![(label, vec!["pdf".into()])] };
    let Some(pdf) = dialogue::open(choice).await else { return Ok(None) };
    copy_datasheet(&pdf, &state.paths.user_library.join("datasheets"), &name).map(|p| Some(p.display().to_string()))
}

fn copy_datasheet(pdf: &Path, dir: &Path, name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || !name.chars().all(char::is_alphanumeric) {
        return Err(format!("Nom de puce inutilisable pour un fichier : {name}"));
    }
    if !std::fs::read(pdf).map_err(|e| format!("{} : {e}", pdf.display()))?.starts_with(b"%PDF") {
        return Err(format!("Ce fichier n'est pas un PDF : {}", pdf.display()));
    }
    let but = dir.join(format!("{name}.pdf"));
    if but.exists() {
        return Err(format!("Une datasheet existe déjà : {}", but.display()));
    }
    std::fs::create_dir_all(dir).and_then(|_| std::fs::copy(pdf, &but)).map_err(|e| format!("{} : {e}", but.display()))?;
    Ok(but)
}

/// Envoie le rapport affiché, sur un clic de l'utilisateur ; rend le code de réponse du site.
#[tauri::command]
async fn send_report(report: Value) -> String {
    rapport::envoyer(&rapport::adresse(), report)
}

/// Dossiers des langues ajoutées sans recompiler : celui de l'utilisateur d'abord, puis `langues\` à côté de l'exécutable.
fn language_dirs(p: &Paths) -> [PathBuf; 2] {
    [p.user.join("langues"), p.app.join("langues")]
}

/// Fichiers `<code>.json` de `dirs` : (code, contenu). Le premier dossier gagne ; un fichier illisible est ignoré.
fn read_languages(dirs: &[PathBuf]) -> Vec<(String, Value)> {
    let mut out: Vec<(String, Value)> = Vec::new();
    for dir in dirs {
        for p in std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()) {
            let code = p.file_stem().and_then(|x| x.to_str()).unwrap_or_default().to_lowercase();
            let valid = p.extension().is_some_and(|x| x == "json") && (2..=8).contains(&code.len()) && code.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
            if !valid || code == "fr" || out.iter().any(|(c, _)| *c == code) {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(&p) else { continue };
            if let Some(v) = serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')).ok().filter(|v| v["strings"].is_object()) {
                out.push((code, v));
            }
        }
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// Langues ajoutées par l'utilisateur, lues par ui/js/i18n.js : { code: contenu du fichier }.
#[tauri::command]
fn languages(state: State<AppState>) -> Value {
    Value::Object(read_languages(&language_dirs(&state.paths)).into_iter().collect())
}

/// Image de la bibliothèque (brochage illustré…) en data URL.
#[tauri::command]
fn library_image(dir: String, file: String) -> Option<String> {
    if file.contains("..") || file.contains('/') || file.contains('\\') {
        return None;
    }
    let path = PathBuf::from(dir).join("pinouts").join(&file);
    let bytes = std::fs::read(&path).ok()?;
    let low = file.to_lowercase();
    let mime = if low.ends_with(".svg") { "image/svg+xml" } else if low.ends_with(".jpg") || low.ends_with(".jpeg") { "image/jpeg" } else { "image/png" };
    Some(format!("data:{mime};base64,{}", b64(&bytes)))
}

fn main() {
    let paths = Paths::detect();
    paths.ensure_user_dirs();
    let mut load_errors = Vec::new();
    let drivers = gc_host::load_all(&paths.drivers, &mut load_errors);
    tauri::Builder::default()
        .manage(AppState { drivers, load_errors, paths, session: Mutex::new(None), canceller: Mutex::new(None) })
        .manage(equations::Equations::default())
        .invoke_handler(tauri::generate_handler![
            boot,
            set_title,
            devices,
            driver_sheet,
            connect,
            disconnect,
            call,
            cancel,
            save_settings,
            open_file,
            save_file,
            open_path,
            find_datasheet,
            datasheet_folder,
            add_datasheet,
            send_report,
            library_image,
            languages,
            write_file,
            read_file,
            check_update,
            lectures::lectures_liste,
            lectures::lecture_lire,
            lectures::lecture_ranger,
            lectures::lecture_bin,
            lectures::lecture_modifier,
            lectures::lecture_retirer,
            lectures::lectures_dossier,
            equations::logigal_puces,
            equations::logigal_analyse,
            equations::logigal_geste,
            equations::logigal_table,
            equations::logigal_jed,
            equations::logigal_relit,
            equations::logigal_releve,
            equations::logigal_renomme,
            equations::logigal_exemples
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de GraveoCraft");
}

#[cfg(test)]
mod tests {
    use super::{copy_datasheet, read_blocks, read_languages, start_dir, write_blocks};

    #[test]
    fn ouvrir_reprend_le_dernier_dossier_s_il_existe_encore() {
        let (ici, doc) = (std::env::temp_dir(), std::path::Path::new("documents"));
        assert_eq!(start_dir(Some(ici.display().to_string()), doc), ici);
        assert_eq!(start_dir(Some("Z:\\disparu\\roms".into()), doc), doc);
        assert_eq!(start_dir(None, doc), doc);
    }

    #[test]
    fn datasheet_copiee_sous_le_nom_de_la_puce_sans_rien_remplacer() {
        let base = std::env::temp_dir().join(format!("gc-datasheet-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        let (pdf, txt, dir) = (base.join("doc.pdf"), base.join("faux.pdf"), base.join("library").join("datasheets"));
        std::fs::write(&pdf, b"%PDF-1.4 essai").unwrap();
        std::fs::write(&txt, b"bonjour").unwrap();
        assert!(copy_datasheet(&txt, &dir, "24C65").is_err());
        assert!(copy_datasheet(&pdf, &dir, "..\\x").is_err());
        let p = copy_datasheet(&pdf, &dir, "24C65").unwrap();
        assert_eq!(p, dir.join("24C65.pdf"));
        assert_eq!(std::fs::read(&p).unwrap(), b"%PDF-1.4 essai");
        assert!(copy_datasheet(&pdf, &dir, "24C65").is_err());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn langues_ajoutees_a_cote_de_l_appli() {
        let base = std::env::temp_dir().join(format!("gc-langues-{}", std::process::id()));
        let (user, app) = (base.join("user"), base.join("app"));
        for d in [&user, &app] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(user.join("de.json"), "\u{feff}{\"name\":\"Deutsch\",\"strings\":{\"Lire\":\"Lesen\"}}").unwrap();
        std::fs::write(app.join("de.json"), r#"{"name":"autre","strings":{}}"#).unwrap();
        std::fs::write(app.join("es.json"), r#"{"name":"Español","strings":{"Lire":"Leer"}}"#).unwrap();
        for (f, t) in [("it.json", "{ abîmé"), ("fr.json", r#"{"strings":{}}"#), ("notes.txt", "x"), ("pt.json", r#"{"autre":1}"#)] {
            std::fs::write(app.join(f), t).unwrap();
        }
        let l = read_languages(&[user, app, base.join("absent")]);
        assert_eq!(l.iter().map(|(c, v)| (c.as_str(), v["name"].as_str().unwrap())).collect::<Vec<_>>(), [("de", "Deutsch"), ("es", "Español")]);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn ouvre_tout_et_avance_jusqu_au_bout() {
        let p = std::env::temp_dir().join(format!("gc-ouverture-{}.bin", std::process::id()));
        let data: Vec<u8> = (0..150_000u32).map(|i| i as u8).collect();
        std::fs::write(&p, &data).unwrap();
        let mut steps = Vec::new();
        assert_eq!(read_blocks(&p, |f| steps.push(f)).unwrap(), data);
        assert_eq!((steps.len(), steps[0], steps[3]), (4, 0.0, 1.0));
        assert!(steps.windows(2).all(|w| w[0] < w[1]));
        std::fs::write(&p, []).unwrap();
        assert!(read_blocks(&p, |_| {}).unwrap().is_empty());
        std::fs::remove_file(&p).unwrap();
        assert!(read_blocks(&p, |_| {}).is_err());
    }

    #[test]
    fn enregistre_tout_et_avance_jusqu_au_bout() {
        let p = std::env::temp_dir().join(format!("gc-enregistrement-{}.bin", std::process::id()));
        let data: Vec<u8> = (0..150_000u32).map(|i| i as u8).collect();
        let mut steps = Vec::new();
        write_blocks(&p, &data, |f| steps.push(f)).unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), data);
        assert_eq!((steps.len(), steps[0], steps[3]), (4, 0.0, 1.0));
        assert!(steps.windows(2).all(|w| w[0] < w[1]));
        // un fichier plus court remplace entièrement l'ancien
        write_blocks(&p, b"court", |_| {}).unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"court");
        let _ = std::fs::remove_file(&p);
    }
}
