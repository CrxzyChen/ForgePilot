//! Measurement-only separate process. Never opens an engine world or game Host.
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde_json::json;
use std::{
    io::{self, BufRead, Write},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

#[derive(Default)]
struct Capture {
    active: bool,
    samples: Vec<f32>,
    callbacks: Vec<serde_json::Value>,
    errors: Vec<String>,
    overrun: bool,
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let out = std::path::PathBuf::from(std::env::args().nth(1).ok_or("output directory required")?);
    std::fs::create_dir_all(&out)?;
    let host = cpal::default_host();
    let devices: Vec<_> = host.output_devices()?.collect();
    // This measurement cannot establish cross-endpoint identity from public labels.
    // Require the observed single-output inventory; multi-endpoint work is separate.
    if devices.len() != 1 {
        return Err("MEASUREMENT_SINGLE_ENDPOINT_REQUIRED".into());
    }
    let device = host
        .default_output_device()
        .ok_or("MEASUREMENT_DEFAULT_UNAVAILABLE")?;
    let config = device.default_output_config()?;
    if config.sample_format() != cpal::SampleFormat::F32 {
        return Err("MEASUREMENT_F32_REQUIRED".into());
    }
    let captured = Arc::new(Mutex::new(Capture::default()));
    let errors = captured.clone();
    // Literal zero output keeps the endpoint clock alive after the game retires.
    let clock = device.build_output_stream(
        &config.config(),
        |data: &mut [f32], _| data.fill(0.0),
        move |e| errors.lock().unwrap().errors.push(e.to_string()),
        None,
    )?;
    clock.play()?;
    let callback = captured.clone();
    let errors = captured.clone();
    let epoch = Instant::now();
    let stream = device.build_input_stream(&config.config(), move |data: &[f32], info: &cpal::InputCallbackInfo| {
        let mut c = callback.lock().unwrap();
        if !c.active { return; }
        if c.samples.len() + data.len() > 1_200_000 || c.callbacks.len() >= 4096 { c.overrun = true; return; }
        let first = c.samples.len();
        c.samples.extend_from_slice(data);
        c.callbacks.push(json!({"firstSample":first,"samples":data.len(),"monotonicNs":epoch.elapsed().as_nanos() as u64,"captureTimestamp":format!("{:?}",info.timestamp().capture)}));
    }, move |e| errors.lock().unwrap().errors.push(e.to_string()), None)?;
    stream.play()?;
    println!(
        "{}",
        json!({"status":"ready","endpoint":device.name()?,"endpointCount":devices.len(),"sampleRate":config.sample_rate().0,"channels":config.channels(),"format":"f32le","clock":"independent-literal-zero-output","discontinuityFlags":"NOT_EXPOSED_BY_CPAL"})
    );
    io::stdout().flush()?;
    for line in io::stdin().lock().lines() {
        let name = line?;
        if name == "close" {
            break;
        }
        if name.is_empty()
            || name.len() > 64
            || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return Err("MEASUREMENT_STAGE_NAME".into());
        }
        std::thread::sleep(Duration::from_millis(250));
        {
            let mut c = captured.lock().unwrap();
            c.samples.clear();
            c.callbacks.clear();
            c.active = true;
        }
        std::thread::sleep(Duration::from_millis(500));
        let mut c = captured.lock().unwrap();
        c.active = false;
        let bytes: Vec<u8> = c.samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        std::fs::write(out.join(format!("{name}.f32le")), bytes)?;
        let report = json!({"stage":name,"samples":c.samples.len(),"callbacks":c.callbacks,"errors":c.errors,"overrun":c.overrun});
        std::fs::write(
            out.join(format!("{name}.json")),
            serde_json::to_vec_pretty(&report)?,
        )?;
        println!("{report}");
        io::stdout().flush()?;
    }
    drop(stream);
    drop(clock);
    if !captured.lock().unwrap().errors.is_empty() {
        return Err("MEASUREMENT_STREAM_ERROR".into());
    }
    Ok(())
}
