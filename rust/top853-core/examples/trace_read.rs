//! Lecture complète avec trace des envois : GC_TRACE=fichier cargo run --example trace_read
use top853_core::{find_ports, hex, i2c, identify, init_like_topwin, Top853, checksum};
fn main() {
    let port = std::env::args().nth(1).or_else(|| find_ports().into_iter().find(|p| p.vid == 0x2472).map(|p| p.name)).expect("TOP853 absent");
    let mut d = Top853::open(&port, Box::new(|k, t| if !matches!(k, top853_core::LogKind::Tx) { println!("{:?} {t}", k) })).unwrap();
    if let Ok(p) = std::env::var("GC_TRACE") { let _ = std::fs::write(&p, ""); }
    identify(&mut d).unwrap();
    init_like_topwin(&mut d).unwrap();
    let data = i2c::read(&mut d, i2c::Chip { size: 8192, addr_bytes: 2 }, |_| {}, |_, _| {}).unwrap();
    println!("début {}  somme {:04X}", hex(&data[..16]), checksum(&data));
}
