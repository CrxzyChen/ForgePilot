//! Local actual-device diagnostic. Never used by the ordinary window/input loop.
use crate::native_controller_residency::{Identity, Resident, Submission};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    time::{Duration, Instant},
};
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_RESIDENCY_REQUEST_INVALID".into()
}
fn await_candidate(resident: &mut Resident, device: &wgpu::Device) -> Result<(), String> {
    let until = Instant::now() + Duration::from_secs(30);
    loop {
        if resident.poll(device)? {
            return Ok(());
        }
        if Instant::now() >= until {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_DIAGNOSTIC_TIMEOUT".into());
        }
        std::thread::sleep(Duration::from_millis(1));
    }
}
/// Full vertex readback belongs only to this diagnostic, never Resident::poll.
fn capture(
    resident: &Resident,
    identity: &Identity,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    actors: usize,
) -> Result<Vec<u8>, String> {
    let mut buffers = Vec::new();
    for actor in 0..actors {
        for part in 0..resident.part_count() {
            buffers.push((
                resident.deformed_buffer(identity, actor, part)?.clone(),
                resident.native_buffer(identity, actor, part)?.clone(),
            ));
        }
    }
    capture_buffers(&buffers, device, queue)
}
fn capture_buffers(
    buffers: &[(wgpu::Buffer, wgpu::Buffer)],
    device: &wgpu::Device,
    queue: &wgpu::Queue,
) -> Result<Vec<u8>, String> {
    let corners = buffers.first().ok_or_else(invalid)?.0.size() as usize / 64;
    if !matches!(corners, 384 | 1536)
        || buffers
            .iter()
            .any(|(s, n)| s.size() != corners as u64 * 64 || n.size() != corners as u64 * 60)
    {
        return Err(invalid());
    }
    let rows = buffers.len();
    let skin_bytes = rows * corners * 64;
    let native_bytes = rows * corners * 60;
    let bytes = skin_bytes + native_bytes;
    if bytes * 2 > 16 * 1024 * 1024 {
        return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_DIAGNOSTIC_STAGING_BUDGET".into());
    }
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("controller-resident-diagnostic-capture"),
        size: bytes as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    for (row, (deformed, native)) in buffers.iter().enumerate() {
        encoder.copy_buffer_to_buffer(
            deformed,
            0,
            &readback,
            (row * corners * 64) as u64,
            (corners * 64) as u64,
        );
        encoder.copy_buffer_to_buffer(
            native,
            0,
            &readback,
            (skin_bytes + row * corners * 60) as u64,
            (corners * 60) as u64,
        );
    }
    queue.submit(Some(encoder.finish()));
    let (tx, rx) = std::sync::mpsc::channel();
    readback.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|e| e.to_string())?;
    rx.recv()
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    let bytes = {
        let mapped = readback
            .slice(..)
            .get_mapped_range()
            .map_err(|e| e.to_string())?;
        mapped.to_vec()
    };
    readback.unmap();
    Ok(bytes)
}
/// Detached diagnostic sample; no Runtime or VM reference crosses this port.
pub struct Sample {
    pub tick: u64,
    pub snapshot: Option<Value>,
    pub controller: Option<crate::controller_frame::ControllerFrame>,
}
pub trait Source {
    fn advance(&mut self) -> Result<Sample, String>;
    fn active(&self) -> Result<Value, String>;
    fn close(&mut self) -> Result<(), String>;
}
pub fn observe(
    verified: std::sync::Arc<crate::native_controller_resources::Batch>,
    initial: Value,
    mut committed: crate::controller_frame::ControllerFrame,
    ticks: u64,
    output: &Path,
    source: &mut impl Source,
) -> Result<Value, String> {
    let mut latest = initial.clone();
    let version = verified.version(&committed.catalog)?;
    let first = committed.frame.clone();
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default()))
        .map_err(|e| e.to_string())?;
    let info = adapter.get_info();
    if info.device_type == wgpu::DeviceType::Cpu {
        return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_HARDWARE_REQUIRED".into());
    }
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default()))
        .map_err(|e| e.to_string())?;
    let budget_error = match Resident::new(&device, version, 1) {
        Err(e) => e,
        Ok(_) => return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_BUDGET_NOT_ENFORCED".into()),
    };
    if budget_error != "NATIVE_CONTROLLER_PLAYER_RESIDENCY_GPU_BUDGET" {
        return Err(budget_error);
    }
    let mut resident = Resident::new(&device, version, 256 * 1024 * 1024)?;
    let actors = first.actors(&version.palette)?;
    let conservative =
        crate::native_controller_bounds::Cold::new(&version.skinned_inputs, &version.gpu_morph)?;
    let mut conservative_position_fields = 0u64;
    let first_identity = committed.identity.clone();
    let mut checks = vec![json!({"id":"cold-budget-before-allocation","code":budget_error})];
    let mut rows = Vec::new();
    let chosen = [0, 121, 135, 241, 300, 301, 331, 421, 480, 600];
    let mut cadence = crate::animation_selected_cadence::Cadence::default();
    let mut cadence_rows = Vec::new();
    let mut presented_actors = initial["payload"]["controller"]["observation"]["actors"]
        .as_array()
        .ok_or_else(invalid)?
        .clone();
    let parent = output.parent().ok_or_else(invalid)?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let stem = output
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(invalid)?;
    for tick in 0..=ticks {
        if (150..=176).contains(&tick) {
            let snapshot = latest.clone();
            let frame = committed.frame.clone();
            let identity = committed.identity.clone();
            let poses = snapshot["payload"]["controller"]["observation"]["actors"]
                .as_array()
                .ok_or_else(invalid)?;
            let mut inputs = Vec::new();
            for (actor, pose) in poses.iter().enumerate() {
                // Private fixed presentation fixture: last actor is culled for seven frames.
                if actor == actors - 1 && (155..=161).contains(&tick) {
                    continue;
                }
                inputs.push(crate::animation_selected_cadence::Input {
                    actor: pose["instance"].as_str().ok_or_else(invalid)?.into(),
                    revision: identity.revision().into(),
                    distance: [10., 20., 40.][actor % 3],
                    playback_rate: 1.,
                    playing: true,
                    tick,
                });
            }
            cadence.begin(tick - 150, &inputs)?;
            let mut selected = vec![false; actors];
            let mut decisions = Vec::new();
            for (actor, pose) in poses.iter().enumerate() {
                if actor == actors - 1 && (155..=161).contains(&tick) {
                    decisions.push(Value::Null);
                    continue;
                }
                let decision = cadence.decision(pose["instance"].as_str().ok_or_else(invalid)?)?;
                selected[actor] = decision.refresh;
                decisions.push(serde_json::to_value(decision).map_err(|e| e.to_string())?);
                if selected[actor] {
                    presented_actors[actor] = pose.clone();
                }
            }
            let before = resident.work;
            if matches!(
                resident.submit_selected(&device, &queue, identity.clone(), &frame, &selected)?,
                Submission::Pending
            ) {
                await_candidate(&mut resident, &device)?;
            }
            cadence.commit()?;
            let bytes = capture(&resident, &identity, &device, &queue, actors)?;
            let file_name = format!("{stem}-cadence-tick{tick}.gpu.bin");
            std::fs::write(parent.join(&file_name), &bytes).map_err(|e| e.to_string())?;
            let mut bounds = Vec::new();
            for actor in 0..actors {
                for part in 0..resident.part_count() {
                    bounds.push(resident.bounds(&identity, actor, part)?);
                }
            }
            cadence_rows.push(json!({"tick":tick,"snapshot":snapshot,"presentedActors":presented_actors,"selected":selected,"decisions":decisions,
                "binary":file_name,"binaryHash":format!("{:x}",Sha256::digest(&bytes)),"binaryBytes":bytes.len(),"deformedBytes":actors*1536*64,"nativeBytes":actors*1536*60,"bounds":bounds,"beforeWork":before,"work":resident.work}));
        }
        if chosen.contains(&tick) || tick == ticks {
            let snapshot = latest.clone();
            let version = verified.version(&committed.catalog)?;
            let frame = committed.frame.clone();
            let identity = committed.identity.clone();
            if matches!(
                resident.submit(&device, &queue, identity.clone(), &frame)?,
                Submission::Pending
            ) {
                if tick == 0 {
                    let before = serde_json::to_value(resident.work).map_err(|e| e.to_string())?;
                    let error = match resident.submit(&device, &queue, identity.clone(), &frame) {
                        Err(e) => e,
                        Ok(_) => {
                            return Err(
                                "NATIVE_CONTROLLER_PLAYER_RESIDENCY_PENDING_NOT_BOUNDED".into()
                            );
                        }
                    };
                    if error != "NATIVE_CONTROLLER_PLAYER_RESIDENCY_BUSY"
                        || before
                            != serde_json::to_value(resident.work).map_err(|e| e.to_string())?
                    {
                        return Err(invalid());
                    }
                    checks.push(json!({"id":"one-pending-candidate-no-extra-writes","code":error}));
                }
                await_candidate(&mut resident, &device)?;
            }
            let bytes = capture(&resident, &identity, &device, &queue, actors)?;
            let file_name = format!("{stem}-tick{tick}.gpu.bin");
            let path = parent.join(&file_name);
            std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
            let before = serde_json::to_value(resident.work).map_err(|e| e.to_string())?;
            if !matches!(
                resident.submit(&device, &queue, identity.clone(), &frame)?,
                Submission::Held
            ) {
                return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_HOLD_REPEATED_GPU_WORK".into());
            }
            let after = serde_json::to_value(resident.work).map_err(|e| e.to_string())?;
            if before["partDeformations"] != after["partDeformations"]
                || before["paletteUpdates"] != after["paletteUpdates"]
                || before["weightUpdates"] != after["weightUpdates"]
            {
                return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_HOLD_REPEATED_GPU_WORK".into());
            }
            let mut bounds = Vec::new();
            for actor in 0..actors {
                for part in 0..resident.part_count() {
                    bounds.push(resident.bounds(&identity, actor, part)?);
                }
            }
            let mut conservative_bounds = Vec::new();
            for actor in 0..actors {
                for part in 0..resident.part_count() {
                    conservative_bounds.push(
                        conservative
                            .bounds(&version.palette, &frame, actor, part)?
                            .0,
                    );
                }
            }
            for (index, bytes) in bytes[..actors * 1536 * 64].chunks_exact(64).enumerate() {
                let fields: [f32; 16] = bytemuck::pod_read_unaligned(bytes);
                let b = &conservative_bounds[index / (1536 / resident.part_count())];
                for axis in 0..3 {
                    if fields[axis] < b[0][axis] || fields[axis] > b[1][axis] {
                        return Err("NATIVE_CONTROLLER_PLAYER_CONSERVATIVE_BOUNDS_EXCLUDED_ACTUAL_GPU_POSITION".into());
                    }
                    conservative_position_fields += 1;
                }
            }
            rows.push(json!({"tick":tick,"binary":file_name,"binaryHash":format!("{:x}",Sha256::digest(&bytes)),"binaryBytes":bytes.len(),"deformedBytes":actors*1536*64,"nativeBytes":actors*1536*60,
                "snapshot":snapshot,"palette":version.palette.observation(&frame),"bounds":bounds,"conservativeBounds":conservative_bounds,"work":resident.work}));
            drop(bytes);
            if tick == 0 {
                let active = source.active()?;
                let foreign_plan = crate::native_controller_palette::Plan::new(
                    &active["controller"]["catalog"],
                    &active["program"]["animation"],
                    &version.skin_bindings,
                )?;
                let poses=serde_json::from_value::<Vec<ai_game_core::execution::AnimationPoseSnapshot>>(rows.last().unwrap()["snapshot"]["payload"]["controller"]["observation"]["actors"].clone()).map_err(|e|e.to_string())?;
                let foreign = foreign_plan.prepare(&poses, tick)?;
                let before = serde_json::to_value(resident.work).map_err(|e| e.to_string())?;
                let error = match resident.submit(&device, &queue, identity.clone(), &foreign) {
                    Err(e) => e,
                    Ok(_) => {
                        return Err(
                            "NATIVE_CONTROLLER_PLAYER_RESIDENCY_FOREIGN_OWNER_ACCEPTED".into()
                        );
                    }
                };
                if error != "NATIVE_CONTROLLER_PLAYER_PALETTE_INVALID"
                    || before != serde_json::to_value(resident.work).map_err(|e| e.to_string())?
                {
                    return Err(invalid());
                }
                let after = capture(&resident, &identity, &device, &queue, actors)?;
                let same =
                    rows.last().unwrap()["binaryHash"] == format!("{:x}", Sha256::digest(&after));
                if !same {
                    return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_PRIOR_OUTPUT_MODIFIED".into());
                }
                checks.push(json!({"id":"same-metadata-foreign-owner-rejects-before-writes","code":error,"actualPriorGpuBytesUnchanged":same}));
            }
        }
        if tick < ticks {
            let receipt = source.advance()?;
            if receipt.tick != tick + 1 {
                return Err(invalid());
            }
            latest = receipt.snapshot.ok_or_else(invalid)?;
            committed = receipt.controller.ok_or_else(invalid)?;
        }
    }
    if ticks > 0 {
        let before = serde_json::to_value(resident.work).map_err(|e| e.to_string())?;
        let error = match resident.submit(&device, &queue, first_identity, &first) {
            Err(e) => e,
            Ok(_) => return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_STALE_TICK_ACCEPTED".into()),
        };
        if error != "NATIVE_CONTROLLER_PLAYER_RESIDENCY_ORDER"
            || before != serde_json::to_value(resident.work).map_err(|e| e.to_string())?
        {
            return Err(invalid());
        }
        checks.push(json!({"id":"older-owned-tick-rejects-before-writes","code":error}));
    }
    let work = resident.work;
    // Deliberate private DTO injection, never an authoritative Runtime mutation:
    // valid f64 affine bones become a genuinely degenerate f32 GPU frame.
    let last = rows.last().ok_or_else(invalid)?;
    let snapshot = &last["snapshot"];
    let version = verified.version(&committed.catalog)?;
    let valid = committed.frame.clone();
    let identity = committed.identity.clone();
    let mut retained = Vec::new();
    for actor in 0..actors {
        for part in 0..resident.part_count() {
            retained.push((
                resident.deformed_buffer(&identity, actor, part)?.clone(),
                resident.native_buffer(&identity, actor, part)?.clone(),
            ));
        }
    }
    let mut poses: Vec<ai_game_core::execution::AnimationPoseSnapshot> =
        serde_json::from_value(snapshot["payload"]["controller"]["observation"]["actors"].clone())
            .map_err(|e| e.to_string())?;
    for m in poses
        .last_mut()
        .ok_or_else(invalid)?
        .bone_worlds
        .values_mut()
    {
        *m = [
            1e-30, 0., 0., 0., 0., 1e-30, 0., 0., 0., 0., 1e-30, 0., m[12], m[13], m[14], 1.,
        ];
    }
    let fault = version.palette.prepare(&poses, valid.tick())?;
    if !matches!(
        resident.submit(&device, &queue, identity.clone(), &fault)?,
        Submission::Pending
    ) {
        return Err(invalid());
    }
    let error = match await_candidate(&mut resident, &device) {
        Err(e) => e,
        Ok(()) => return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_BAD_GPU_PUBLISHED".into()),
    };
    if error != "NATIVE_CONTROLLER_PLAYER_RESIDENCY_INVALID_OUTPUT" {
        return Err(error);
    }
    let previous = capture_buffers(&retained, &device, &queue)?;
    let unchanged = last["binaryHash"] == format!("{:x}", Sha256::digest(&previous));
    if !unchanged {
        return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_PRIOR_OUTPUT_MODIFIED".into());
    }
    drop(previous);
    drop(retained);
    if !matches!(resident.submit(&device,&queue,identity.clone(),&valid),Err(e)if e=="NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED")
        || resident.native_buffer(&identity, 0, 0).is_ok()
    {
        return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED_SESSION_CONTINUED".into());
    }
    checks.push(json!({"id":"actual-degenerate-late-gpu-candidate-keeps-prior-bytes-and-fails-continuation","code":error,"actualPriorGpuBytesUnchanged":unchanged,
        "injection":"Private diagnostic f64 affine-to-f32 collapse only; authoritative World was never mutated"}));
    let diagnostic_work = resident.work;
    drop(resident);
    let runtime_work = committed.runtime_work.clone();
    source.close()?;
    Ok(
        json!({"version":"native-controller-player-residency/1","ticks":ticks,"actors":actors,"parts":version.palette.part_count(),"rows":rows,"cadenceRows":cadence_rows,"cadenceWork":cadence.work,"work":work,"workScope":"Successful worker600Tick journey and private27frame1/2/4+cull subset fixture before one intentional GPU fault candidate","diagnosticFinalWork":diagnostic_work,"runtimeWork":runtime_work,"controllerResources":verified.report,
        "conservativePositionFields":conservative_position_fields,
        "adapter":{"name":info.name,"backend":format!("{:?}",info.backend),"deviceType":format!("{:?}",info.device_type)},
        "ownerReleased":true,"negativeCases":checks,"scope":"Actual single Runtime/device/cold resource journey and resident numeric/native packing only; full readback/wait is diagnostic, not normal input/window/performance qualification"}),
    )
}
