//! Actual-device proof for derived binding1.9; global fixture ignores remain explicit.
#[path = "animation_prototype_upload_test.rs"]
mod animation_prototype_upload_test;
#[path = "animation_upload_test.rs"]
mod animation_upload_test;
use crate::{
    Renderer, visual::snapshot::snapshot_camera, visual::snapshot::snapshot_render_items,
    visual::snapshot::snapshot_scene3d,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn render(renderer: &mut Renderer, snapshot: &Value, root: &Path) -> Result<bool, String> {
    renderer.configure_scene_output(Some(snapshot))?;
    renderer.render(
        &snapshot_render_items(snapshot)?,
        snapshot_camera(snapshot, 64, 64),
        snapshot_scene3d(snapshot, 64, 64)?,
        root,
        None,
    )
}
fn selected_actor(snapshot: &Value, distance: f64) -> Value {
    let mut one = snapshot.clone();
    one["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .retain(|draw| draw["animation"]["state"]["instanceId"] == "animation-instance:r15-0");
    assert_eq!(one["payload"]["drawables"].as_array().unwrap().len(), 4);
    let origin: Vec<f64> = one["payload"]["drawables"][0]["worldMatrix"]
        .as_array()
        .unwrap()[12..15]
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    let camera = &mut one["payload"]["cameras"][0];
    for axis in 0..3 {
        camera["worldMatrix"][12 + axis] =
            (origin[axis] + if axis == 2 { distance } else { 0. }).into();
    }
    one
}
fn buffers(renderer: &Renderer) -> Vec<wgpu::Buffer> {
    renderer
        .scene
        .resources
        .gpu
        .mesh_cache
        .values()
        .flat_map(|mesh| {
            mesh.parts
                .iter()
                .filter(|part| part.animated_bounds.is_some())
                .map(|part| part.geometry.buffer.clone())
        })
        .collect()
}
fn expected_work(renderer: &Renderer, reads: u64, models: u64) {
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .work
            .source_reads,
        reads
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .work
            .source_parses,
        reads
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .work
            .mesh_reads,
        models
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .work
            .mesh_decodes,
        models
    );
}

#[test]
#[ignore = "actual GPU and pinned selected-animation fixture; N11 device boundary"]
fn platform_device_recovery_keeps_verified_cpu_content_and_rebuilds_gpu() {
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_SELECTED_RESIDENCY_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = PathBuf::from(manifest["root"].as_str().unwrap());
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(manifest["snapshot"].as_str().unwrap()).unwrap())
            .unwrap();
    let source = selected_actor(&snapshot, 10.);
    let output = PathBuf::from(std::env::var("AIGAME_SELECTED_RESIDENCY_OUTPUT").unwrap());
    std::fs::create_dir_all(&output).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert_ne!(
        renderer.graphics.adapter_info.device_type,
        wgpu::DeviceType::Cpu
    );
    assert!(render(&mut renderer, &source, &root).unwrap());
    expected_work(&renderer, 1, 4);
    assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 4);
    let file = root.join(
        source["payload"]["drawables"][0]["animation"]["sourcePath"]
            .as_str()
            .unwrap(),
    );
    let original = std::fs::read(&file).unwrap();
    let mut changed = original.clone();
    changed.push(b'\n');
    std::fs::write(&file, &changed).unwrap();
    // A cold owner must reject the old published hash. The recovering owner
    // must retain its already verified version, not silently read changed bytes.
    let mut cold = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    let cold_result = render(&mut cold, &source, &root);
    drop(cold);
    renderer.graphics.health.destroy(&renderer.graphics.device);
    let mut recovery = crate::device_recovery::Recovery::default();
    recovery.begin(renderer).unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut renderer = loop {
        if let Some(renderer) = recovery.poll().unwrap() {
            break renderer;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(10));
    };
    let recovered = render(&mut renderer, &source, &root);
    std::fs::write(&file, &original).unwrap();
    assert!(cold_result.unwrap_err().contains("HASH_MISMATCH"));
    assert!(recovered.unwrap());
    assert_eq!(renderer.graphics.device_generation, 2);
    expected_work(&renderer, 1, 4);
    assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 4);
    renderer.release_presentation_resources();
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .residency()["sources"],
        0
    );
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(output.join("platform-cpu-device-recovery.json"), serde_json::to_vec_pretty(&json!({
        "status":"PASS", "actualDeviceGeneration":2, "sourceReads":1, "sourceParses":1,
        "meshReads":4, "meshDecodes":4, "deviceGpuReuploads":4, "coldChangedBytesRejected":true,
        "publishedCpuVersionRetained":true, "explicitReleaseBytes":0,
        "scope":"One actor/four parts; explicit device destruction, not physical hardware failure"
    })).unwrap()).unwrap();
}

#[test]
#[ignore = "actual GPU and pinned selected-animation fixture; N11 CPU owner handoff"]
fn resources_cpu_leases_survive_device_generation_and_release_explicitly() {
    use std::sync::Arc;
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_SELECTED_RESIDENCY_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = PathBuf::from(manifest["root"].as_str().unwrap());
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(manifest["snapshot"].as_str().unwrap()).unwrap())
            .unwrap();
    let source = selected_actor(&snapshot, 10.);
    let draw = &source["payload"]["drawables"][0];
    let bytes =
        std::fs::read(root.join(draw["animation"]["sourcePath"].as_str().unwrap())).unwrap();
    let mesh_bytes =
        std::fs::read(root.join(draw["asset"]["projectPath"].as_str().unwrap())).unwrap();
    let hash = draw["asset"]["sourceHash"].as_str().unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert_ne!(
        renderer.graphics.adapter_info.device_type,
        wgpu::DeviceType::Cpu
    );
    assert!(render(&mut renderer, &source, &root).unwrap());
    let content = &mut renderer.scene.resources.content;
    let parsed = content.animation_sources.source(&bytes).unwrap();
    let decoded = content.animation_models.model(&mesh_bytes, hash).unwrap();
    let weak_source = Arc::downgrade(&parsed);
    let weak_model = Arc::downgrade(&decoded);
    let version = content.animation_content_version.clone();
    let counts = (
        content.animation_sources.parses,
        content.animation_models.decodes,
    );
    drop((parsed, decoded));
    renderer.graphics.health.destroy(&renderer.graphics.device);
    let mut recovery = crate::device_recovery::Recovery::default();
    recovery.begin(renderer).unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut renderer = loop {
        if let Some(renderer) = recovery.poll().unwrap() {
            break renderer;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(10));
    };
    assert_eq!(renderer.graphics.device_generation, 2);
    assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 0);
    let content = &mut renderer.scene.resources.content;
    assert_eq!(content.animation_content_version, version);
    let parsed = content.animation_sources.source(&bytes).unwrap();
    let decoded = content.animation_models.model(&mesh_bytes, hash).unwrap();
    assert!(Arc::ptr_eq(&parsed, &weak_source.upgrade().unwrap()));
    assert!(Arc::ptr_eq(&decoded, &weak_model.upgrade().unwrap()));
    assert_eq!(
        (
            content.animation_sources.parses,
            content.animation_models.decodes
        ),
        counts
    );
    let mut changed = bytes.clone();
    changed.push(b'\n');
    let changed_source = content.animation_sources.source(&changed).unwrap();
    assert!(!Arc::ptr_eq(&parsed, &changed_source));
    assert!(
        content
            .animation_models
            .model(&mesh_bytes, &"0".repeat(64))
            .is_err()
    );
    drop((parsed, decoded, changed_source));
    assert!(render(&mut renderer, &source, &root).unwrap());
    expected_work(&renderer, 1, 4);
    assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 4);
    renderer.release_presentation_resources();
    assert!(weak_source.upgrade().is_none());
    assert!(weak_model.upgrade().is_none());
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .animation_sources
            .retained(),
        (0, 0)
    );
    assert_eq!(
        renderer.scene.resources.content.animation_models.retained(),
        (0, 0, 0)
    );
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    let output = PathBuf::from(std::env::var("AIGAME_SELECTED_RESIDENCY_OUTPUT").unwrap());
    std::fs::create_dir_all(&output).unwrap();
    std::fs::write(output.join("resources-cpu-owner-recovery.json"), serde_json::to_vec_pretty(&json!({
        "status":"PASS", "generation":2, "sameParsedLease":true, "sameDecodedLease":true,
        "recoveryAdditionalParses":0, "recoveryAdditionalDecodes":0, "gpuReuploads":4,
        "contentVersionIndependent":true, "changedBytesNewLease":true, "wrongHashRejected":true,
        "explicitReleaseBytes":0, "scope":"Actual GPU destruction/recovery; no physical device matrix qualification"
    })).unwrap()).unwrap();
}

#[test]
#[ignore = "requires selected animation fixture and actual GPU"]
fn accelerated_playback_refreshes_actual_gpu_outputs_at_follow_distance() {
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_SELECTED_RESIDENCY_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = PathBuf::from(manifest["root"].as_str().unwrap());
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(manifest["snapshot"].as_str().unwrap()).unwrap())
            .unwrap();
    let output = PathBuf::from(std::env::var("AIGAME_SELECTED_RESIDENCY_OUTPUT").unwrap());
    std::fs::create_dir_all(&output).unwrap();
    let mut results = Vec::new();
    for (numerator, denominator, every) in [(1, 1, 2u64), (313, 100, 1)] {
        let mut source = selected_actor(&snapshot, 24.);
        for draw in source["payload"]["drawables"].as_array_mut().unwrap() {
            draw["animation"]["state"]["speed"] =
                json!({"numerator":numerator,"denominator":denominator});
        }
        let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
        let mut previous = Vec::new();
        for frame in 0..8u64 {
            source["tick"] = (150 + frame).into();
            assert!(render(&mut renderer, &source, &root).unwrap());
            let current = buffers(&renderer);
            assert_eq!(current.len(), 4);
            if frame > 0 {
                if frame % every == 0 {
                    assert_ne!(current, previous);
                } else {
                    assert_eq!(current, previous);
                }
            }
            previous = current;
        }
        assert_eq!(
            renderer
                .scene
                .selected_animation_cadence
                .work
                .actor_refreshes,
            8 / every
        );
        expected_work(&renderer, 1, 4);
        for draw in source["payload"]["drawables"].as_array_mut().unwrap() {
            draw["animation"]["state"]["playing"] = false.into();
        }
        source["tick"] = 158.into();
        assert!(render(&mut renderer, &source, &root).unwrap());
        let stopped = buffers(&renderer);
        source["tick"] = 159.into();
        assert!(render(&mut renderer, &source, &root).unwrap());
        assert_eq!(buffers(&renderer), stopped);
        results.push(json!({"numerator":numerator,"denominator":denominator,"distance":24,"frames":8,"cadence":every,"pausedOutputHeld":true,"additionalHotSourceReads":0}));
    }
    std::fs::write(output.join("accelerated-playback.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","cases":results,"scope":"Actual GPU buffer refresh, shared parts, pause and hot resource reuse; ordinary window motion checked separately."})).unwrap()).unwrap();
}
#[test]
#[ignore = "requires fresh selected full-animation snapshot and actual GPU"]
fn selected_residency_cadence_validation_generation_release_budget_and_device() {
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_SELECTED_RESIDENCY_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = PathBuf::from(manifest["root"].as_str().unwrap());
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(manifest["snapshot"].as_str().unwrap()).unwrap())
            .unwrap();
    let output = PathBuf::from(std::env::var("AIGAME_SELECTED_RESIDENCY_OUTPUT").unwrap());
    std::fs::create_dir_all(&output).unwrap();
    assert_eq!(snapshot["tick"], 150);
    verify_empty_submission_reuse(&snapshot, &root, &output);
    let mut results = Vec::new();
    for (distance, every) in [(10., 1u64), (20., 2), (40., 4)] {
        let mut source = selected_actor(&snapshot, distance);
        let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
        let mut previous = Vec::new();
        for frame in 0..9u64 {
            source["tick"] = (150 + frame).into();
            assert!(render(&mut renderer, &source, &root).unwrap());
            let current = buffers(&renderer);
            assert_eq!(current.len(), 4);
            if frame % every != 0 {
                assert_eq!(current, previous, "held actor replaced actual GPU outputs");
            } else if frame > 0 {
                assert_ne!(current, previous);
            }
            previous = current;
            assert_eq!(
                renderer
                    .scene
                    .selected_animation_cadence
                    .work
                    .actor_refreshes,
                1 + frame / every
            );
            assert_eq!(
                renderer.scene.selected_animation_deformations,
                4 * (1 + frame / every)
            );
            expected_work(&renderer, 1, 4);
            assert_eq!(renderer.scene.animation_read_work.physical_reads, 5);
            assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 4);
        }
        let deformations = renderer.scene.selected_animation_deformations;
        for _ in 0..3 {
            assert!(render(&mut renderer, &source, &root).unwrap());
        }
        assert_eq!(renderer.scene.selected_animation_deformations, deformations);
        let mut paused = source.clone();
        for draw in paused["payload"]["drawables"].as_array_mut().unwrap() {
            draw["animation"]["state"]["playing"] = false.into();
        }
        assert!(render(&mut renderer, &paused, &root).unwrap());
        let deformations = renderer.scene.selected_animation_deformations;
        for tick in 159..170u64 {
            paused["tick"] = tick.into();
            assert!(render(&mut renderer, &paused, &root).unwrap());
        }
        assert_eq!(renderer.scene.selected_animation_deformations, deformations);
        // This malformed current state hits the already resident source before rejection.
        let mut invalid = paused.clone();
        for draw in invalid["payload"]["drawables"].as_array_mut().unwrap() {
            draw["animation"]["state"]["speed"]["denominator"] = 0.into();
        }
        assert!(render(&mut renderer, &invalid, &root).is_err());
        assert_eq!(renderer.scene.selected_animation_deformations, deformations);
        expected_work(&renderer, 1, 4);
        assert!(render(&mut renderer, &paused, &root).unwrap());
        let mut invalid = paused.clone();
        for draw in invalid["payload"]["drawables"].as_array_mut().unwrap() {
            draw["animation"]["state"]["clipId"] = "clip:unknown".into();
        }
        assert!(render(&mut renderer, &invalid, &root).is_err());
        assert_eq!(renderer.scene.selected_animation_deformations, deformations);
        let payload = renderer.scene.static_gpu_payload_bytes().unwrap();
        assert!(renderer.scene.selected_animation_output_bytes().unwrap() > 0);
        renderer.scene.resources.gpu.static_mesh_budget = payload - 1;
        assert!(
            render(&mut renderer, &paused, &root)
                .unwrap_err()
                .contains("BUDGET")
        );
        renderer.scene.resources.gpu.static_mesh_budget =
            crate::static_mesh_gpu::STATIC_MESH_GPU_BUDGET;
        paused["generation"] = 2.into();
        assert!(render(&mut renderer, &paused, &root).unwrap());
        expected_work(&renderer, 2, 8);
        let mut removed = paused.clone();
        removed["payload"]["drawables"] = json!([]);
        assert!(render(&mut renderer, &removed, &root).unwrap());
        assert_eq!(
            renderer
                .scene
                .resources
                .content
                .selected_animation_resources
                .residency()["sources"],
            1
        );
        assert_eq!(
            renderer
                .scene
                .resources
                .content
                .selected_animation_resources
                .residency()["models"],
            4
        );
        assert_eq!(
            renderer.scene.selected_animation_cadence.resident_actors(),
            0
        );
        assert_eq!(renderer.scene.selected_animation_output_bytes().unwrap(), 0);
        renderer.release_presentation_resources();
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
        assert_eq!(
            renderer
                .scene
                .resources
                .content
                .selected_animation_resources
                .residency()["sources"],
            0
        );
        assert_eq!(
            renderer
                .scene
                .resources
                .content
                .selected_animation_resources
                .residency()["models"],
            0
        );
        results.push(
            json!({"distance":distance,"cadence":every,"actualPresentedDynamicFrames":9,
            "coldResourceReads":5,"dynamicHotAdditionalReads":0,"staticUploads":4,
            "sameTickAndPausedAdditionalDeformations":0,"malformedResidentInputsRejected":2,
            "generationReadmissions":5,"removalAndExplicitRelease":true}),
        );
    }
    let source = selected_actor(&snapshot, 40.);
    let relative = source["payload"]["drawables"][0]["animation"]["sourcePath"]
        .as_str()
        .unwrap();
    let file = root.join(relative);
    let original = std::fs::read(&file).unwrap();
    let mut changed = original.clone();
    changed.push(b'\n');
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert!(render(&mut renderer, &source, &root).unwrap());
    std::fs::write(&file, &changed).unwrap();
    assert!(render(&mut renderer, &source, &root).unwrap());
    expected_work(&renderer, 1, 4);
    let mut cold = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert!(
        render(&mut cold, &source, &root)
            .unwrap_err()
            .contains("HASH_MISMATCH")
    );
    let mut published = source.clone();
    for draw in published["payload"]["drawables"].as_array_mut().unwrap() {
        draw["animation"]["sourceHash"] = hash(&changed).into();
    }
    assert!(render(&mut renderer, &published, &root).unwrap());
    expected_work(&renderer, 2, 4);
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .residency()["sources"],
        1
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .work
            .source_evictions,
        1
    );
    // Device recovery keeps verified CPU bytes while discarding all device outputs.
    renderer.graphics.health.destroy(&renderer.graphics.device);
    let mut recovery = crate::device_recovery::Recovery::default();
    recovery.begin(renderer).unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut renderer = loop {
        if let Some(renderer) = recovery.poll().unwrap() {
            break renderer;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(10));
    };
    assert_eq!(renderer.graphics.device_generation, 2);
    assert!(render(&mut renderer, &published, &root).unwrap());
    expected_work(&renderer, 2, 4);
    assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 4);
    std::fs::write(&file, &original).unwrap();
    renderer.release_presentation_resources();
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .residency()["sources"],
        0
    );
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    results.push(
        json!({"versionPinnedPhysicalEdit":true,"coldMismatchRejected":true,
        "explicitHashPublicationAdmitted":true,"unaffectedMeshVersionsKept":4,
        "actualDeviceGeneration":2,"deviceAdditionalCpuReads":0,"deviceGpuReuploads":4,
        "old1_8Integrity":"SEPARATE_ORIGINAL_CASE_NOT_THIS1_9_POLICY"}),
    );
    std::fs::write(output.join("selected-residency-gpu.json"),serde_json::to_vec_pretty(&json!({
        "status":"PASS","scenarios":results,"fixture":"Fresh fullSDK snapshot;1actor/4part device slice",
        "ordinaryTwoHostPixels":"SEPARATE_PROOF","full600FrameQualification":"NOT_RUN"
    })).unwrap()).unwrap();
}

// Extend the original device case: full input, original submission path as oracle,
// and actual captured pixels, including the exact-bounds copy fallback.
fn verify_empty_submission_reuse(snapshot: &Value, root: &Path, output: &Path) {
    // Preserve this historical oracle's per-draw submission assertions. The new
    // batching gate below separately exercises the ordinary default path.
    crate::animation_gpu_batch::IMMEDIATE.with(|v| v.set(true));
    use crate::animation_draw::{
        ANIMATION_SUBMISSIONS, EMPTY_SUBMISSIONS_SKIPPED, FORCE_EMPTY_SUBMISSION, FORCE_GPU_BOUNDS,
    };
    let mut records = Vec::new();
    for exact_bounds in [false, true] {
        let mut reference = Vec::new();
        let mut original_submissions = 0;
        for force_original in [true, false] {
            FORCE_GPU_BOUNDS.with(|v| v.set(exact_bounds));
            FORCE_EMPTY_SUBMISSION.with(|v| v.set(force_original));
            ANIMATION_SUBMISSIONS.with(|v| v.set(0));
            EMPTY_SUBMISSIONS_SKIPPED.with(|v| v.set(0));
            let mut renderer = pollster::block_on(Renderer::offscreen(1280, 720)).unwrap();
            for step in 0..2u64 {
                let mut frame = snapshot.clone();
                frame["tick"] = (150 + step).into();
                renderer.configure_scene_output(Some(&frame)).unwrap();
                let image_path = output.join(format!(
                    "submission-{exact_bounds}-{force_original}-{step}.png"
                ));
                assert!(
                    renderer
                        .render(
                            &snapshot_render_items(&frame).unwrap(),
                            snapshot_camera(&frame, 1280, 720),
                            snapshot_scene3d(&frame, 1280, 720).unwrap(),
                            root,
                            Some(&image_path),
                        )
                        .unwrap()
                );
                let pixels = image::open(&image_path).unwrap().to_rgba8();
                if force_original {
                    reference.push(pixels);
                } else {
                    assert_eq!(pixels, reference[step as usize]);
                }
            }
            let submitted = ANIMATION_SUBMISSIONS.with(|v| v.get());
            let skipped = EMPTY_SUBMISSIONS_SKIPPED.with(|v| v.get());
            assert!(submitted > 0);
            if force_original {
                assert_eq!(skipped, 0);
                original_submissions = submitted;
            } else {
                assert_eq!(submitted + skipped, original_submissions);
                if exact_bounds {
                    assert_eq!(skipped, 0);
                } else {
                    assert!(skipped > 0);
                    assert!(submitted < original_submissions);
                }
            }
            records.push(
                json!({"exactBounds":exact_bounds,"forceOriginal":force_original,
                "submitted":submitted,"emptySkipped":skipped,"frames":2}),
            );
        }
    }
    FORCE_EMPTY_SUBMISSION.with(|v| v.set(false));
    FORCE_GPU_BOUNDS.with(|v| v.set(false));
    crate::animation_gpu_batch::IMMEDIATE.with(|v| v.set(false));
    std::fs::write(
        output.join("empty-submission-parity.json"),
        serde_json::to_vec_pretty(&json!({"status":"PASS","pixelsExact":true,"records":records}))
            .unwrap(),
    )
    .unwrap();
    verify_batched_submissions(snapshot, root, output);
}

fn verify_batched_submissions(snapshot: &Value, root: &Path, output: &Path) {
    use crate::animation_draw::{ANIMATION_SUBMISSIONS, FORCE_GPU_BOUNDS};
    let mut records = Vec::new();
    for exact in [false, true] {
        FORCE_GPU_BOUNDS.with(|v| v.set(exact));
        let mut reference = Vec::new();
        let mut original = 0;
        for (immediate, split, readback_limit) in [
            (true, false, 32),
            (false, false, 32),
            (false, true, 32),
            (false, false, 7),
        ] {
            // Deliberately not aligned with the 64-record encoding threshold:
            // a bounds consumer must submit its remaining producers first.
            crate::animation_draw::READBACK_BATCH_LIMIT.with(|v| v.set(readback_limit));
            crate::animation_gpu_batch::IMMEDIATE.with(|v| v.set(immediate));
            crate::animation_gpu_batch::BYTE_LIMIT
                .with(|v| v.set(if split { 1 } else { 64 * 1024 * 1024 }));
            ANIMATION_SUBMISSIONS.with(|v| v.set(0));
            let mut renderer = pollster::block_on(Renderer::offscreen(1280, 720)).unwrap();
            for step in 0..2u64 {
                let mut frame = snapshot.clone();
                frame["tick"] = (150 + step).into();
                renderer.configure_scene_output(Some(&frame)).unwrap();
                let path = output.join(format!(
                    "batch-{exact}-{immediate}-{split}-{readback_limit}-{step}.png"
                ));
                assert!(
                    renderer
                        .render(
                            &snapshot_render_items(&frame).unwrap(),
                            snapshot_camera(&frame, 1280, 720),
                            snapshot_scene3d(&frame, 1280, 720).unwrap(),
                            root,
                            Some(&path)
                        )
                        .unwrap()
                );
                let image = image::open(path).unwrap().to_rgba8();
                if immediate {
                    reference.push(image);
                } else {
                    assert_eq!(image, reference[step as usize]);
                }
            }
            let submits = ANIMATION_SUBMISSIONS.with(|v| v.get());
            assert!(submits > 0);
            if immediate {
                original = submits;
            } else if !split {
                assert!(submits <= original);
                if exact {
                    assert!(submits < original);
                }
            }
            records.push(json!({"exact":exact,"immediate":immediate,"forcedPartBoundary":split,"readbackLimit":readback_limit,"queueSubmissions":submits}));
        }
    }
    crate::animation_gpu_batch::IMMEDIATE.with(|v| v.set(false));
    crate::animation_gpu_batch::BYTE_LIMIT.with(|v| v.set(64 * 1024 * 1024));
    crate::animation_draw::READBACK_BATCH_LIMIT.with(|v| v.set(32));
    FORCE_GPU_BOUNDS.with(|v| v.set(false));
    std::fs::write(
        output.join("frame-submission-parity.json"),
        serde_json::to_vec_pretty(&json!({"status":"PASS","pixelsExact":true,"records":records}))
            .unwrap(),
    )
    .unwrap();
}
