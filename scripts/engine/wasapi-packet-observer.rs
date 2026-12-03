//! Separate measurement process using the explicitly instrumented CPAL copy.
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, Write},
    sync::{Arc, Mutex},
};

#[link(name = "kernel32")]
unsafe extern "system" {
    fn QueryPerformanceCounter(value: *mut i64) -> i32;
    fn QueryPerformanceFrequency(value: *mut i64) -> i32;
}
fn qpc() -> u64 {
    let (mut value, mut frequency) = (0i64, 0i64);
    assert_ne!(unsafe { QueryPerformanceCounter(&mut value) }, 0);
    assert_ne!(unsafe { QueryPerformanceFrequency(&mut frequency) }, 0);
    ((value as u128 * 10_000_000) / frequency as u128) as u64
}
#[derive(Default)]
struct Capture {
    active: bool,
    started: bool,
    overrun: bool,
    samples: Vec<f32>,
    packets: Vec<Value>,
    prelude: Vec<Value>,
    errors: Vec<String>,
    marks: Vec<Value>,
}
fn reply(value: Value) {
    println!("{value}");
    io::stdout().flush().unwrap();
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let out = std::path::PathBuf::from(std::env::args().nth(1).ok_or("OUTPUT_REQUIRED")?);
    std::fs::create_dir_all(&out)?;
    let host = cpal::default_host();
    if host.output_devices()?.count() != 1 {
        return Err("SINGLE_ENDPOINT_REQUIRED".into());
    }
    let device = host
        .default_output_device()
        .ok_or("DEFAULT_ENDPOINT_REQUIRED")?;
    let config = device.default_output_config()?;
    if config.channels() != 2 || config.sample_format() != cpal::SampleFormat::F32 {
        return Err("STEREO_F32_REQUIRED".into());
    }
    let rate = config.sample_rate().0;
    let cap = Arc::new(Mutex::new(Capture::default()));
    let error_cap = cap.clone();
    let clock = device.build_output_stream(
        &config.config(),
        |data: &mut [f32], _| data.fill(0.0),
        move |e| error_cap.lock().unwrap().errors.push(e.to_string()),
        None,
    )?;
    clock.play()?;
    let callback_cap = cap.clone();
    let error_cap = cap.clone();
    let stream = device.build_input_stream(&config.config(), move |data: &[f32], info: &cpal::InputCallbackInfo| {
        let mut c = callback_cap.lock().unwrap();
        let Some([frames, flags, device_frame, packet_qpc]) = info.r16_wasapi_packet() else { c.errors.push("PACKET_METADATA_UNAVAILABLE".into()); return; };
        if frames * 2 != data.len() as u64 { c.errors.push("PACKET_FRAME_COUNT".into()); return; }
        let packet = json!({"firstSample":c.samples.len(),"frames":frames,"samples":data.len(),"flags":flags,"deviceFrame":device_frame,"qpc100ns":packet_qpc,"callbackQpc100ns":qpc()});
        if !c.active {
            if !c.started && c.prelude.len() < 1024 { c.prelude.push(packet); }
            return;
        }
        if c.samples.len() + data.len() > rate as usize * 2 * 30 || c.packets.len() >= 8192 { c.overrun = true; c.active = false; return; }
        if data.iter().any(|v| !v.is_finite()) { c.errors.push("NONFINITE_SAMPLE".into()); }
        c.samples.extend_from_slice(data); c.packets.push(packet);
    }, move |e| error_cap.lock().unwrap().errors.push(e.to_string()), None)?;
    stream.play()?;
    reply(
        json!({"status":"ready","endpoint":device.name()?,"endpointCount":1,"sampleRate":rate,"channels":2,"format":"f32le","discontinuityFlags":"RAW_WASAPI_GETBUFFER","observer":"measurement-only-instrumented-CPAL0.16","qpc100ns":qpc()}),
    );
    for line in io::stdin().lock().lines() {
        let line = line?;
        if line.len() > 4096 {
            return Err("COMMAND_LIMIT".into());
        }
        let command: Value = serde_json::from_str(&line)?;
        let op = command
            .get("op")
            .and_then(Value::as_str)
            .ok_or("COMMAND_OP")?;
        match op {
            "start" => {
                let mut c = cap.lock().unwrap();
                if c.started {
                    return Err("ALREADY_STARTED".into());
                }
                c.started = true;
                c.active = true;
                let mark = json!({"op":"start","qpc100ns":qpc(),"sampleIndex":0});
                c.marks.push(mark.clone());
                reply(mark);
            }
            "mark" => {
                let name = command
                    .get("name")
                    .and_then(Value::as_str)
                    .ok_or("MARK_NAME")?;
                if name.len() > 64 || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                {
                    return Err("MARK_NAME".into());
                }
                let mut c = cap.lock().unwrap();
                if !c.active || c.marks.len() >= 128 {
                    return Err("MARK_STATE".into());
                }
                let mark =
                    json!({"op":"mark","name":name,"qpc100ns":qpc(),"sampleIndex":c.samples.len()});
                c.marks.push(mark.clone());
                reply(mark);
            }
            "stop" => {
                let mut c = cap.lock().unwrap();
                if !c.started || (!c.active && !c.overrun) {
                    return Err("STOP_STATE".into());
                }
                c.active = false;
                let mark = json!({"op":"stop","qpc100ns":qpc(),"sampleIndex":c.samples.len()});
                c.marks.push(mark);
                let pcm: Vec<u8> = c.samples.iter().flat_map(|s| s.to_le_bytes()).collect();
                std::fs::write(out.join("capture.f32le"), pcm)?;
                let result = json!({"status":"CAPTURED_NOT_QUALIFIED","sampleRate":rate,"channels":2,"samples":c.samples.len(),"packets":c.packets,"prelude":c.prelude,"marks":c.marks,"errors":c.errors,"overrun":c.overrun});
                std::fs::write(
                    out.join("capture.json"),
                    serde_json::to_vec_pretty(&result)?,
                )?;
                reply(
                    json!({"op":"stop","status":"captured","samples":c.samples.len(),"packets":c.packets.len(),"overrun":c.overrun}),
                );
                break;
            }
            _ => return Err("COMMAND_OP".into()),
        }
    }
    drop(stream);
    drop(clock);
    let c = cap.lock().unwrap();
    if !c.started || c.active || c.overrun || !c.errors.is_empty() {
        return Err("CAPTURE_INCOMPLETE_OR_FAILED".into());
    }
    Ok(())
}
