//! Diagnostic : `cargo run -p top853-core --example probe [COMx]`
//! Variables : GC_DTR=0/1, GC_PAUSE=ms (pause entre morceaux de 4 Ko).
use top853_core::{find_ports, hex, i2c, init_like_topwin, identify, Top853};
fn main() {
    let port = std::env::args().nth(1).or_else(|| find_ports().into_iter().find(|p| p.vid == 0x2472).map(|p| p.name)).expect("TOP853 absent");
    let mut d = Top853::open(&port, Box::new(|k, t| if !matches!(k, top853_core::LogKind::Tx) { println!("{:?} {t}", k) })).unwrap();
    let i = identify(&mut d).unwrap();
    println!("version {}", i.version);
    init_like_topwin(&mut d).unwrap();
    let (s, b) = i2c::probe(&mut d, i2c::Chip { size: 8192, addr_bytes: 2 }).unwrap();
    println!("échantillons : {}", hex(&s));
    println!("octets 0-7  : {}", hex(&b));
    let acks = i2c::scan(&mut d).unwrap();
    println!("adresses qui acquittent : {}", hex(&acks));
}
