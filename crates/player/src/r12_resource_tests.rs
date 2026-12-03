//! Explicit real-GPU fixture gate, separate from ordinary device-independent tests.
use super::*;
use crate::package::PlayerPackage;
use crate::projection::draw::RenderItem;
use crate::projection::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use std::sync::mpsc::{self, Receiver};

fn install_lanes(renderer: &mut Renderer) -> Receiver<()> {
    let (sent, ready) = mpsc::channel();
    let mut meshes = crate::content::ReadLane::default();
    let wake = Arc::new(move || {
        let _ = sent.send(());
    });
    meshes.wake = Some(wake.clone());
    let mut textures = crate::content::ReadLane::default();
    textures.wake = Some(wake);
    renderer.inspect_scene_mut().resources.content.mesh_reads = Some(meshes);
    renderer.inspect_scene_mut().resources.content.texture_reads = Some(textures);
    ready
}
fn render_ready(
    renderer: &mut Renderer,
    value: &Value,
    root: &Path,
    ready: &Receiver<()>,
    capture: Option<&Path>,
) -> f64 {
    let items = snapshot_render_items(value).unwrap();
    assert_eq!(
        items
            .iter()
            .filter(|i| matches!(i, RenderItem::Mesh3D(_)))
            .count(),
        1024
    );
    let start = Instant::now();
    loop {
        if renderer
            .render(
                &items,
                snapshot_camera(value, 1280, 720),
                snapshot_scene3d(value, 1280, 720).unwrap(),
                root,
                capture,
            )
            .unwrap()
        {
            break;
        }
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "R12 cold-ready budget"
        );
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
    }
    start.elapsed().as_secs_f64() * 1000.
}
fn work(renderer: &Renderer) -> [u64; 6] {
    [
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .read_attempts,
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .decoded_models,
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_texture_work
            .read_attempts,
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_texture_work
            .decoded_images,
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_texture_work
            .gpu_uploads,
    ]
}
fn rss() -> u64 {
    assert_eq!(
        std::env::consts::OS,
        "windows",
        "R12 reference memory profile is Windows; do not fabricate another profile"
    );
    let output = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!("(Get-Process -Id {}).WorkingSet64", std::process::id()),
        ])
        .output()
        .unwrap();
    assert!(output.status.success());
    String::from_utf8(output.stdout)
        .unwrap()
        .trim()
        .parse()
        .unwrap()
}

#[test]
#[ignore = "requires the R12 1024-object exported fixture and actual GPU; set AIGAME_R12_RESOURCE_PACKAGE"]
fn shared_catalog_hot_ticks_release_cycles_and_device_generations() {
    let package_path = PathBuf::from(
        std::env::var_os("AIGAME_R12_RESOURCE_PACKAGE").expect("R12 fixture package"),
    );
    let root = package_path.parent().unwrap();
    let package: PlayerPackage = serde_json::from_slice(&fs::read(&package_path).unwrap()).unwrap();
    let program = package.runtime.native.as_ref().unwrap();
    assert_eq!(program["version"], "native-player/9");
    assert_eq!(package.scene["objects"].as_array().unwrap().len(), 1024);
    let counts = native_resource_validation::validate(program, root).unwrap();
    assert_eq!((counts.meshes, counts.images), (4, 8));
    let mut player = crate::ExecutionOwner::open(program, &package.scene).unwrap();
    let value = player.visual.snapshot(player.source());
    let mut renderer = pollster::block_on(Renderer::offscreen(1280, 720)).unwrap();
    let mut ready = install_lanes(&mut renderer);
    let capture = root.join("r12-cold.png");
    let cold_ms = render_ready(&mut renderer, &value, root, &ready, Some(&capture));
    assert!(cold_ms <= 5000.);
    assert_eq!(
        (
            renderer.inspect_scene().resources.gpu.mesh_cache.len(),
            renderer.inspect_scene().resources.gpu.texture_cache.len()
        ),
        (4, 8)
    );
    assert_eq!(work(&renderer), [4, 4, 4, 8, 8, 8]);
    let resident = renderer.inspect_scene().static_gpu_payload_bytes().unwrap();
    assert!(resident > 0 && resident <= 402653184);
    for _ in 0..120 {
        player.step(&[]).unwrap();
        render_ready(
            &mut renderer,
            &player.visual.snapshot(player.source()),
            root,
            &ready,
            None,
        );
    }
    let warm_rss = rss();
    let warm_work = work(&renderer);
    let mut raw_ticks = Vec::new();
    for tick in 0..600 {
        let inputs = if tick % 5 == 0 {
            vec![json!({"action":"fixture:action","value":(tick/5)%2})]
        } else {
            vec![]
        };
        let start = Instant::now();
        player.step(&inputs).unwrap();
        let render_ms = render_ready(
            &mut renderer,
            &player.visual.snapshot(player.source()),
            root,
            &ready,
            None,
        );
        raw_ticks.push(json!({"tick":tick,"combinedTickRenderMs":start.elapsed().as_secs_f64()*1000.,"renderHandlerMs":render_ms}));
        assert_eq!(
            work(&renderer),
            warm_work,
            "unchanged resource must not read/decode/upload"
        );
    }
    let hot_rss = rss();
    assert!(
        hot_rss.saturating_sub(warm_rss) <= 16 * 1024 * 1024,
        "warm RSS growth"
    );
    assert!(hot_rss <= 1024 * 1024 * 1024, "Player peak endpoint RSS");
    let mut cycles = Vec::new();
    for cycle in 0..30 {
        let before = work(&renderer);
        renderer
            .render(
                &[],
                snapshot_camera(&value, 1280, 720),
                snapshot_scene3d(&value, 1280, 720).unwrap(),
                root,
                None,
            )
            .unwrap();
        assert_eq!(
            renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
            0
        );
        assert!(
            renderer.inspect_scene().resources.gpu.mesh_cache.is_empty()
                && renderer
                    .inspect_scene()
                    .resources
                    .gpu
                    .texture_cache
                    .is_empty()
        );
        let ms = render_ready(&mut renderer, &value, root, &ready, None);
        let after = work(&renderer);
        assert_eq!(
            std::array::from_fn::<_, 6, _>(|i| after[i] - before[i]),
            [4, 4, 4, 8, 8, 8]
        );
        cycles.push(json!({"cycle":cycle,"readyMs":ms,"workBefore":before,"workAfter":after,"releasedGpuPayloadBytes":0}));
    }
    let cycle_rss = rss();
    assert!(
        cycle_rss.saturating_sub(hot_rss) <= 32 * 1024 * 1024,
        "post-cycle RSS growth"
    );
    // Project switch drops all project-owned bindings and pending CPU requests.
    renderer.release_presentation_resources();
    assert_eq!(
        renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
        0
    );
    let mut recovery = device_recovery::Recovery::default();
    let mut generations = Vec::new();
    for generation in 1..=4 {
        assert_eq!(renderer.inspect_graphics().device_generation, generation);
        render_ready(&mut renderer, &value, root, &ready, None);
        assert_eq!(
            (
                renderer.inspect_scene().resources.gpu.mesh_cache.len(),
                renderer.inspect_scene().resources.gpu.texture_cache.len()
            ),
            (4, 8)
        );
        generations.push(json!({"generation":generation,"work":work(&renderer),"gpuPayloadBytes":renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),"adapter":format!("{:?}",renderer.inspect_graphics().adapter_info)}));
        if generation == 4 {
            break;
        }
        renderer
            .inspect_graphics()
            .health
            .destroy(&renderer.inspect_graphics().device);
        assert_eq!(
            renderer
                .render(
                    &[],
                    snapshot_camera(&value, 1280, 720),
                    snapshot_scene3d(&value, 1280, 720).unwrap(),
                    root,
                    None
                )
                .unwrap_err(),
            "RENDER_DEVICE_LOST"
        );
        recovery.begin(renderer).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        renderer = loop {
            if let Some(next) = recovery.poll().unwrap() {
                break next;
            }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(1));
        };
        assert!(
            renderer.inspect_scene().resources.gpu.mesh_cache.is_empty()
                && renderer
                    .inspect_scene()
                    .resources
                    .gpu
                    .texture_cache
                    .is_empty()
        );
        ready = install_lanes(&mut renderer);
        assert_eq!(work(&renderer), [0; 6]);
    }
    renderer.release_presentation_resources();
    assert_eq!(
        renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
        0
    );
    fs::write(root.join("r12-gpu-result.json"),serde_json::to_vec_pretty(&json!({
        "status":"PASS","scope":"ACTUAL_OFFSCREEN_GPU_WITH_ORDINARY_ASYNC_CPU_LANES_AND_NATIVE_TICKS",
        "windowPerformance":"NOT_RUN","physicalDeviceLoss":"NOT_RUN","loss":"explicit device.destroy on actual GPU",
        "objects":1024,"sharedMeshes":4,"sharedImages":8,"coldReadyMs":cold_ms,"warmWork":warm_work,
        "warmRssBytes":warm_rss,"hotRssBytes":hot_rss,"cycleRssBytes":cycle_rss,"residentGpuPayloadBytes":resident,
        "ticks":raw_ticks,"cycles":cycles,"generations":generations,"lastReferenceGpuPayloadBytes":0
    })).unwrap()).unwrap();
}
