//! Deliberately invalid private-clock peer; never shipped with Studio.
use std::io::{self, BufRead, Write};
fn main() {
    let mode = std::env::var("R16_HOST_CLOCK_INVALID_PEER").unwrap();
    if mode == "no-ready" { std::thread::sleep(std::time::Duration::from_secs(5)); return; }
    println!(r#"{{"version":"native-host-clock/1","status":"ready"}}"#);
    io::stdout().flush().unwrap();
    let mut line = String::new();
    io::stdin().lock().read_line(&mut line).unwrap();
    match mode.as_str() {
        "invalid-json" => println!("{{"),
        "wrong-version" => println!(r#"{{"version":"unknown","id":1,"status":"fired"}}"#),
        "wrong-id" => println!(r#"{{"version":"native-host-clock/1","id":9000,"status":"fired"}}"#),
        "oversized" => println!("{}", " ".repeat(2048)),
        _ => panic!("unknown fixture mode"),
    }
    io::stdout().flush().unwrap();
    std::thread::sleep(std::time::Duration::from_secs(5));
}
