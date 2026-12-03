//! Isolated actual endpoint inspection, not ordinary Player project admission
//! or frozen combined-workload qualification. No endpoint configuration changes.
use crate::{ai_game_audio::state::State, native_audio_probe_owner::Owner};
use ai_game_platform_drivers::audio::capture::Capture;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    packet: Value,
    resources: Vec<Value>,
}
fn op(c: &mut Owner, operation: Value) -> Result<Value, String> {
    let s = c.snapshot();
    let reply=c.request(json!({"protocol":"native-audio-device/1","requestId":"device:probe","hostSession":s["hostSession"],"inventoryRevision":s["inventoryRevision"],"operation":operation}))?;
    if !reply["error"].is_null() {
        return Err(reply.to_string());
    }
    Ok(reply)
}
fn wait(c: &mut Owner, ms: u64) -> Result<(), String> {
    let until = Instant::now() + Duration::from_millis(ms);
    while Instant::now() < until {
        c.poll()?;
        std::thread::sleep(Duration::from_millis(2));
    }
    Ok(())
}
fn stage(
    c: &mut Owner,
    capture: &Arc<Mutex<Capture>>,
    name: &str,
    epoch: Instant,
) -> Result<Value, String> {
    let start = capture.lock().unwrap().samples.len();
    let before = epoch.elapsed().as_nanos() as u64;
    wait(c, 200)?;
    Ok(
        json!({"name":name,"firstSample":start,"lastSample":capture.lock().unwrap().samples.len(),"startMonotonicNs":before,"endMonotonicNs":epoch.elapsed().as_nanos() as u64,"device":c.snapshot()}),
    )
}
pub fn inspect(
    bytes: &[u8],
    root: &Path,
    output: &Path,
    use_port: bool,
    use_host: bool,
) -> Result<Value, String> {
    let request: Request =
        serde_json::from_slice(bytes).map_err(|_| "NATIVE_AUDIO_DEVICE_PROBE_REQUEST")?;
    let state = Arc::new(State::admit(
        None,
        request.packet.clone(),
        Some(request.resources.clone()),
    )?);
    if state.audio2.is_none() || state.voices.len() != 32 {
        return Err("NATIVE_AUDIO_DEVICE_PROBE_FIXTURE".into());
    }
    let mut c = Owner::new(root, request.packet, request.resources, use_port, use_host)?;
    c.startup()?;
    let inventory = op(&mut c, json!({"op":"inventory"}))?;
    let reenumerated = op(&mut c, json!({"op":"inventory"}))?;
    if reenumerated["devices"] != inventory["devices"]
        || reenumerated["inventoryRevision"] != inventory["inventoryRevision"]
    {
        return Err("NATIVE_AUDIO_DEVICE_PROBE_UNSTABLE_INVENTORY".into());
    }
    let selected = inventory["devices"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["isDefault"] == true && r["available"] == true)
        .ok_or("NATIVE_AUDIO_DEVICE_PROBE_NO_DEFAULT")?["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let activated = if use_host {
        c.snapshot()
    } else {
        op(&mut c, json!({"op":"select","device":selected}))?
    };
    if activated["selected"] != selected {
        return Err("NATIVE_AUDIO_PROBE_DEFAULT_IDENTITY".into());
    }
    let (device, format) = c.endpoint()?;
    let session = device.start()?;
    let capture = session.capture.clone();
    let epoch = session.epoch;
    let sample_rate = session.sample_rate;
    let channels = session.channels;
    let result = (|| {
        let mut stages = vec![];
        wait(&mut c, 150)?;
        stages.push(stage(&mut c, &capture, "paused-initial", epoch)?);
        c.clock(1, false)?;
        wait(&mut c, 350)?;
        if c.metrics()["voices"] != 32 {
            return Err("NATIVE_AUDIO_DEVICE_PROBE_VOICES".into());
        }
        stages.push(stage(&mut c, &capture, "playing-generation-1", epoch)?);
        c.clock(1, true)?;
        wait(&mut c, 200)?;
        stages.push(stage(&mut c, &capture, "paused", epoch)?);
        c.clock(31, true)?;
        let recovered = op(&mut c, json!({"op":"recover","device":selected}))?;
        if recovered["generation"] != 2 || c.metrics()["voices"] != 0 {
            return Err("NATIVE_AUDIO_DEVICE_PROBE_RECOVERY".into());
        }
        c.clock(31, false)?;
        wait(&mut c, 250)?;
        stages.push(stage(&mut c, &capture, "playing-generation-2", epoch)?);
        if c.metrics()["voices"] != 32 || c.metrics()["decodes"] != 4 {
            return Err("NATIVE_AUDIO_DEVICE_PROBE_REUSE".into());
        }
        let before_close = c.metrics();
        let closed = op(&mut c, json!({"op":"close"}))?;
        wait(&mut c, 150)?;
        stages.push(stage(&mut c, &capture, "closed", epoch)?);
        if c.metrics()["residentBytes"] != 0 {
            return Err("NATIVE_AUDIO_DEVICE_PROBE_RESIDENCY".into());
        }
        Ok(
            json!({"version":"r16-player-device-probe/1","scope":"INTERNAL_OWNER_ACTUAL_WASAPI_LOOPBACK_NOT_NORMAL_HOST_OR_FULL_QUALIFICATION","inventory":inventory,"activated":activated,"recovered":recovered,"closed":closed,"format":format,"stages":stages,"beforeClose":before_close,"afterCloseResidentBytes":c.metrics()["residentBytes"],"loopbackSampleRate":sample_rate,"loopbackChannels":channels,"loopbackSampleFormat":"f32le","distinctEndpointSwitch":"NOT_RUN","requestPort":use_port,"hostAdapter":use_host,"deadlineAndQueuePort":if use_port { "INTERNAL_PORT_SEPARATE_DEADLINE_TESTS" } else { "NOT_IMPLEMENTED" },"discontinuityFlags":"NOT_EXPOSED_BY_CPAL"}),
        )
    })();
    // Capture is its own owner, separately retired before writing the artifact.
    session.finish();
    c.finish()?;
    let captured = capture.lock().unwrap();
    std::fs::create_dir_all(output).map_err(|e| e.to_string())?;
    let raw: Vec<u8> = captured
        .samples
        .iter()
        .flat_map(|s| s.to_le_bytes())
        .collect();
    std::fs::write(output.join("loopback.f32le"), raw).map_err(|e| e.to_string())?;
    std::fs::write(output.join("callbacks.json"),serde_json::to_vec(&json!({"callbacks":captured.callbacks,"errors":captured.errors,"overrun":captured.overrun,"samples":captured.samples.len()})).unwrap()).map_err(|e|e.to_string())?;
    if captured.overrun || !captured.errors.is_empty() {
        return Err("NATIVE_AUDIO_LOOPBACK_CAPTURE_FAILED".into());
    }
    result.map(|mut report| {
        report["measurementClock"] = json!("SEPARATE_ZERO_SAMPLE_RENDER_STREAM_NO_GAME_PCM");
        report
    })
}
