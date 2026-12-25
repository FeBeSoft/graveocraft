//! Prépare l'interface avant l'empaquetage : reprend les fichiers communs FeBe (dossier `_commun`, voisin du dépôt)
//! pour la fenêtre « À propos », puis laisse Tauri faire son travail.
//!
//! Produit `ui/js/commun.js` (bio, liens, RGPD, versions des bibliothèques) et `ui/img/auteur.jpg`.
//! Si le dossier commun est absent (dépôt cloné seul), les copies de `assets/` sont utilisées.

use std::path::{Path, PathBuf};

/// Bibliothèques affichées dans « Mises à jour » : nom et début de version (plusieurs versions
/// d'une même bibliothèque peuvent cohabiter dans Cargo.lock).
const BIBLIOS: [(&str, &str); 7] =
    [("tauri", "2."), ("serialport", "4."), ("libloading", "0.8."), ("serde", "1."), ("serde_json", "1."), ("ureq", "2."), ("rfd", "0.15.")];

fn main() {
    let ici = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    commun(&ici).expect("fichiers communs de la fenêtre À propos");
    tauri_build::build()
}

fn commun(ici: &Path) -> Result<(), String> {
    let dossier = ici.join("../../../../_commun");
    let source = |rel: &str, secours: &str| -> Result<Vec<u8>, String> {
        let (c, s) = (dossier.join(rel), ici.join("assets").join(secours));
        println!("cargo:rerun-if-changed={}", c.display());
        println!("cargo:rerun-if-changed={}", s.display());
        let f = if c.exists() { c } else { s };
        std::fs::read(&f).map_err(|e| format!("{} : {e}", f.display()))
    };
    let texte = |rel: &str, secours: &str| -> Result<String, String> {
        let t = String::from_utf8(source(rel, secours)?).map_err(|e| format!("{rel} : {e}"))?;
        Ok(t.trim_start_matches('\u{feff}').replace("\r\n", "\n").trim().to_owned())
    };

    let liens = paires(&texte("liens/liens.txt", "liens.txt")?);
    let lock = ici.join("../../Cargo.lock");
    println!("cargo:rerun-if-changed={}", lock.display());
    let versions = versions(&std::fs::read_to_string(&lock).map_err(|e| format!("{} : {e}", lock.display()))?);

    let donnees = serde_json::json!({
        "bio": texte("auteur/bio.txt", "bio.txt")?,
        "liens": liens,
        "rgpd": texte("rgpd/rgpd.txt", "rgpd.txt")?,
        "rgpdReference": texte("rgpd/reference.txt", "rgpd-reference.txt")?,
        "rgpdVersion": texte("rgpd/version.txt", "rgpd-version.txt")?,
        "versions": versions,
    });
    let js = format!(
        "/* Fabriqué par src-tauri/build.rs : ne pas modifier à la main. */\nwindow.GC_COMMUN = {};\n",
        serde_json::to_string_pretty(&donnees).map_err(|e| e.to_string())?
    );
    let ui = ici.join("../ui");
    ecrire(&ui.join("js/commun.js"), js.as_bytes())?;
    ecrire(&ui.join("img/auteur.jpg"), &source("auteur/auteur.jpg", "auteur.jpg")?)
}

/// Écrit seulement si le contenu change, pour ne pas relancer la compilation à chaque fois.
fn ecrire(f: &Path, contenu: &[u8]) -> Result<(), String> {
    if std::fs::read(f).is_ok_and(|ancien| ancien == contenu) {
        return Ok(());
    }
    std::fs::write(f, contenu).map_err(|e| format!("{} : {e}", f.display()))
}

/// Lignes « libellé|adresse », sans les commentaires.
fn paires(t: &str) -> Vec<(String, String)> {
    t.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .filter_map(|l| l.split_once('|'))
        .map(|(a, b)| (a.trim().to_owned(), b.trim().to_owned()))
        .collect()
}

/// Versions relevées dans Cargo.lock, dans l'ordre de `BIBLIOS`.
fn versions(lock: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for (nom, debut) in BIBLIOS {
        let mut courant = "";
        for l in lock.lines() {
            if let Some(n) = l.strip_prefix("name = \"") {
                courant = n.trim_end_matches('"');
            } else if let Some(v) = l.strip_prefix("version = \"") {
                let v = v.trim_end_matches('"');
                if courant == nom && v.starts_with(debut) {
                    out.push((nom.to_owned(), v.to_owned()));
                    break;
                }
            }
        }
    }
    out
}
