//! Offline paired serialization experiment; never a native/SDK delivery port.
#[cfg(not(test))]
#[path = "native-runtime/pose_f64_prototype.rs"]
mod pose_f64_prototype;
#[cfg(not(test))]
fn main() {
    match run() {
        Ok(value) => println!("{value}"),
        Err(error) => {
            println!("{}", serde_json::json!({"status":"FAIL","error":error}));
            std::process::exit(1);
        }
    }
}
#[cfg(test)]
fn main() {}

#[cfg(not(test))]
fn run() -> Result<serde_json::Value, String> {
    use ai_game_runtime::native_session::AnimationPoseObservation;
    use serde_json::{Value, json};
    use std::{hint::black_box, time::Instant};
    let input = std::env::args()
        .nth(1)
        .ok_or("POSE_PROTOTYPE_INPUT_REQUIRED")?;
    let output = std::env::args()
        .nth(2)
        .ok_or("POSE_PROTOTYPE_OUTPUT_REQUIRED")?;
    let frame: Value = serde_json::from_slice(&std::fs::read(input).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let raw = &frame["payload"]["controller"]["observation"];
    if raw["version"] != "native-animation-pose-observation/1" {
        return Err("POSE_PROTOTYPE_VERSION".into());
    }
    let pose = AnimationPoseObservation {
        version: "native-animation-pose-observation/1",
        session: raw["session"]
            .as_str()
            .ok_or("POSE_PROTOTYPE_SESSION")?
            .into(),
        revision: raw["revision"]
            .as_str()
            .ok_or("POSE_PROTOTYPE_REVISION")?
            .into(),
        tick: raw["tick"].as_u64().ok_or("POSE_PROTOTYPE_TICK")?,
        actors: serde_json::from_value(raw["actors"].clone()).map_err(|e| e.to_string())?,
    };
    let original = serde_json::to_vec(&pose).map_err(|e| e.to_string())?;
    let encoded = pose_f64_prototype::encode(&pose).map_err(str::to_string)?;
    let packed = serde_json::to_vec(&encoded).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&output).map_err(|e| e.to_string())?;
    std::fs::write(
        std::path::Path::new(&output).join("original.json"),
        &original,
    )
    .map_err(|e| e.to_string())?;
    std::fs::write(std::path::Path::new(&output).join("packed.json"), &packed)
        .map_err(|e| e.to_string())?;
    let mut rows = Vec::new();
    let mut buffer = Vec::new();
    // Both routes serialize into the same bounded reused Vec. Pack/base64 cost
    // is inside each packed interval; source parse is setup, not hidden work.
    for run in 0..3 {
        for sample in 0..720 {
            for route in if run % 2 == 0 {
                ["object", "packed"]
            } else {
                ["packed", "object"]
            } {
                buffer.clear();
                let began = Instant::now();
                if route == "object" {
                    serde_json::to_writer(&mut buffer, &pose).map_err(|e| e.to_string())?;
                } else {
                    let wire = pose_f64_prototype::encode(&pose).map_err(str::to_string)?;
                    serde_json::to_writer(&mut buffer, &wire).map_err(|e| e.to_string())?;
                }
                black_box(&buffer);
                let elapsed_ms = began.elapsed().as_secs_f64() * 1000.;
                let reference = if route == "object" {
                    &original
                } else {
                    &packed
                };
                if &buffer != reference {
                    return Err("POSE_PROTOTYPE_SERIALIZED_VALUES_CHANGED".into());
                }
                rows.push(json!({"run":run,"sample":sample,"warm":sample<120,"route":route,"encodeSerializeMs":elapsed_ms,"bytes":buffer.len()}));
            }
        }
    }
    Ok(
        json!({"status":"PASS","rows":rows,"originalBytes":original.len(),"packedBytes":packed.len(),
        "scope":"Offline complete packing/base64/serialization into reused Vec, paired Rust routes; original adapter frame-bound checks and process queue not measured. Not default/native SDK or endpoint qualification.","defaultNativeOperation":false}),
    )
}
