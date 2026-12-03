//! Offline producer cost only. No SDK, native command, host or Player installation.
mod codec;
use serde::Serialize;
use serde_json::{Value, json};
use std::{hint::black_box, time::Instant};

/// Same observation envelope and the actual engine-core actor DTO; not a new protocol.
#[derive(Serialize)]
struct AnimationPoseObservation {
    version: &'static str,
    session: String,
    revision: String,
    tick: u64,
    actors: Vec<ai_game_core::execution::AnimationPoseSnapshot>,
}
fn main() {
    match run() {
        Ok(value) => println!("{value}"),
        Err(error) => {
            println!("{}", json!({"status":"FAIL","error":error}));
            std::process::exit(1);
        }
    }
}
fn run() -> Result<Value, String> {
    let args: Vec<_> = std::env::args().collect();
    let input = args.get(1).ok_or("INPUT_REQUIRED")?;
    let output = args.get(2).ok_or("OUTPUT_REQUIRED")?;
    let frame: Value = serde_json::from_slice(&std::fs::read(input).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let raw = if frame.get("full").is_some() { &frame["full"] } else { &frame["payload"]["controller"]["observation"] };
    if raw["version"] != "native-animation-pose-observation/1" { return Err("VERSION".into()); }
    let pose = AnimationPoseObservation {
        version: "native-animation-pose-observation/1",
        session: raw["session"].as_str().ok_or("SESSION")?.into(),
        revision: raw["revision"].as_str().ok_or("REVISION")?.into(),
        tick: raw["tick"].as_u64().ok_or("TICK")?,
        actors: serde_json::from_value(raw["actors"].clone()).map_err(|e| e.to_string())?,
    };
    let original = serde_json::to_vec(&pose).map_err(|e| e.to_string())?;
    let compressed = serde_json::to_vec(&codec::encode(&pose).map_err(str::to_string)?)
        .map_err(|e| e.to_string())?;
    std::fs::create_dir_all(output).map_err(|e| e.to_string())?;
    for (name, bytes) in [("original.json", &original), ("compressed.json", &compressed)] {
        std::fs::write(std::path::Path::new(output).join(name), bytes).map_err(|e| e.to_string())?;
    }
    let mut rows = Vec::new();
    let mut buffer = Vec::new();
    for repetition in 0..3 {
        for sample in 0..720 {
            for route in if repetition % 2 == 0 { ["object", "compressed"] } else { ["compressed", "object"] } {
                buffer.clear();
                let began = Instant::now();
                if route == "object" {
                    serde_json::to_writer(&mut buffer, &pose).map_err(|e| e.to_string())?;
                } else {
                    let wire = codec::encode(&pose).map_err(str::to_string)?;
                    serde_json::to_writer(&mut buffer, &wire).map_err(|e| e.to_string())?;
                }
                black_box(&buffer);
                let elapsed_ms = began.elapsed().as_secs_f64() * 1000.;
                if buffer != *if route == "object" { &original } else { &compressed } {
                    return Err("SERIALIZATION_CHANGED".into());
                }
                rows.push(json!({"repetition":repetition,"sample":sample,"warm":sample<120,
                    "route":route,"encodeSerializeMs":elapsed_ms,"bytes":buffer.len()}));
            }
        }
    }
    Ok(json!({"status":"PASS","rows":rows,"originalBytes":original.len(),
        "compressedBytes":compressed.len(),"nativeSdkAndEndpoint":"NOT_RUN",
        "scope":"Offline typed Rust producer: complete F64 packing, level1 zlib-rs raw deflate, base64 and JSON serialization. Not pipe/queue/runtime CPU or default endpoint qualification."}))
}
