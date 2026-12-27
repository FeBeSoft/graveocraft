//! Atelier Mémoire : les lectures rangées sont des images .gci du dossier Documents\GraveoCraft.
//!
//! Ranger ou enregistrer ne remplace jamais un autre fichier, et retirer une lecture l'envoie à la corbeille.

use crate::AppState;
use serde::Serialize;
use serde_json::Value;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};

/// Une lecture du dossier, sans ses données (relues seulement quand on s'en sert).
#[derive(Serialize)]
pub struct Lecture {
    chemin: String,
    fichier: String,
    infos: Value,
}

#[derive(Serialize)]
pub struct Range {
    chemin: String,
    /// un fichier de même nom et de même contenu existait déjà
    deja: bool,
}

fn est_image(p: &Path) -> bool {
    p.extension().is_some_and(|x| x.eq_ignore_ascii_case("gci") || x.eq_ignore_ascii_case("gcimg"))
}

/// Images du dossier, par nom. Un fichier illisible est cité à part, sans gêner les autres.
fn liste(dir: &Path) -> (Vec<Lecture>, Vec<String>) {
    let (mut bonnes, mut illisibles) = (Vec::new(), Vec::new());
    for p in std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_file() && est_image(p)) {
        let fichier = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let lu = std::fs::read_to_string(&p).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
        match lu {
            Some(Value::Object(mut o)) if o.get("format").and_then(Value::as_str) == Some("graveocraft-image") => {
                o.remove("data");
                bonnes.push(Lecture { chemin: p.display().to_string(), fichier, infos: Value::Object(o) });
            }
            _ => illisibles.push(fichier),
        }
    }
    bonnes.sort_by_key(|l| l.fichier.to_lowercase());
    (bonnes, illisibles)
}

/// Nom de fichier accepté par Windows, tiré du nom donné à la lecture.
fn nom_sur(nom: &str) -> String {
    let n: String = nom.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).take(90).collect();
    let n = n.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let base = n.split('.').next().unwrap_or_default().trim().to_uppercase();
    let port = |p: &str| base.strip_prefix(p).is_some_and(|x| x.len() == 1 && x.chars().all(|c| c.is_ascii_digit()));
    match base.as_str() {
        "" if n.is_empty() => "lecture".into(),
        "CON" | "PRN" | "AUX" | "NUL" => format!("_{n}"),
        _ if port("COM") || port("LPT") => format!("_{n}"),
        _ => n.to_string(),
    }
}

/// Écrit `octets` sous `nom.ext`, puis `nom (2).ext` et ainsi de suite si le nom est pris par un autre contenu.
fn range(dir: &Path, nom: &str, ext: &str, octets: &[u8]) -> Result<Range, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("{} : {e}", dir.display()))?;
    let nom = nom_sur(nom);
    for k in 1..10_000 {
        let p = dir.join(if k == 1 { format!("{nom}.{ext}") } else { format!("{nom} ({k}).{ext}") });
        let chemin = p.display().to_string();
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&p) {
            Ok(mut f) => {
                if let Err(e) = f.write_all(octets).and_then(|_| f.sync_all()) {
                    drop(f);
                    let _ = std::fs::remove_file(&p); // un fichier coupé en deux ne doit pas passer pour une lecture
                    return Err(format!("{chemin} : {e}"));
                }
                return Ok(Range { chemin, deja: false });
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists || p.exists() => {
                if std::fs::read(&p).is_ok_and(|x| x == octets) {
                    return Ok(Range { chemin, deja: true });
                }
            }
            Err(e) => return Err(format!("{chemin} : {e}")),
        }
    }
    Err(format!("trop de fichiers nommés « {nom} »"))
}

/// Refuse tout ce qui n'est pas une image du dossier des lectures.
fn du_dossier(dir: &Path, chemin: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(chemin);
    if p.parent() == Some(dir) && est_image(&p) && p.is_file() {
        Ok(p)
    } else {
        Err(format!("Lecture introuvable : {chemin}"))
    }
}

/// Remplace le fichier d'un coup : une coupure laisse l'ancien entier.
fn remplace(p: &Path, texte: &str) -> Result<(), String> {
    let tmp = p.with_extension("gci.tmp");
    let r = std::fs::File::create(&tmp).and_then(|mut f| f.write_all(texte.as_bytes()).and_then(|_| f.sync_all())).and_then(|_| std::fs::rename(&tmp, p));
    r.map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("{} : {e}", p.display())
    })
}

/// Envoie un fichier à la corbeille de Windows, qui prévient si le disque n'en a pas.
fn corbeille(p: &Path) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_SILENT, FOF_WANTNUKEWARNING, FO_DELETE, SHFILEOPSTRUCTW};
    // la liste de fichiers se termine par deux zéros
    let de: Vec<u16> = p.as_os_str().to_string_lossy().encode_utf16().chain([0, 0]).collect();
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(de.as_ptr()),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_WANTNUKEWARNING).0 as u16,
        ..Default::default()
    };
    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 || p.exists() {
        return Err(format!("{} : pas mis à la corbeille (code {code})", p.display()));
    }
    Ok(())
}

async fn a_part<T: Send + 'static>(app: AppHandle, f: impl FnOnce(&Path) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || f(&app.state::<AppState>().paths.documents)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn lectures_liste(app: AppHandle) -> Result<(Vec<Lecture>, Vec<String>), String> {
    a_part(app, |d| Ok(liste(d))).await
}

/// Texte complet d'une image .gci du dossier.
#[tauri::command]
pub async fn lecture_lire(app: AppHandle, chemin: String) -> Result<String, String> {
    a_part(app, move |d| du_dossier(d, &chemin).and_then(|p| std::fs::read_to_string(&p).map_err(|e| format!("{chemin} : {e}")))).await
}

/// Range une nouvelle image .gci.
#[tauri::command]
pub async fn lecture_ranger(app: AppHandle, nom: String, texte: String) -> Result<Range, String> {
    a_part(app, move |d| range(d, &nom, "gci", texte.as_bytes())).await
}

/// Enregistre un binaire dans le dossier des lectures, sans boîte de dialogue.
#[tauri::command]
pub async fn lecture_bin(app: AppHandle, nom: String, octets: Vec<u8>) -> Result<Range, String> {
    a_part(app, move |d| range(d, &nom, "bin", &octets)).await
}

/// Réécrit une image du dossier après un changement de sa fiche.
#[tauri::command]
pub async fn lecture_modifier(app: AppHandle, chemin: String, texte: String) -> Result<(), String> {
    a_part(app, move |d| du_dossier(d, &chemin).and_then(|p| remplace(&p, &texte))).await
}

#[tauri::command]
pub async fn lecture_retirer(app: AppHandle, chemin: String) -> Result<(), String> {
    a_part(app, move |d| du_dossier(d, &chemin).and_then(|p| corbeille(&p))).await
}

/// Dossier des lectures, pour l'ouvrir dans l'explorateur.
#[tauri::command]
pub fn lectures_dossier(state: State<AppState>) -> String {
    state.paths.documents.display().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dossier(nom: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("gc-lectures-{nom}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn noms_acceptes_par_windows() {
        for (a, b) in [("Carte 68000, pair", "Carte 68000, pair"), ("a/b:c?", "a_b_c_"), (" ..x. ", "x"), ("...", "lecture"), ("", "lecture"), ("nul", "_nul"), ("COM1.bin", "_COM1.bin"), ("COMMANDE", "COMMANDE"), ("été", "été")] {
            assert_eq!(nom_sur(a), b, "{a}");
        }
        assert_eq!(nom_sur(&"x".repeat(300)).len(), 90);
    }

    #[test]
    fn ranger_ne_remplace_jamais() {
        let d = dossier("ranger");
        let a = range(&d, "rom", "bin", b"un").unwrap();
        let b = range(&d, "rom", "bin", b"deux").unwrap();
        let c = range(&d, "rom", "bin", b"deux").unwrap();
        assert!(a.chemin.ends_with("rom.bin") && b.chemin.ends_with("rom (2).bin") && !b.deja);
        assert!(c.deja && c.chemin == b.chemin);
        assert_eq!(std::fs::read(&a.chemin).unwrap(), b"un");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn liste_sans_les_donnees_et_modification() {
        let d = dossier("liste");
        assert!(liste(&d).0.is_empty());
        let r = range(&d, "b", "gci", br#"{"format":"graveocraft-image","notes":"x","data":"AAAA"}"#).unwrap();
        range(&d, "A", "gci", br#"{"format":"graveocraft-image"}"#).unwrap();
        range(&d, "casse", "gci", b"{").unwrap();
        range(&d, "autre", "bin", b"{}").unwrap();
        let (l, non) = liste(&d);
        assert_eq!(l.iter().map(|x| x.fichier.as_str()).collect::<Vec<_>>(), ["A.gci", "b.gci"]);
        assert_eq!((l[1].infos["notes"].as_str(), l[1].infos.get("data")), (Some("x"), None));
        assert_eq!(non, ["casse.gci"]);
        let p = du_dossier(&d, &r.chemin).unwrap();
        remplace(&p, "{}").unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"{}");
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 4);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn rien_en_dehors_du_dossier() {
        let d = dossier("dehors");
        let r = range(&d, "x", "bin", b"1").unwrap();
        let sous = range(&d.join("sous"), "y", "gci", b"1").unwrap();
        for c in [r.chemin.as_str(), sous.chemin.as_str(), "C:\\Windows\\win.ini", ""] {
            assert!(du_dossier(&d, c).is_err(), "{c}");
        }
        assert!(du_dossier(&d, &d.join("sous").join("..").join("x.gci").display().to_string()).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    #[ignore = "laisse un fichier dans la corbeille : cargo test -- --ignored"]
    fn retirer_passe_par_la_corbeille() {
        let d = dossier("corbeille");
        let r = range(&d, "essai GraveoCraft à jeter", "gci", b"{}").unwrap();
        corbeille(Path::new(&r.chemin)).unwrap();
        assert!(!Path::new(&r.chemin).exists());
        let _ = std::fs::remove_dir_all(&d);
    }
}
