use super::*;
use crate::native_controller_residency::{Resident, Submission};
use std::{
    sync::{Arc, mpsc},
    time::{Duration, Instant},
};

#[test]
fn controller_upload_bounds_missing_metadata_errors_and_no_private_indices() {
    let mut capture = Capture::new(None, 2, 7, None);
    for _ in 0..300 {
        capture.record(
            "controller-palette",
            "buffer-write",
            1024,
            Some("instance:one"),
            &[0],
        );
    }
    let report = capture.finish(&Err("\u{1}".repeat(200000))).unwrap();
    assert_eq!(report["events"].as_array().unwrap().len(), 256);
    assert_eq!(report["droppedEvents"], 44);
    assert_eq!(report["unattributedEvents"], 256);
    assert_eq!(report["complete"], false);
    assert_eq!(report["error"].as_str().unwrap().chars().count(), 1024);
    assert_eq!(report["errorTruncated"], true);
    assert!(serde_json::to_vec(&report).unwrap().len() <= MAX_BYTES);
    for event in report["events"].as_array().unwrap() {
        for key in [
            "actor",
            "part",
            "group",
            "row",
            "slot",
            "buffer",
            "firstCorner",
        ] {
            assert!(event.get(key).is_none());
        }
    }
    let source = json!({"payload":{"controller":{"catalog":{"oversized":"x".repeat(131073)}}}});
    let mut capture = Capture::new(Some(&source), 3, 8, None);
    for _ in 0..256 {
        capture.record(
            "controller-weights",
            "buffer-write",
            16,
            Some(&"\u{1}".repeat(4096)),
            &[],
        );
    }
    let result = capture.finish(&Ok(false)).unwrap();
    assert_eq!(result["outcome"], "DEFERRED");
    assert_eq!(result["context"]["resources"], Value::Null);
    assert!(result["droppedEvents"].as_u64().unwrap() > 0);
    assert!(serde_json::to_vec(&result).unwrap().len() <= MAX_BYTES);
}
#[test]
fn controller_upload_expired_activity_discards_calls_and_releases_slot() {
    let port = Arc::new(crate::renderer_diagnostics::Port::default());
    let owned = port.clone();
    let (tx, rx) = mpsc::channel();
    let thread =
        std::thread::spawn(move || owned.request(|request| tx.send(request).map_err(|_| ())));
    let request = rx.recv().unwrap();
    let mut capture = Capture::new(None, 1, 1, Some(request.activity()));
    capture.record("controller-weights", "buffer-write", 16, None, &[]);
    assert_eq!(
        port.request(|_| panic!("busy dispatch")),
        Err("PLAYER_CONTROL_RENDERER_BUSY".into())
    );
    assert_eq!(
        thread.join().unwrap(),
        Err("PLAYER_CONTROL_RENDERER_TIMEOUT".into())
    );
    capture.record("controller-weights", "buffer-write", 16, None, &[]);
    assert!(capture.events.is_empty());
    assert!(capture.finish(&Ok(true)).is_err());
    drop(request);
    assert_eq!(
        port.request(|r| {
            r.fulfill(|| Ok(json!({"released":true})));
            Ok(())
        })
        .unwrap()["released"],
        true
    );
}
fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    assert_ne!(adapter.get_info().device_type, wgpu::DeviceType::Cpu);
    pollster::block_on(adapter.request_device(&Default::default())).unwrap()
}
fn bytes(device: &wgpu::Device, queue: &wgpu::Queue, source: &wgpu::Buffer) -> Vec<u8> {
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: source.size(),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    encoder.copy_buffer_to_buffer(source, 0, &readback, 0, source.size());
    queue.submit(Some(encoder.finish()));
    let (tx, rx) = mpsc::sync_channel(1);
    readback.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv_timeout(Duration::from_secs(2)).unwrap().unwrap();
    let result = {
        let mapped = readback.slice(..).get_mapped_range().unwrap();
        mapped.to_vec()
    };
    readback.unmap();
    result
}
fn settled(device: &wgpu::Device, a: &mut Resident, b: &mut Resident) {
    let until = Instant::now() + Duration::from_secs(5);
    let (mut x, mut y) = (false, false);
    while !(x && y) {
        if !x {
            x = a.poll(device).unwrap();
        }
        if !y {
            y = b.poll(device).unwrap();
        }
        assert!(Instant::now() < until);
        std::thread::yield_now();
    }
}

#[cfg(feature = "inspection")]
pub fn controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity(
    verified: Arc<crate::native_controller_resources::Batch>,
    first: crate::controller_frame::ControllerFrame,
    source: Value,
    advance: impl FnOnce() -> crate::controller_frame::ControllerFrame,
) {
    let version = verified.version(&first.catalog).unwrap();
    let actors = version.palette.actor_count();
    let parts = version.palette.part_count();
    let groups = version.palette.group_count();
    assert_eq!((actors, parts), (32, 4));
    let (device, queue) = device();
    let mut off = Resident::new(&device, version, 256 * 1024 * 1024).unwrap();
    let mut capture = Capture::new(Some(&source), 1, 1, None);
    let mut on =
        Resident::new_upload_observed(&device, version, 256 * 1024 * 1024, Some(&mut capture))
            .unwrap();
    let cold = capture.finish(&Ok(false)).unwrap();
    let events = cold["events"].as_array().unwrap();
    assert_eq!(events.len(), 1 + parts * 3 + actors * parts);
    assert_eq!(
        events
            .iter()
            .map(|e| e["payloadBytes"].as_u64().unwrap())
            .sum::<u64>(),
        1536 * (128 + 96 + 60) + 144 + (actors * parts * 16) as u64
    );
    let serialized = serde_json::to_string(&cold).unwrap();
    assert!(!serialized.contains("firstCorner") && !serialized.contains("skinGroups"));
    assert_eq!(cold["unattributedEvents"], 0);
    let all = vec![true; actors];
    let mut capture = Capture::new(Some(&source), 1, 2, None);
    assert!(matches!(
        off.submit_selected(&device, &queue, first.identity.clone(), &first.frame, &all)
            .unwrap(),
        Submission::Pending
    ));
    assert!(matches!(
        on.submit_upload_observed(
            &device,
            &queue,
            first.identity.clone(),
            &first.frame,
            &all,
            None,
            Some(&mut capture)
        )
        .unwrap(),
        Submission::Pending
    ));
    let first_writes = capture.finish(&Ok(false)).unwrap();
    assert_eq!(
        first_writes["events"].as_array().unwrap().len(),
        actors * (groups + 1)
    );
    for e in first_writes["events"].as_array().unwrap() {
        assert_eq!(e["operation"], "buffer-write");
        assert_eq!(
            e["payloadBytes"],
            if e["category"] == "controller-palette" {
                1024
            } else {
                16
            }
        );
        assert!(e["instanceId"].as_str().unwrap().contains(':'));
    }
    settled(&device, &mut off, &mut on);
    assert_eq!(
        serde_json::to_value(off.work).unwrap(),
        serde_json::to_value(on.work).unwrap()
    );
    for a in 0..actors {
        for p in 0..parts {
            assert_eq!(
                bytes(
                    &device,
                    &queue,
                    off.native_buffer(&first.identity, a, p).unwrap()
                ),
                bytes(
                    &device,
                    &queue,
                    on.native_buffer(&first.identity, a, p).unwrap()
                )
            );
        }
    }
    let mut held = Capture::new(Some(&source), 1, 3, None);
    assert!(matches!(
        on.submit_upload_observed(
            &device,
            &queue,
            first.identity.clone(),
            &first.frame,
            &all,
            None,
            Some(&mut held)
        )
        .unwrap(),
        Submission::Held
    ));
    assert!(matches!(
        off.submit_selected(&device, &queue, first.identity.clone(), &first.frame, &all)
            .unwrap(),
        Submission::Held
    ));
    assert!(
        held.finish(&Ok(true)).unwrap()["events"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let next = advance();

    let selected = (0..actors).map(|i| i % 2 == 0).collect::<Vec<_>>();
    let changed = (0..actors)
        .filter(|i| selected[*i] && !next.frame.same_actor(&first.frame, *i).unwrap())
        .collect::<Vec<_>>();
    assert!(!changed.is_empty());
    let mut source = source.clone();
    source["tick"] = next.frame.tick().into();
    let mut hot = Capture::new(Some(&source), 1, 4, None);
    assert!(matches!(
        off.submit_selected(
            &device,
            &queue,
            next.identity.clone(),
            &next.frame,
            &selected
        )
        .unwrap(),
        Submission::Pending
    ));
    assert!(matches!(
        on.submit_upload_observed(
            &device,
            &queue,
            next.identity.clone(),
            &next.frame,
            &selected,
            None,
            Some(&mut hot)
        )
        .unwrap(),
        Submission::Pending
    ));
    let hot = hot.finish(&Ok(false)).unwrap();
    assert_eq!(
        hot["events"].as_array().unwrap().len(),
        changed.len() * (groups + 1)
    );
    for event in hot["events"].as_array().unwrap() {
        assert!(
            changed
                .iter()
                .any(|i| event["instanceId"] == version.palette.actor_id(*i).unwrap())
        );
        assert!(matches!(
            event["category"].as_str(),
            Some("controller-palette" | "controller-weights")
        ));
    }
    settled(&device, &mut off, &mut on);
    assert_eq!(
        serde_json::to_value(off.work).unwrap(),
        serde_json::to_value(on.work).unwrap()
    );
    for a in 0..actors {
        for p in 0..parts {
            assert_eq!(
                bytes(
                    &device,
                    &queue,
                    off.native_buffer(&next.identity, a, p).unwrap()
                ),
                bytes(
                    &device,
                    &queue,
                    on.native_buffer(&next.identity, a, p).unwrap()
                )
            );
        }
    }
    let mut failed = Capture::new(Some(&source), 1, 5, None);
    assert!(
        on.submit_upload_observed(
            &device,
            &queue,
            next.identity.clone(),
            &next.frame,
            &[],
            None,
            Some(&mut failed)
        )
        .is_err()
    );
    assert!(
        failed.finish(&Err("invalid selection".into())).unwrap()["events"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let mut budget = Capture::new(Some(&source), 1, 6, None);
    assert!(Resident::new_upload_observed(&device, version, 1, Some(&mut budget)).is_err());
    assert!(
        budget.finish(&Err("GPU budget".into())).unwrap()["events"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let (new_device, _) = self::device();
    let mut second = Capture::new(Some(&source), 2, 7, None);
    let _resident =
        Resident::new_upload_observed(&new_device, version, 256 * 1024 * 1024, Some(&mut second))
            .unwrap();
    let second = second.finish(&Ok(false)).unwrap();
    assert_eq!(second["events"], cold["events"]);
    assert_eq!(second["context"]["deviceGeneration"], 2);
    // One ordinary window attempt includes both residency construction and first submission.
    let (combined_device, combined_queue) = self::device();
    let mut combined = Capture::new(Some(&source), 3, 8, None);
    let mut resident = Resident::new_upload_observed(
        &combined_device,
        version,
        256 * 1024 * 1024,
        Some(&mut combined),
    )
    .unwrap();
    assert!(matches!(
        resident
            .submit_upload_observed(
                &combined_device,
                &combined_queue,
                next.identity.clone(),
                &next.frame,
                &all,
                None,
                Some(&mut combined)
            )
            .unwrap(),
        Submission::Pending
    ));
    let combined = combined.finish(&Ok(false)).unwrap();
    assert_eq!(combined["complete"], true);
    assert_eq!(combined["droppedEvents"], 0);
    assert_eq!(
        combined["events"].as_array().unwrap().len(),
        1 + 3 * parts + actors * parts + actors * (groups + 1)
    );
    let until = Instant::now() + Duration::from_secs(5);
    while !resident.poll(&combined_device).unwrap() {
        assert!(Instant::now() < until);
        std::thread::yield_now();
    }
    let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../artifacts/engine-functional/r17-controller-upload-events")
        .join(format!("gpu-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join("observations.json");
    std::fs::write(&path,serde_json::to_vec_pretty(&json!({"cold":cold,"first":first_writes,"hot":hot,"newDevice":second,"combinedColdAndFirst":combined,"allOutputBytesEqual":true,"actors":actors,"parts":parts,"groups":groups})).unwrap()).unwrap();
    println!("CONTROLLER_UPLOAD_ARTIFACT={}", path.display());
}
