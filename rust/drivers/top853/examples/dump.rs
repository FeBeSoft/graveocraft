//! Affiche ce que la DLL fournit à GraveoCraft (fiche, réglages, puces) en JSON :
//! `cargo run -p gc_driver_top853 --example dump > top853.json`
use gc_driver_top853::Top853Driver;
use gc_plugin_api::{parse_devices_csv, serde_json, Driver};

fn main() {
    let devices = parse_devices_csv(Top853Driver::devices_csv()).expect("CSV");
    let out = serde_json::json!({
        "info": Top853Driver::info(),
        "sheet": Top853Driver::sheet(),
        "settings": Top853Driver::settings(),
        "defaults": Top853Driver::settings().defaults(),
        "devices": devices,
    });
    println!("{}", serde_json::to_string(&out).unwrap());
}
