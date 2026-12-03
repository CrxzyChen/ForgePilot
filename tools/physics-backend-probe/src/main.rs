use serde_json::{Value, json};
use sha2::{Digest, Sha256};
mod three;
mod two;

fn main() {
    let requirements: Value = serde_json::from_str(include_str!(
        "../../../docs/testing/R10-PHYSICS-BACKEND-PROBE-v1.json"
    ))
    .unwrap();
    println!(
        "{}",
        json!({"backend":"rapier/0.36.0","two":two::run(&requirements),"three":three::run(&requirements)})
    );
}
fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
