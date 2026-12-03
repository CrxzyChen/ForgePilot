//! Opt-in, bounded real-renderer tests. Artifacts are native frames, not reference art.
use crate::gpu_wgpu;
use crate::{
    Renderer,
    gpu_wgpu::drawing::CameraUniform,
    visual::snapshot::{snapshot_3d_clear, snapshot_render_items, snapshot_scene3d},
};
use ai_game_platform_drivers::graphics::Graphics;
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    time::{Duration, Instant},
};

#[test]
#[ignore = "requires local GPU and AIGAME_WATER_EVIDENCE prepared by check-water-material.ts"]
fn water_native_images_residency_and_cost() {
    let root =
        PathBuf::from(std::env::var("AIGAME_WATER_EVIDENCE").expect("prepared evidence directory"));
    let snapshots: Value =
        serde_json::from_slice(&std::fs::read(root.join("gpu-cases.json")).unwrap()).unwrap();
    let asset_root = PathBuf::from(snapshots["assetRoot"].as_str().unwrap());
    let mut reports = Vec::new();
    for case in snapshots["cases"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let snapshot: Value =
            serde_json::from_slice(&std::fs::read(case["snapshot"].as_str().unwrap()).unwrap())
                .unwrap();
        let items = snapshot_render_items(&snapshot).unwrap();
        let camera = CameraUniform {
            origin: [0.; 2],
            extent: [1280., 720.],
            basis: [1., 0., 0., 1.],
        };
        let mut scene = snapshot_scene3d(&snapshot, 1280, 720).unwrap();
        let mut renderer = pollster::block_on(Renderer::create(
            Graphics::offscreen_instance().unwrap(),
            None,
            true,
            1280,
            720,
            None,
            true,
        ))
        .unwrap();
        renderer.clear_color = snapshot_3d_clear(&snapshot);
        renderer.scene_pipeline.shadow.settings =
            crate::shadow::ShadowSettings::from_snapshot(&snapshot).unwrap();
        renderer.configure_scene_output(Some(&snapshot)).unwrap();
        let mut frame = |renderer: &mut Renderer, time: f32, path: Option<&std::path::Path>| {
            scene.ambient_and_intensity[2] = time;
            let deadline = Instant::now() + Duration::from_secs(30);
            while !renderer
                .render(&items, camera, scene, &asset_root, path)
                .unwrap()
            {
                assert!(Instant::now() < deadline, "resources did not become ready");
                std::thread::sleep(Duration::from_millis(1));
            }
        };
        for (suffix, time) in [("t0", 0.), ("t0-repeat", 0.), ("t1", 1.7)] {
            frame(
                &mut renderer,
                time,
                Some(&root.join(format!("{name}-{suffix}.png"))),
            );
        }
        if name == "shore-water" {
            let frames = root.join("motion-frames");
            std::fs::create_dir_all(&frames).unwrap();
            for i in 0..36 {
                frame(
                    &mut renderer,
                    i as f32 / 12.,
                    Some(&frames.join(format!("frame-{i:03}.png"))),
                );
            }
        }
        let a = image::open(root.join(format!("{name}-t0.png")))
            .unwrap()
            .into_rgba8();
        let b = image::open(root.join(format!("{name}-t0-repeat.png")))
            .unwrap()
            .into_rgba8();
        let c = image::open(root.join(format!("{name}-t1.png")))
            .unwrap()
            .into_rgba8();
        assert_eq!(
            a, b,
            "equal committed presentation time must repeat exactly"
        );
        let changed = a
            .pixels()
            .zip(c.pixels())
            .filter(|(a, b)| {
                a.0[..3]
                    .iter()
                    .zip(&b.0[..3])
                    .any(|(a, b)| a.abs_diff(*b) > 3)
            })
            .count();
        if case["animated"] == true {
            assert!(changed > 200, "water did not move: {changed} pixels");
        } else {
            assert_eq!(changed, 0, "static baseline changed");
        }
        // Warm render resources first. Samples do not capture or read back images.
        for i in 0..60 {
            frame(&mut renderer, i as f32 / 60., None);
        }
        let work = |r: &Renderer| json!({"reads":r.scene.resources.gpu.static_resource_work.read_attempts,"decodes":r.scene.resources.gpu.static_resource_work.decoded_models,"uploads":r.scene.resources.gpu.static_resource_work.gpu_uploads,"instances":r.scene.mesh_instances.work,"bytes":r.scene.static_gpu_payload_bytes().unwrap()});
        let before = work(&renderer);
        let measured = case["measure"].as_bool().unwrap_or(false);
        let samples = if measured { 300 } else { 12 };
        renderer.gpu_profile = renderer
            .graphics
            .device
            .features()
            .contains(wgpu::Features::TIMESTAMP_QUERY)
            .then(|| {
                crate::window_gpu_profile::WindowGpuProfile::new(&renderer.graphics.device, samples)
                    .unwrap()
            });
        let mut cpu = Vec::new();
        let origin = Instant::now();
        for i in 0..samples {
            let generation = renderer.graphics.device_generation;
            if let Some(profile) = &mut renderer.gpu_profile {
                profile.observe(json!({"id":format!("{name}:{i}"),"deviceGeneration":generation,"scopeEpoch":1,"tick":i}));
            }
            let started = Instant::now();
            frame(&mut renderer, 1. + i as f32 / 60., None);
            cpu.push(started.elapsed().as_secs_f64() * 1000.);
            let due = origin + Duration::from_secs_f64((i + 1) as f64 / 60.);
            if let Some(wait) = due.checked_duration_since(Instant::now()) {
                std::thread::sleep(wait);
            }
        }
        let after = work(&renderer);
        assert_eq!(
            before, after,
            "time must not rebuild or upload resident water/geometry"
        );
        let gpu = renderer.gpu_profile.as_ref().map(|p| {
            p.finish(
                &renderer.graphics.device,
                &renderer.graphics.queue,
                Instant::now() + Duration::from_secs(10),
            )
        });
        std::fs::write(
            root.join(format!("{name}-gpu-raw.json")),
            serde_json::to_vec_pretty(&gpu).unwrap(),
        )
        .unwrap();
        // Offscreen samples intentionally have no swapchain presentSubmitted receipt.
        if let Some(gpu) = &gpu {
            assert_eq!(gpu["version"], "player-gpu-frame-profile/4");
            assert!(
                gpu["scope"]
                    .as_str()
                    .unwrap()
                    .contains("First-to-last color-pass")
            );
            assert!(
                gpu["scope"]
                    .as_str()
                    .unwrap()
                    .contains("including intervening capture/compute/copy")
            );
            assert_eq!(gpu["queryPairs"], samples);
            assert!(
                gpu["samples"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|s| s["renderPassMs"].as_f64().is_some())
            );
        }
        let hardware = format!("{:?}", renderer.graphics.adapter_info);
        let targets_before=renderer.scene_pipeline.inventory().unwrap().auxiliary().next().is_some().then(||renderer.scene_pipeline.inventory().unwrap().auxiliary().map(|t|json!({"width":t.width(),"height":t.height(),"samples":t.sample_count()})).collect::<Vec<_>>());
        if targets_before.is_some() {
            assert_eq!(
                renderer
                    .scene_pipeline
                    .inventory()
                    .unwrap()
                    .auxiliary()
                    .next()
                    .unwrap()
                    .width(),
                640
            );
            renderer.resize(winit::dpi::PhysicalSize::new(800, 600));
            frame(&mut renderer, 2., None);
            assert_eq!(
                renderer
                    .scene_pipeline
                    .inventory()
                    .unwrap()
                    .auxiliary()
                    .next()
                    .unwrap()
                    .width(),
                400
            );
            assert_eq!(
                renderer
                    .scene_pipeline
                    .inventory()
                    .unwrap()
                    .auxiliary()
                    .next()
                    .unwrap()
                    .height(),
                300
            );
            // A feature disappears and returns in the same renderer. The main
            // pass must stop sampling retired attachments, then rebuild exactly.
            let before_path = root.join(format!("{name}-before-removal.png"));
            frame(&mut renderer, 2., Some(&before_path));
            assert!(
                renderer
                    .render(
                        &[],
                        camera,
                        snapshot_scene3d(&snapshot, 800, 600).unwrap(),
                        &asset_root,
                        None
                    )
                    .unwrap()
            );
            assert!(
                !renderer
                    .scene_pipeline
                    .inventory()
                    .unwrap()
                    .auxiliary()
                    .next()
                    .is_some()
            );
            assert_eq!(
                renderer
                    .scene_pipeline
                    .inventory()
                    .unwrap()
                    .auxiliary()
                    .count(),
                0
            );
            let after_path = root.join(format!("{name}-after-reentry.png"));
            frame(&mut renderer, 2., Some(&after_path));
            assert_eq!(
                image::open(&before_path).unwrap().into_rgba8(),
                image::open(&after_path).unwrap().into_rgba8()
            );
            // Equal resolution is not equal resource identity. Capture bindings
            // must refresh when their imported shadow texture is replaced.
            renderer.scene_pipeline.shadow.depth =
                gpu_wgpu::render_pipeline::shadow_depth::ShadowDepth::new(
                    &renderer.graphics.device,
                    &renderer.sprite_bind_group_layout,
                    renderer.scene_pipeline.shadow.depth.texture.width(),
                )
                .unwrap();
            let rebound_path = root.join(format!("{name}-shadow-rebound.png"));
            frame(&mut renderer, 2., Some(&rebound_path));
            assert_eq!(
                image::open(&after_path).unwrap().into_rgba8(),
                image::open(&rebound_path).unwrap().into_rgba8()
            );
        }
        renderer.release_presentation_resources();
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
        assert!(
            !renderer
                .scene_pipeline
                .inventory()
                .unwrap()
                .auxiliary()
                .next()
                .is_some(),
            "water captures retained after scene release"
        );
        reports.push(json!({"name":name,"changedPixels":changed,"residentBefore":before,"residentAfter":after,"releasedBytes":0,"captureTargets":targets_before,"cpuSubmitMs":cpu,"gpu":gpu,"hardware":hardware,"samples":samples}));
    }
    std::fs::write(root.join("gpu-tests.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","resolution":[1280,720],"scope":"Same native renderer offscreen. GPU scene span includes water captures and main pass; no physical input or present latency claim.","cases":reports})).unwrap()).unwrap();
}
