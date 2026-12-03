use super::*;
use serde_json::json;

fn pending() -> Value {
    json!({"exposure":{"status":"PENDING_READBACK","sourceIdentity":"session:1:camera:test",
        "eye":[0,0,0],"parameters":[-8,8,0,0.18,0.25,0.25,0.25,0,0,1,0,0],
        "clock":{"sampleMicros":250001,"paused":false,"epoch":0,
            "anchorMicros":1,"anchorEpoch":0,"anchorGeneration":0,"reanchorReason":"INITIAL"}}})
}
fn bytes(state: [f32; 4]) -> Vec<u8> {
    state.into_iter().flat_map(f32::to_le_bytes).collect()
}
fn ledger(limit: u32) -> WindowGpuProfile {
    WindowGpuProfile {
        queries: vec![],
        limit,
        frames: 0,
        observation: None,
        submissions: vec![],
        omitted: 0,
        last_submission: None,
        started: Instant::now(),
        exposure: Default::default(),
        compute: Default::default(),
        nodes: None,
    }
}
fn identity(id: &str) -> Value {
    json!({"id":id,"deviceGeneration":1,"scopeEpoch":2,"tick":9})
}

#[test]
fn exact_exposure_payload_rejects_missing_invalid_and_keeps_zero_sample_history() {
    let mut rows = vec![pending(), json!({"exposure":{"status":"NOT_ACTIVE"}})];
    exposure::decode(
        Some(&[bytes([1., 2., 1., 9216.]), vec![0; 16]].concat()),
        &mut rows,
    )
    .unwrap();
    assert_eq!(rows[0]["exposure"]["ev"], 1.);
    assert_eq!(rows[0]["exposure"]["targetEV"], 2.);
    assert_eq!(
        rows[0]["exposure"]["parameters"],
        pending()["exposure"]["parameters"]
    );
    assert_eq!(rows[1]["exposure"]["status"], "NOT_ACTIVE");
    let mut narrow = pending();
    narrow["exposure"]["parameters"][0] = json!(-2);
    narrow["exposure"]["parameters"][1] = json!(0);
    let mut empty = vec![narrow.clone()];
    exposure::decode(Some(&bytes([3., 3., 1., 0.])), &mut empty).unwrap();
    assert_eq!(empty[0]["exposure"]["targetEV"], 3.);
    assert!(exposure::decode(Some(&bytes([3., 3., 1., 9216.])), &mut [narrow.clone()]).is_err());
    let low = 0.12000001221895218f32;
    let high = 0.12000001966953278f32;
    assert!(low < high);
    assert_eq!(9216.0f32 * low, 9216.0f32 * high);
    narrow["exposure"]["parameters"][8] = json!(low);
    narrow["exposure"]["parameters"][9] = json!(high);
    let mut rounded_empty = vec![narrow];
    exposure::decode(Some(&bytes([3., 3., 1., 9216.])), &mut rounded_empty).unwrap();
    assert_eq!(rounded_empty[0]["exposure"]["targetEV"], 3.);
    assert_eq!(rounded_empty[0]["exposure"]["samples"], 9216.);
    for state in [
        [f32::NAN, 0., 1., 1.],
        [0., f32::INFINITY, 1., 1.],
        [0., 0., 0., 1.],
        [0., 0., 1., 9217.],
        [0., 0., 1., 0.5],
    ] {
        assert!(exposure::decode(Some(&bytes(state)), &mut [pending()]).is_err());
    }
    assert!(exposure::decode(None, &mut [pending()]).is_err());
    assert!(exposure::decode(Some(&[0; 15]), &mut [pending()]).is_err());
    assert!(exposure::decode(None, &mut [json!({})]).is_err());
    assert!(exposure::decode(None, &mut [json!({"exposure":{"status":"invented"}})]).is_err());
    let mut missing = vec![json!({"exposure":{"status":"NOT_CAPTURED"}})];
    exposure::decode(None, &mut missing).unwrap();
    assert_eq!(missing[0]["exposure"]["status"], "NOT_CAPTURED");
}

#[test]
fn only_submitted_exposure_uses_capacity_and_failed_device_never_invents_measurement() {
    let mut p = ledger(1);
    p.observe(identity("abandoned"));
    p.exposure.pending = Some(pending()["exposure"].clone());
    // A subsequent observation discards metadata for the dropped encoder.
    p.observe(identity("accepted"));
    assert_eq!(p.frames, 0);
    assert!(p.exposure.pending.is_none());
    p.exposure.pending = Some(json!({"status":"NOT_ACTIVE"}));
    p.submitted(1);
    p.presented();
    let row = &p.submissions[0];
    assert_eq!(row["observation"]["id"], "accepted");
    assert_eq!(row["submissionOrdinal"], 0);
    assert!(row["presentMicros"].as_u64().unwrap() >= row["submitMicros"].as_u64().unwrap());
    assert_eq!(p.exposure.bytes(), 0);
    p.observe(identity("over-capacity"));
    p.submitted(1);
    p.presented();
    assert_eq!(p.frames, 1);
    assert_eq!(p.omitted, 1);
    let report = p.unavailable("DEVICE_LOST");
    assert_eq!(report["status"], "INCOMPLETE");
    assert_eq!(report["version"], "player-gpu-frame-profile/4");
    assert!(
        report["scope"]
            .as_str()
            .unwrap()
            .contains("including intervening capture/compute/copy")
    );
    assert!(report["samples"][0]["renderPassMs"].is_null());
    assert_eq!(report["exposureObservation"]["maxGpuBufferBytes"], 16);
    let mut unknown = ledger(1);
    unknown.observe(identity("legacy"));
    unknown.submitted(1);
    assert_eq!(
        unknown.unavailable("DEVICE_LOST")["exposureObservation"]["status"],
        "NOT_CAPTURED"
    );
}

#[test]
fn exposure_clock_decoder_requires_the_recorded_anchor_for_zero_and_nonzero_steps() {
    let mut row = pending();
    row["exposure"]["parameters"][4] = json!(0.);
    assert!(exposure::decode(Some(&bytes([0., 0., 1., 1.])), &mut [row.clone()]).is_err());
    row["exposure"]["clock"]["anchorMicros"] = Value::Null;
    row["exposure"]["clock"]["anchorEpoch"] = Value::Null;
    row["exposure"]["clock"]["anchorGeneration"] = json!(2);
    row["exposure"]["clock"]["reanchorReason"] = json!("PAUSE_POLICY_CHANGED");
    exposure::decode(Some(&bytes([0., 0., 1., 1.])), &mut [row.clone()]).unwrap();
    let mut invented = row.clone();
    invented["exposure"]["clock"]["reanchorReason"] = json!("INITIAL");
    assert!(exposure::decode(Some(&bytes([0., 0., 1., 1.])), &mut [invented]).is_err());
    let mut missing = row.clone();
    missing["exposure"]["clock"]
        .as_object_mut()
        .unwrap()
        .remove("anchorGeneration");
    assert!(exposure::decode(Some(&bytes([0., 0., 1., 1.])), &mut [missing]).is_err());
    row["exposure"]["clock"]["anchorMicros"] = json!(233001);
    row["exposure"]["clock"]["anchorEpoch"] = json!(0);
    row["exposure"]["parameters"][4] = json!(0.017f32);
    exposure::decode(Some(&bytes([0., 0., 1., 1.])), &mut [row.clone()]).unwrap();
    row["exposure"]["clock"]["anchorEpoch"] = json!(1);
    assert!(exposure::decode(Some(&bytes([0., 0., 1., 1.])), &mut [row]).is_err());
}

#[test]
#[ignore = "actual GPU: ordinary HDR pipeline, bounded deferred exposure readback"]
fn actual_gpu_deferred_curve_matches_submitted_parameters_pause_reset_and_retirement() {
    let root =
        std::path::PathBuf::from(std::env::var_os("AIGAME_EXPOSURE_PROFILE_ARTIFACTS").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::create(
        ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap(),
        None,
        true,
        64,
        48,
        Some(8),
        false,
    ))
    .unwrap();
    assert!(
        r.gpu_profile.is_some(),
        "timestamp device required; not a simulated pass"
    );
    let automatic = json!({"version":"native-camera-imaging/2","toneMapping":"linear",
        "autoExposure":{"version":"native-camera-exposure/1","minEV":-8,"maxEV":8,"compensationEV":0,
        "keyValue":0.18,"brightenHalfLifeSeconds":0.25,"darkenHalfLifeSeconds":0.25,"lowPercentile":0,"highPercentile":1},"zones":[]});
    let mut s = json!({"sessionId":"neutral:profile","generation":1,"payload":{"cameras":[{"id":"camera:test","space":"3d","primary":true,"imaging":automatic}]}});
    let start = Instant::now();
    let frames = [
        (0, false, 0, 4.),
        (250, false, 0, 0.25),
        (10000, true, 1, 4.),
        (30000, false, 2, 4.),
        (30250, false, 2, 4.),
        (31000, false, 2, 0.25),
        (31250, false, 2, 0.25),
        (31500, false, 2, 0.25),
    ];
    for (index, (millis, paused, epoch, light)) in frames.into_iter().enumerate() {
        if index == 5 {
            s["generation"] = json!(2);
        }
        if index == 6 {
            s["payload"]["cameras"][0]["imaging"] =
                json!({"version":"native-camera-imaging/1","exposureEV":0,"toneMapping":"linear"});
        }
        if index == 7 {
            s["payload"]["cameras"][0]["imaging"] = automatic.clone();
        }
        r.configure_scene_output(Some(&s)).unwrap();
        r.set_presentation_clock(start + Duration::from_millis(millis), paused, epoch);
        r.clear_color = wgpu::Color {
            r: light,
            g: light,
            b: light,
            a: 1.,
        };
        r.gpu_profile
            .as_mut()
            .unwrap()
            .observe(identity(&format!("frame:{index}")));
        assert!(
            r.render(
                &[],
                crate::visual::snapshot::snapshot_camera(&s, 64, 48),
                crate::visual::snapshot::snapshot_scene3d(&s, 64, 48).unwrap(),
                &root,
                None
            )
            .unwrap()
        );
        // No captures/maps/polls occur here. Offscreen has no presentation receipt.
        assert_eq!(r.gpu_profile.as_ref().unwrap().frames, index as u32 + 1);
        if index == 1 {
            let (state, source, input) = r.scene_pipeline.exposure_observation().unwrap();
            let mut dropped = r
                .graphics
                .device
                .create_command_encoder(&Default::default());
            let p = r.gpu_profile.as_mut().unwrap();
            p.observe(identity("dropped-encoder"));
            p.capture_exposure(
                &r.graphics.device,
                &mut dropped,
                Some((state, source, input)),
            );
            // Encode both timestamp endpoints, then discard the encoder.
            for begin in [true, false] {
                let _pass = dropped.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("dropped-exposure-compute-timestamps"),
                    timestamp_writes: p.exposure_compute_writes(begin),
                });
            }
            drop(dropped);
            assert_eq!(p.frames, 2);
            assert_eq!(p.compute.slots, 2);
        }
    }
    // Reaching diagnostic capacity must not suppress the ninth ordinary frame.
    r.gpu_profile
        .as_mut()
        .unwrap()
        .observe(identity("capacity-overflow"));
    assert!(
        r.render(
            &[],
            crate::visual::snapshot::snapshot_camera(&s, 64, 48),
            crate::visual::snapshot::snapshot_scene3d(&s, 64, 48).unwrap(),
            &root,
            None
        )
        .unwrap()
    );
    assert_eq!(r.gpu_profile.as_ref().unwrap().frames, 8);
    assert_eq!(r.gpu_profile.as_ref().unwrap().omitted, 1);
    assert_eq!(r.gpu_profile.as_ref().unwrap().compute.slots, 7);
    assert!(
        r.gpu_profile
            .as_ref()
            .unwrap()
            .exposure_compute_writes(true)
            .is_none()
    );
    let before =
        crate::renderer_diagnostics::snapshot_with_frame_targets(&r, &[], 0, 0, None).unwrap();
    assert!(
        before["effectBuffers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["role"] == "diagnostic-exposure-history" && b["payloadBytes"] == 128)
    );
    r.scene_pipeline.retire(&r.graphics.queue, true);
    let after =
        crate::renderer_diagnostics::snapshot_with_frame_targets(&r, &[], 0, 0, None).unwrap();
    assert!(
        !after["effectBuffers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["role"] == "exposure-history")
    );
    assert!(
        after["effectBuffers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["role"] == "diagnostic-exposure-history")
    );
    let p = r.gpu_profile.take().unwrap();
    let expired = p.finish(
        &r.graphics.device,
        &r.graphics.queue,
        Instant::now() - Duration::from_millis(1),
    );
    assert_eq!(expired["status"], "FAIL");
    assert_eq!(expired["reason"], "GPU_PROFILE_DEADLINE");
    assert_eq!(
        expired["exposureObservation"]["computeDuration"]["resolveBytes"],
        0
    );
    assert_eq!(
        expired["exposureObservation"]["computeDuration"]["pendingReadback"],
        7
    );
    let report = p.finish(
        &r.graphics.device,
        &r.graphics.queue,
        Instant::now() + Duration::from_secs(10),
    );
    std::fs::write(
        root.join("deferred-curve.json"),
        serde_json::to_vec_pretty(&report).unwrap(),
    )
    .unwrap();
    assert_eq!(
        report["status"], "INCOMPLETE",
        "offscreen never invents swapchain receipts: {report}"
    );
    assert_eq!(report["reason"], "CAPACITY_OR_UNPRESENTED_SUBMISSION");
    assert_eq!(report["exposureObservation"]["measured"], 7);
    assert_eq!(report["exposureObservation"]["inactive"], 1);
    assert_eq!(report["exposureObservation"]["gpuBufferBytes"], 128);
    assert_eq!(
        report["exposureObservation"]["computeDuration"]["queryPairs"],
        7
    );
    assert_eq!(
        report["exposureObservation"]["computeDuration"]["measured"],
        7
    );
    assert_eq!(
        report["exposureObservation"]["computeDuration"]["inactive"],
        1
    );
    assert_eq!(
        report["exposureObservation"]["computeDuration"]["resolveBytes"],
        112
    );
    assert_eq!(
        report["exposureObservation"]["computeDuration"]["readbackBytes"],
        112
    );
    let rows = report["samples"].as_array().unwrap();
    let ev = |i: usize| rows[i]["exposure"]["ev"].as_f64().unwrap();
    let target = |i: usize| rows[i]["exposure"]["targetEV"].as_f64().unwrap();
    assert!((ev(0) - (0.18f64 / 4.).log2()).abs() < 0.06);
    assert!((ev(1) - (ev(0) + target(1)) * 0.5).abs() < 0.001);
    assert_eq!(ev(2), ev(1));
    assert_eq!(ev(3), ev(2));
    assert!((ev(4) - (ev(3) + target(4)) * 0.5).abs() < 0.001);
    assert_eq!(ev(5), target(5));
    assert_eq!(ev(7), target(7));
    assert_eq!(rows[2]["exposure"]["parameters"][11], 1.);
    assert_eq!(rows[3]["exposure"]["parameters"][4], 0.);
    assert_eq!(rows[5]["exposure"]["parameters"][10], 1.);
    assert_ne!(
        rows[4]["exposure"]["sourceIdentity"],
        rows[5]["exposure"]["sourceIdentity"]
    );
    assert_eq!(rows[6]["exposure"]["status"], "NOT_ACTIVE");
    for (i, row) in rows.iter().enumerate() {
        assert_eq!(row["observation"]["id"], format!("frame:{i}"));
        assert_eq!(row["renderPassMs"], row["colorPassSpanMs"]);
        assert!(row["renderPassMs"].as_f64().unwrap().is_finite());
        assert_eq!(row["presentSubmitted"], false);
        let compute = &row["exposure"]["computeDuration"];
        if i == 6 {
            assert_eq!(compute["status"], "NOT_ACTIVE");
            assert!(compute.get("slot").is_none());
        } else {
            assert_eq!(compute["status"], "MEASURED");
            assert_eq!(compute["slot"], if i < 6 { i } else { i - 1 });
            let begin = compute["rawStart"]
                .as_str()
                .unwrap()
                .parse::<u64>()
                .unwrap();
            let end = compute["rawEnd"].as_str().unwrap().parse::<u64>().unwrap();
            assert!(begin >= row["rawStart"].as_str().unwrap().parse::<u64>().unwrap());
            assert!(end <= row["rawEnd"].as_str().unwrap().parse::<u64>().unwrap());
            let elapsed =
                (end - begin) as f64 * report["timestampPeriodNs"].as_f64().unwrap() / 1_000_000.;
            assert_eq!(compute["computePassSpanMs"], elapsed);
        }
    }
    drop(p);
    let retired =
        crate::renderer_diagnostics::snapshot_with_frame_targets(&r, &[], 0, 0, None).unwrap();
    assert!(
        !retired["effectBuffers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["role"] == "diagnostic-exposure-history")
    );
}
