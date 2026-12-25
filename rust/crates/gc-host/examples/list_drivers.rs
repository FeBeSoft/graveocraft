//! cargo run -p gc-host --example list_drivers -- <dossier des pilotes>
use std::path::PathBuf;
use std::sync::Arc;

struct Print;
impl gc_host::Sink for Print {
    fn log(&self, k: &'static str, t: &str) { println!("[{k}] {t}"); }
    fn progress(&self, f: f32) { println!("progression {:.0} %", f * 100.0); }
}

fn main() {
    let dir: PathBuf = std::env::args().nth(1).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    let mut errs = Vec::new();
    let drivers = gc_host::load_all(&[dir], &mut errs);
    for e in &errs { println!("erreur : {e}"); }
    for d in &drivers {
        let devs = d.devices().unwrap();
        let ok = devs.iter().filter(|x| !x.ops.is_empty()).count();
        println!("{} {} ({}) : {} puces, {} utilisables, ports : {:?}", d.info.name, d.info.version, d.path.display(), devs.len(), ok, d.detect());
        let sh = d.sheet();
        println!("fiche : {} - {} groupes, photo {} o, réglages : {} onglets", sh.model, sh.groups.len(), d.photo().len(), d.settings().tabs.len());
        match d.open("PORT_INEXISTANT", &d.settings().defaults(), Arc::new(Print)) {
            Ok(_) => println!("ouverture inattendue"),
            Err(e) => println!("ouverture refusée comme prévu : {e}"),
        }
    }
}
