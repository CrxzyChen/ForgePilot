//! Actual production render/shadow passes on an offscreen target; window delivery
//! and actual present submission are checked separately by the native probe.
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use crate::*;
use std::sync::mpsc;

#[test]
#[ignore = "requires local GPU; verifies actual shadow filter coverage"]
fn native_shadow_subtexel_pcf_filter() {
    let root = std::env::temp_dir().join(format!(
        "forgepilot-shadow-filter-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&root).unwrap();
    let snapshot = json!({"payload":{
        "cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,4],"rotation":[0,0,0,1]},"projection":"orthographic","orthographicHeight":3,"near":0.1,"far":10}],
        "drawables":[
            {"id":"render:receiver","space":"3d","primitive":"mesh3d","visible":true,"tint":[0.7,0.6,0.5,1],"transform3d":{"position":[0,0,-0.2],"rotation":[0,0,0,1],"scale":[2.5,2.5,0.1]}},
            {"id":"render:caster","space":"3d","primitive":"mesh3d","visible":true,"tint":[0.7,0.6,0.5,1],"transform3d":{"position":[-0.4,0,0.6],"rotation":[0,0,0,1],"scale":[0.4,0.8,0.2]}}
        ],
        "lights":[{"id":"light:key","kind":"directional","direction":[1,0,-1],"color":[1,1,1,1],"intensity":1,"ambientIntensity":0.22}]
    }});
    let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
    renderer.scene_pipeline.shadow.settings = Some(crate::shadow::ShadowSettings {
        version: 1,
        center: [0.; 3],
        radius: 49.85244140625,
        resolution: 1024,
        bias: 0.001,
    });
    let path = root.join("filter.png");
    assert!(
        renderer
            .render(
                &snapshot_render_items(&snapshot).unwrap(),
                snapshot_camera(&snapshot, 256, 256),
                snapshot_scene3d(&snapshot, 256, 256).unwrap(),
                &root,
                Some(&path)
            )
            .unwrap()
    );
    let image = image::open(&path).unwrap().into_rgba8();
    // A flat receiver separates filtering from normals, textures and geometry
    // edges. Nearest PCF yields only a few abrupt plateaus in this penumbra.
    let row: Vec<u8> = (125..200).map(|x| image.get_pixel(x, 128)[0]).collect();
    let levels = row
        .iter()
        .copied()
        .collect::<std::collections::BTreeSet<_>>()
        .len();
    let max_step = row
        .windows(2)
        .map(|pair| pair[0].abs_diff(pair[1]))
        .max()
        .unwrap();
    assert!(
        levels >= 24,
        "subtexel coverage collapsed into {levels} plateaus"
    );
    assert!(max_step <= 8, "filter has a {max_step}-level discontinuity");
    assert!(
        image.get_pixel(215, 128)[0] > image.get_pixel(158, 128)[0] + 60,
        "filter removed the cast shadow"
    );
    println!(
        "native shadow filter evidence: {}; levels={levels}, maxStep={max_step}",
        root.display()
    );
}

fn request() -> (
    renderer_diagnostics::Request,
    std::thread::JoinHandle<Result<Value, String>>,
) {
    let (send, receive) = mpsc::sync_channel(1);
    let handle = std::thread::spawn(move || {
        renderer_diagnostics::Port::default().request(|request| send.send(request).map_err(|_| ()))
    });
    (
        receive
            .recv_timeout(std::time::Duration::from_secs(1))
            .unwrap(),
        handle,
    )
}

#[test]
#[ignore = "requires actual timestamp-query GPU; run explicitly with --include-ignored"]
fn actual_shadow_and_main_passes_absence_and_cancelled_readback() {
    let mut renderer = pollster::block_on(Renderer::create(
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle()),
        None,
        true,
        128,
        128,
        None,
        true,
    ))
    .unwrap();
    let snapshot = json!({"payload":{
        "cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,5],"rotation":[0,0,0,1]},"near":0.1,"far":100,"verticalFovRadians":1.0}],
        "drawables":[{"id":"render:cube","space":"3d","primitive":"mesh3d","tint":[1,1,1,1],"roughness":0.7,
            "transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[2,2,2]}}],
        "lights":[{"id":"light:key","kind":"directional","direction":[0,0,-1],"intensity":1,"ambientIntensity":0.2,"color":[1,1,1,1]}]
    }});
    let items = snapshot_render_items(&snapshot).unwrap();
    for shadow in [true, false] {
        renderer.scene_pipeline.shadow.settings = shadow.then_some(crate::shadow::ShadowSettings {
            version: 1,
            center: [0.; 3],
            radius: 5.,
            resolution: 256,
            bias: 0.002,
        });
        renderer.configure_scene_output(Some(&snapshot)).unwrap();
        let (request, handle) = request();
        renderer.gpu_sample = renderer_gpu_diagnostics::Sample::arm_with_shadow(
            &renderer.graphics.device,
            &renderer.graphics.queue,
            request,
            json!({"frame":7}),
        );
        assert!(renderer.gpu_sample.is_some());
        assert!(
            renderer
                .render(
                    &items,
                    snapshot_camera(&snapshot, 128, 128),
                    snapshot_scene3d(&snapshot, 128, 128).unwrap(),
                    Path::new("."),
                    None
                )
                .unwrap()
        );
        // Offscreen tests acknowledge their submission explicitly. This is not
        // presented-window evidence, which the separate live probe must supply.
        renderer.gpu_sample.as_mut().unwrap().presented();
        assert!(
            renderer
                .gpu_sample
                .as_ref()
                .unwrap()
                .shadow_writes()
                .is_none()
        );
        let deadline = Instant::now() + std::time::Duration::from_secs(1);
        while renderer.gpu_sample.is_some() && Instant::now() < deadline {
            renderer.graphics.device.poll(wgpu::PollType::Poll).unwrap();
            renderer_gpu_diagnostics::Sample::poll(&mut renderer.gpu_sample);
            std::thread::yield_now();
        }
        assert!(renderer.gpu_sample.is_none());
        let value = handle.join().unwrap().unwrap();
        assert_eq!(value["format"], "native-player-gpu-observation/2");
        assert_eq!(value["frame"], 7);
        let pass = &value["shadowRenderPass"];
        if shadow {
            assert_eq!(pass["status"], "MEASURED");
            let start: u64 = pass["rawStart"].as_str().unwrap().parse().unwrap();
            let end: u64 = pass["rawEnd"].as_str().unwrap().parse().unwrap();
            assert!(end >= start);
            assert_eq!(
                pass["durationMs"].as_f64().unwrap(),
                (end - start) as f64 * value["timestampPeriodNs"].as_f64().unwrap() / 1_000_000.
            );
            let main_start: u64 = value["rawStart"].as_str().unwrap().parse().unwrap();
            assert!(
                main_start >= end,
                "shadow precedes main in the same command encoder"
            );
        } else {
            assert_eq!(
                *pass,
                json!({"status":"NOT_EXECUTED","rawStart":null,"rawEnd":null,"durationMs":null})
            );
        }
    }
    for mapping in [false, true] {
        let (request, handle) = request();
        let mut sample = renderer_gpu_diagnostics::Sample::arm_with_shadow(
            &renderer.graphics.device,
            &renderer.graphics.queue,
            request,
            json!({}),
        );
        if mapping {
            sample.as_mut().unwrap().submitted();
        }
        assert_eq!(
            handle.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_RENDERER_TIMEOUT"
        );
        renderer_gpu_diagnostics::Sample::poll(&mut sample);
        assert!(sample.is_none());
        renderer.graphics.device.poll(wgpu::PollType::Poll).unwrap();
    }
    let (request, handle) = request();
    let mut sample = renderer_gpu_diagnostics::Sample::arm_with_shadow(
        &renderer.graphics.device,
        &renderer.graphics.queue,
        request,
        json!({}),
    );
    renderer.graphics.device.destroy();
    // The composed feature owner must retire without creating bind groups or
    // writing buffers on the destroyed device. This is explicit teardown, not
    // a claim of automatic hardware recovery.
    renderer
        .scene_pipeline
        .retire(&renderer.graphics.queue, false);
    assert!(renderer.scene_pipeline.shadow.settings.is_none());
    assert!(
        !renderer
            .scene_pipeline
            .inventory()
            .unwrap()
            .auxiliary()
            .next()
            .is_some()
    );
    renderer_gpu_diagnostics::Sample::fail(&mut sample, "PLAYER_CONTROL_GPU_DEVICE_LOST");
    assert!(sample.is_none());
    assert_eq!(
        handle.join().unwrap().unwrap_err(),
        "PLAYER_CONTROL_GPU_DEVICE_LOST"
    );
}
