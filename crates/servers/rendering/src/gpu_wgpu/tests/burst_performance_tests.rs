//! Explicit GPU diagnostic. Ordinary paths contain no diagnostic wait.
use super::snapshot::{
    snapshot_3d_clear, snapshot_camera, snapshot_render_items, snapshot_scene3d,
};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    time::{Duration, Instant},
};
#[test]
#[ignore = "requires captured ordinary game snapshots, real GPU and explicit output root"]
fn detached_game_gpu_cost_and_resource_residency() {
    let out = PathBuf::from(std::env::var("AIGAME_BURST_EVIDENCE").unwrap());
    let root = PathBuf::from(std::env::var("AIGAME_BURST_FIXTURE_ROOT").unwrap());
    let mut reports = vec![];
    for (name, source, attached) in [
        ("attached-held", "held-turn-snapshot.json", true),
        ("detached-held", "held-turn-snapshot.json", false),
        ("detached-single", "single-snapshot.json", false),
    ] {
        let mut s: Value =
            serde_json::from_slice(&std::fs::read(out.join(source)).unwrap()).unwrap();
        if attached {
            for d in s["payload"]["drawables"].as_array_mut().unwrap() {
                if d["burst"]["detachOnTrigger"] == true {
                    d["burst"]["detachOnTrigger"] = false.into();
                    d["burst"]["maxBursts"] = 1.into();
                    d.as_object_mut().unwrap().remove("burstEmissions");
                }
            }
        }
        let mut renderer = pollster::block_on(crate::Renderer::create(
            ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap(),
            None,
            true,
            1280,
            720,
            Some(210),
            false,
        ))
        .unwrap();
        renderer.clear_color = snapshot_3d_clear(&s);
        renderer.scene_pipeline.shadow.settings =
            crate::shadow::ShadowSettings::from_snapshot(&s).unwrap();
        renderer.configure_scene_output(Some(&s)).unwrap();
        let mut cpu = vec![];
        let mut preparation = vec![];
        let mut warm_work = None;
        for frame in 0..210 {
            renderer.gpu_profile.as_mut().unwrap().observe(json!({"id":format!("offscreen:{name}:{frame}"),"deviceGeneration":renderer.graphics.device_generation,"scopeEpoch":0,"tick":s["tick"]}));
            let start = Instant::now();
            let items = snapshot_render_items(&s).unwrap();
            let prep = start.elapsed().as_secs_f64() * 1000.;
            let render = Instant::now();
            assert!(
                renderer
                    .render(
                        &items,
                        snapshot_camera(&s, 1280, 720),
                        snapshot_scene3d(&s, 1280, 720).unwrap(),
                        &root,
                        None
                    )
                    .unwrap()
            );
            let submit = render.elapsed().as_secs_f64() * 1000.;
            renderer
                .graphics
                .device
                .poll(wgpu::PollType::Wait {
                    submission_index: None,
                    timeout: Some(Duration::from_secs(10)),
                })
                .unwrap();
            if frame == 29 {
                warm_work = Some(
                    serde_json::to_value(renderer.scene.resources.gpu.static_resource_work)
                        .unwrap(),
                );
            }
            if frame >= 30 {
                preparation.push(prep);
                cpu.push(submit);
            }
        }
        let gpu = renderer
            .gpu_profile
            .as_ref()
            .expect("GPU timestamps required")
            .finish(
                &renderer.graphics.device,
                &renderer.graphics.queue,
                Instant::now() + Duration::from_secs(10),
            );
        std::fs::write(
            out.join(format!("gpu-{name}.json")),
            serde_json::to_vec_pretty(&gpu).unwrap(),
        )
        .unwrap();
        // This diagnostic deliberately has no swapchain presentation. Keep the
        // window qualification INCOMPLETE; require every actual timestamp pair.
        assert_eq!(gpu["status"], "INCOMPLETE", "{gpu}");
        assert_eq!(gpu["reason"], "CAPACITY_OR_UNPRESENTED_SUBMISSION");
        let samples = gpu["samples"].as_array().unwrap();
        assert_eq!(samples.len(), 210);
        assert!(samples.iter().all(|s| {
            s["renderPassMs"]
                .as_f64()
                .is_some_and(|n| n.is_finite() && n >= 0.)
                && s["presentSubmitted"] == false
        }));
        let warm_work = warm_work.unwrap();
        let final_work =
            serde_json::to_value(renderer.scene.resources.gpu.static_resource_work).unwrap();
        for key in ["read_attempts", "decoded_models", "gpu_uploads"] {
            assert_eq!(warm_work[key], final_work[key], "{key}");
        }
        assert!(
            final_work["cache_hits"].as_u64().unwrap() > warm_work["cache_hits"].as_u64().unwrap()
        );
        reports.push(json!({"mode":name,"adapter":format!("{:?}",renderer.graphics.adapter_info),"cpuSubmitMs":cpu,"snapshotPreparationMs":preparation,"gpu":gpu,"resourceWork":final_work}));
        assert!(
            renderer
                .render(
                    &[],
                    snapshot_camera(&s, 1280, 720),
                    snapshot_scene3d(&s, 1280, 720).unwrap(),
                    &root,
                    None
                )
                .unwrap()
        );
        assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
    }
    std::fs::write(out.join("gpu-performance.json"),serde_json::to_vec_pretty(&json!({"status":"passed","runs":reports,"warmup":30,"samples":180,"resolution":[1280,720],"scope":"Ordinary native scene pipelines offscreen; CPU preparation/submit and GPU render-pass timestamps. Diagnostic GPU completion wait outside CPU measurement. Not simulation, window scheduling or stable60Hz qualification. Resources reused after warmup and released on removal."})).unwrap()).unwrap();
}

/// Alternating order reduces sequential-run GPU clock/thermal bias. Both inputs
/// are ordinary captured snapshots, each with its own versioned resource root.
#[test]
#[ignore = "requires two captured snapshots, their asset roots and a real GPU"]
fn effect_comparison_gpu_cost_and_resource_retirement() {
    effect_comparison(false);
}

#[test]
#[ignore = "requires two captured snapshots, their asset roots and a real GPU"]
fn effect_comparison_gpu_cost_and_session_retirement() {
    effect_comparison(true);
}

// Preserve the historical empty-frame removal assertion above. Content-versioned
// static residency now survives an unselected frame and ends at session retirement.
fn effect_comparison(session_retirement: bool) {
    let out = PathBuf::from(std::env::var("AIGAME_EFFECT_EVIDENCE").unwrap());
    let mut cases = vec![];
    for name in ["before", "after"] {
        let root = PathBuf::from(
            std::env::var(format!("AIGAME_EFFECT_{}_ROOT", name.to_uppercase())).unwrap(),
        );
        let s: Value = serde_json::from_slice(
            &std::fs::read(out.join(format!("{name}-snapshot.json"))).unwrap(),
        )
        .unwrap();
        let mut renderer = pollster::block_on(crate::Renderer::create(
            ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap(),
            None,
            true,
            1280,
            720,
            Some(210),
            false,
        ))
        .unwrap();
        renderer.clear_color = snapshot_3d_clear(&s);
        renderer.scene_pipeline.shadow.settings =
            crate::shadow::ShadowSettings::from_snapshot(&s).unwrap();
        renderer.configure_scene_output(Some(&s)).unwrap();
        cases.push((
            name,
            root,
            s,
            renderer,
            Vec::<f64>::new(),
            Vec::<f64>::new(),
            Vec::<f64>::new(),
            Value::Null,
        ));
    }
    for frame in 0..210 {
        for index in if frame % 2 == 0 { [0, 1] } else { [1, 0] } {
            let (name, root, s, renderer, cpu, preparation, configuration, warm) =
                &mut cases[index];
            renderer.gpu_profile.as_mut().unwrap().observe(json!({"id":format!("paired:{name}:{frame}"),"deviceGeneration":renderer.graphics.device_generation,"scopeEpoch":0,"tick":s["tick"]}));
            let start = Instant::now();
            renderer.configure_scene_output(Some(s)).unwrap();
            let configure = start.elapsed().as_secs_f64() * 1000.;
            let start = Instant::now();
            let items = snapshot_render_items(s).unwrap();
            let prep = start.elapsed().as_secs_f64() * 1000.;
            let start = Instant::now();
            assert!(
                renderer
                    .render(
                        &items,
                        snapshot_camera(s, 1280, 720),
                        snapshot_scene3d(s, 1280, 720).unwrap(),
                        root,
                        None
                    )
                    .unwrap()
            );
            let submit = start.elapsed().as_secs_f64() * 1000.;
            renderer
                .graphics
                .device
                .poll(wgpu::PollType::Wait {
                    submission_index: None,
                    timeout: Some(Duration::from_secs(10)),
                })
                .unwrap();
            if frame == 29 {
                *warm = json!({"mesh":renderer.scene.resources.gpu.static_resource_work,"texture":renderer.scene.resources.gpu.static_texture_work,"environment":&renderer.scene_pipeline.inventory().unwrap().counters["environmentWork"]});
            }
            if frame >= 30 {
                cpu.push(submit);
                preparation.push(prep);
                configuration.push(configure);
            }
        }
    }
    let mut reports = vec![];
    for (name, root, s, mut renderer, cpu, preparation, configuration, warm) in cases {
        let gpu = renderer.gpu_profile.as_ref().unwrap().finish(
            &renderer.graphics.device,
            &renderer.graphics.queue,
            Instant::now() + Duration::from_secs(10),
        );
        // There is no swapchain in this diagnostic; never label it window 60Hz.
        assert_eq!(gpu["status"], "INCOMPLETE");
        assert_eq!(gpu["reason"], "CAPACITY_OR_UNPRESENTED_SUBMISSION");
        let samples = gpu["samples"].as_array().unwrap();
        assert_eq!(samples.len(), 210);
        assert!(samples.iter().all(|s| {
            s["renderPassMs"]
                .as_f64()
                .is_some_and(|n| n.is_finite() && n >= 0.)
                && s["presentSubmitted"] == false
        }));
        let final_work =
            serde_json::to_value(renderer.scene.resources.gpu.static_resource_work).unwrap();
        for key in ["read_attempts", "decoded_models", "gpu_uploads"] {
            assert_eq!(warm["mesh"][key], final_work[key], "{name}:{key}");
        }
        assert!(
            final_work["cache_hits"].as_u64().unwrap()
                > warm["mesh"]["cache_hits"].as_u64().unwrap()
        );
        let texture_work =
            serde_json::to_value(&renderer.scene.resources.gpu.static_texture_work).unwrap();
        let environment_work = serde_json::to_value(
            &renderer.scene_pipeline.inventory().unwrap().counters["environmentWork"],
        )
        .unwrap();
        for key in ["read_attempts", "decoded_images", "gpu_uploads"] {
            assert_eq!(warm["texture"][key], texture_work[key], "{name}:{key}");
        }
        for key in ["bakes", "brdf_bakes", "dispatches"] {
            assert_eq!(
                warm["environment"][key], environment_work[key],
                "{name}:{key}"
            );
        }
        let frame_targets =
            crate::renderer_diagnostics::snapshot_with_frame_targets(&renderer, &[], 1, 1, None)
                .unwrap();
        let resident_before = renderer
            .scene
            .resources
            .static_asset_gpu_payload_bytes(true)
            .unwrap();
        renderer
            .configure_scene_output(Some(&json!({"payload":{}})))
            .unwrap();
        assert!(
            renderer
                .render(
                    &[],
                    snapshot_camera(&s, 1280, 720),
                    snapshot_scene3d(&s, 1280, 720).unwrap(),
                    &root,
                    None
                )
                .unwrap()
        );
        if session_retirement {
            assert_eq!(renderer.scene.mesh_instances.live_outputs(), 0);
            assert!(
                !renderer.scene.resources.gpu.mesh_cache.is_empty(),
                "versioned static cache remains reusable within the session"
            );
            assert!(
                renderer
                    .scene
                    .resources
                    .static_asset_gpu_payload_bytes(true)
                    .unwrap()
                    <= resident_before
            );
            renderer.scene.resources.clear_static();
        }
        assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
        assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
        assert!(
            !renderer
                .scene_pipeline
                .inventory()
                .unwrap()
                .textures
                .iter()
                .any(|t| t.role == "environment-diffuse" || t.role == "environment-specular")
        );
        reports.push(json!({"mode":name,"adapter":format!("{:?}",renderer.graphics.adapter_info),"cpuSubmitMs":cpu,"snapshotPreparationMs":preparation,"sceneConfigurationMs":configuration,"gpu":gpu,"resourceWork":final_work,"textureWork":texture_work,"environmentWork":environment_work,"frameTargets":frame_targets,"staticResourcesReused":true,"staticReleaseBoundary":if session_retirement {"session-retirement"}else{"empty-frame"},"staticResourcesReleased":true,"environmentReleasedOnRemoval":true}));
    }
    std::fs::write(out.join("paired-performance.json"),serde_json::to_vec_pretty(&json!({"status":"passed","runs":reports,"warmup":30,"samples":180,"resolution":[1280,720],"scope":"Alternating before/after captured scene CPU preparation/submit and GPU main-pass cost. GPU completion wait outside CPU timing. Not window presentation or stable60Hz qualification."})).unwrap()).unwrap();
}
