//! Fenêtre des équations GAL : passerelle entre l'interface (ui/js/logigal.js) et la bibliothèque `logigal`.
use logigal::{puces, Atelier, Geste};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

/// Le texte en cours et sa simulation.
#[derive(Default)]
pub struct Equations(Mutex<Atelier>);

#[tauri::command]
pub fn logigal_puces() -> Value {
    json!({ "familles": puces::FAMILLES, "references": puces::references() })
}

/// Hors du fil de la fenêtre : une équation très longue peut demander un moment.
#[tauri::command]
pub async fn logigal_analyse(app: AppHandle, texte: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let etat = app.state::<Equations>();
        let mut a = etat.0.lock().unwrap_or_else(|e| e.into_inner());
        serde_json::to_value(a.analyse(&texte)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn logigal_geste(etat: State<Equations>, nom: &str, signal: usize, valeur: bool) -> Result<Value, String> {
    let g = match nom {
        "niveau" => Geste::Niveau(signal, valeur),
        "horloge" => Geste::Horloge,
        _ => Geste::Repos,
    };
    serde_json::to_value(etat.0.lock().unwrap_or_else(|e| e.into_inner()).geste(g)).map_err(|e| e.to_string())
}

/// Table de vérité, hors du fil de la fenêtre : jusqu'à 16 384 combinaisons.
#[tauri::command]
pub async fn logigal_table(app: AppHandle, sortie: Option<usize>, groupee: Option<bool>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let etat = app.state::<Equations>();
        let a = etat.0.lock().unwrap_or_else(|e| e.into_inner());
        serde_json::to_value(a.table(sortie, groupee)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn logigal_jed(etat: State<Equations>) -> Result<String, String> {
    etat.0.lock().unwrap_or_else(|e| e.into_inner()).jed()
}

/// Équations retrouvées dans un .jed.
#[tauri::command]
pub fn logigal_relit(jed: &str, source: &str, langue: &str) -> Result<String, String> {
    logigal::relecture::relit(jed, source, langue == "fr")
}

/// Équations réduites d'une GAL relevée par ses broches (`texte` : une table par sortie), relues dans le .jed qui en est tiré.
#[tauri::command]
pub async fn logigal_releve(texte: String, source: String, langue: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut a = Atelier::default();
        a.analyse(&texte);
        logigal::relecture::relit(&a.jed()?, &source, langue == "fr")
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Texte où un signal, un groupe ou une variable a changé de nom.
#[tauri::command]
pub fn logigal_renomme(etat: State<Equations>, texte: &str, ancien: &str, nouveau: &str) -> Result<String, String> {
    etat.0.lock().unwrap_or_else(|e| e.into_inner()).renomme(texte, ancien, nouveau)
}

/// Montages d'exemple, en français ou en anglais : (titre, texte).
#[tauri::command]
pub fn logigal_exemples(langue: &str) -> Vec<(&'static str, &'static str)> {
    if langue == "fr" { logigal::EXEMPLES_FR.to_vec() } else { logigal::EXEMPLES_EN.to_vec() }
}
