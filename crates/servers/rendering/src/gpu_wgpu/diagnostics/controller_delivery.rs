//! Actual-device delayed-consumer diagnostic. Host supplies committed data and retirement.
use crate::native_controller_residency::{Resident, Submission};
use serde_json::{Value, json};
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
pub fn observe(
    verified: Arc<crate::native_controller_resources::Batch>,
    committed: crate::controller_frame::ControllerFrame,
    close: impl FnOnce() -> Result<(), String>,
) -> Result<Value, String> {
    let version = verified.version(&committed.catalog)?;
    let actors = committed.frame.actors(&version.palette)?;
    if actors != 32 || version.palette.part_count() != 4 {
        return Err("NATIVE_CONTROLLER_DELIVERY_FIXTURE".into());
    }
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default()))
        .map_err(|e| e.to_string())?;
    let info = adapter.get_info();
    if info.device_type == wgpu::DeviceType::Cpu {
        return Err("NATIVE_CONTROLLER_DELIVERY_HARDWARE_REQUIRED".into());
    }
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default()))
        .map_err(|e| e.to_string())?;
    let mut normal = Resident::new(&device, version, 256 * 1024 * 1024)?;
    if !matches!(
        normal.submit(
            &device,
            &queue,
            committed.identity.clone(),
            &committed.frame
        )?,
        Submission::Pending
    ) {
        return Err("NATIVE_CONTROLLER_DELIVERY_SUBMISSION".into());
    }
    let until = Instant::now() + Duration::from_secs(3);
    while !normal.poll(&device)? {
        if Instant::now() > until {
            return Err("NATIVE_CONTROLLER_DELIVERY_NORMAL_TIMEOUT".into());
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    let normal_ready =
        normal.work.publications == 1 && normal.native_buffer(&committed.identity, 0, 0).is_ok();
    drop(normal);
    let mut late = Resident::new(&device, version, 256 * 1024 * 1024)?;
    late.submit(
        &device,
        &queue,
        committed.identity.clone(),
        &committed.frame,
    )?;
    let started = Instant::now();
    std::thread::sleep(Duration::from_millis(5100));
    let completion = late.poll(&device);
    let expired = matches!(&completion,Err(e)if e=="NATIVE_CONTROLLER_PLAYER_RESIDENCY_TIMEOUT");
    let no_late_publish =
        late.work.publications == 0 && late.native_buffer(&committed.identity, 0, 0).is_err();
    let no_revival = matches!(late.poll(&device),Err(e)if e=="NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED")
        && matches!(late.submit(&device,&queue,committed.identity.clone(),&committed.frame),Err(e)if e=="NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED");
    let cases = vec![
        json!({"id":"actual-device-normal-candidate-publishes","status":if normal_ready{"PASS"}else{"FAIL"}}),
        json!({"id":"actual-device-delayed-consumer-expires-before-publication","status":if expired&&no_late_publish{"PASS"}else{"FAIL"},"result":completion,"publications":late.work.publications}),
        json!({"id":"expired-candidate-rejects-late-poll-and-resubmit","status":if no_revival{"PASS"}else{"FAIL"}}),
    ];
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.;
    drop(late);
    close()?;
    Ok(
        json!({"version":"engine-player-gpu-candidate/1","status":if cases.iter().all(|c|c["status"]=="PASS"){"PASS"}else{"FAIL"},"cases":cases,
        "actors":actors,"parts":4,"holdMs":elapsed_ms,"adapter":{"name":info.name,"backend":format!("{:?}",info.backend)},
        "scope":"Actual GPU and ordinary Resident owner, intentionally unconsumed completion; not a physical slow GPU or ordinary window qualification."}),
    )
}
