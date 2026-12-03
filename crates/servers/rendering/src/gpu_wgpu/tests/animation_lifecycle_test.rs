//! Frozen long lifecycle trace; runs only when explicitly selected by its runner.
use crate::{
    Renderer, visual::snapshot::snapshot_camera, visual::snapshot::snapshot_render_items,
    visual::snapshot::snapshot_scene3d,
};
use serde_json::{Value, json};
use std::{
    path::Path,
    time::{Duration, Instant},
};

fn phase(output: &Path, name: &str, cycle: usize, extra: Value) {
    let value = json!({"pid":std::process::id(), "phase":name, "cycle":cycle, "extra":extra});
    let temporary = output.join("phase-next.json");
    std::fs::write(&temporary, serde_json::to_vec(&value).unwrap()).unwrap();
    std::fs::rename(temporary, output.join("phase.json")).unwrap();
}
fn idle(renderer: &Renderer, seconds: u64) {
    let until = Instant::now() + Duration::from_secs(seconds);
    while Instant::now() < until {
        renderer.graphics.device.poll(wgpu::PollType::Poll).unwrap();
        std::thread::sleep(Duration::from_millis(25));
    }
}
fn changed_metadata(bytes: &[u8]) -> Vec<u8> {
    let mut changed = bytes.to_vec();
    let key = bytes
        .windows(11)
        .position(|v| v == b"\"generator\"")
        .unwrap();
    let colon = key + 11 + bytes[key + 11..].iter().position(|v| *v == b':').unwrap();
    let value = colon + 1 + bytes[colon + 1..].iter().position(|v| *v == b'"').unwrap() + 1;
    changed[value] = if changed[value] == b'X' { b'Y' } else { b'X' };
    // The changed resource remains a valid GLB; rejection must enforce content identity.
    gltf::binary::Glb::from_slice(&changed).unwrap();
    changed
}
fn render(
    renderer: &mut Renderer,
    snapshot: &Value,
    root: &Path,
    output: Option<&Path>,
) -> Result<bool, String> {
    renderer.render(
        &snapshot_render_items(snapshot)?,
        snapshot_camera(snapshot, 1280, 720),
        snapshot_scene3d(snapshot, 1280, 720)?,
        root,
        output,
    )
}
fn released(renderer: &Renderer) {
    assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
    assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
    assert!(
        renderer
            .scene
            .resources
            .gpu
            .animation_gpu
            .bindings
            .is_empty()
    );
    assert_eq!(
        renderer.scene.resources.content.animation_models.retained(),
        (0, 0, 0)
    );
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
        renderer.scene.animation_skinner.observation()["state"],
        "idle"
    );
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
}
#[test]
#[ignore = "explicit release GPU lifecycle: 100 cycles, five-second settles, 60-second memory windows"]
fn animation_lifecycle_frozen_trace() {
    let root = std::path::PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_FIXTURE").unwrap());
    let output = std::path::PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_OUTPUT").unwrap());
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(root.join("tick-30.json")).unwrap()).unwrap();
    assert_eq!(
        snapshot["payload"]["drawables"].as_array().unwrap().len(),
        8
    );
    let draw = &snapshot["payload"]["drawables"][0];
    let mesh_path = root.join(draw["asset"]["projectPath"].as_str().unwrap());
    let descriptor: Value = serde_json::from_slice(
        &std::fs::read(root.join(draw["animation"]["descriptorPath"].as_str().unwrap())).unwrap(),
    )
    .unwrap();
    let imported_path = root.join(descriptor["source"]["path"].as_str().unwrap());
    let mesh = std::fs::read(&mesh_path).unwrap();
    let imported = std::fs::read(&imported_path).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(1280, 720)).unwrap();
    phase(
        &output,
        "warmup",
        0,
        json!({"adapter":format!("{:?}",renderer.graphics.adapter_info)}),
    );
    assert!(
        renderer.graphics.adapter_info.name.contains("Iris"),
        "frozen lifecycle requires Iris Xe"
    );
    assert_eq!(
        renderer.graphics.adapter_info.backend,
        wgpu::Backend::Vulkan,
        "frozen lifecycle requires Vulkan"
    );
    let reference = output.join("reference.png");
    assert!(render(&mut renderer, &snapshot, &root, Some(&reference)).unwrap());
    let reference = image::open(reference).unwrap().to_rgba8();
    let warmup = Instant::now();
    while warmup.elapsed() < Duration::from_secs(10) {
        assert!(render(&mut renderer, &snapshot, &root, None).unwrap());
        renderer.release_presentation_resources();
        renderer
            .graphics
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .unwrap();
    }
    released(&renderer);
    phase(&output, "baseline", 0, json!({"staticGpuPayloadBytes":0}));
    idle(&renderer, 60);
    let mut records = Vec::new();
    for cycle in 1..=100 {
        phase(&output, "cycle", cycle, json!({}));
        let work = (
            renderer.scene.resources.content.animation_sources.parses,
            renderer.scene.resources.content.animation_models.decodes,
            renderer.scene.resources.gpu.animation_gpu.uploads,
        );
        assert!(render(&mut renderer, &snapshot, &root, None).unwrap());
        assert_eq!(
            (
                renderer.scene.resources.content.animation_sources.parses - work.0,
                renderer.scene.resources.content.animation_models.decodes - work.1,
                renderer.scene.resources.gpu.animation_gpu.uploads - work.2
            ),
            (1, 4, 4)
        );
        let warmed = (
            renderer.scene.resources.content.animation_sources.parses,
            renderer.scene.resources.content.animation_models.decodes,
            renderer.scene.resources.gpu.animation_gpu.uploads,
        );
        assert!(render(&mut renderer, &snapshot, &root, None).unwrap());
        assert_eq!(
            (
                renderer.scene.resources.content.animation_sources.parses,
                renderer.scene.resources.content.animation_models.decodes,
                renderer.scene.resources.gpu.animation_gpu.uploads
            ),
            warmed
        );
        let source_owners = renderer
            .scene
            .resources
            .content
            .animation_sources
            .weak_owners();
        let model_owners = renderer
            .scene
            .resources
            .content
            .animation_models
            .weak_owners();
        let gpu_owners: Vec<_> = renderer
            .scene
            .resources
            .gpu
            .animation_gpu
            .bindings
            .values()
            .map(|b| std::sync::Arc::downgrade(&b.static_allocation))
            .collect();
        let static_bytes = renderer.scene.static_gpu_payload_bytes().unwrap();
        let rejected = output.join(format!("rejected-{cycle}.png"));
        for (path, bytes) in [(&mesh_path, &mesh), (&imported_path, &imported)] {
            std::fs::write(path, changed_metadata(bytes)).unwrap();
            let outcome = render(&mut renderer, &snapshot, &root, Some(&rejected));
            std::fs::write(path, bytes).unwrap();
            assert!(outcome.is_err());
            assert!(!rejected.exists(), "rejected resource published an image");
        }
        let missing = mesh_path.with_extension("missing");
        std::fs::rename(&mesh_path, &missing).unwrap();
        let outcome = render(&mut renderer, &snapshot, &root, Some(&rejected));
        std::fs::rename(missing, &mesh_path).unwrap();
        assert!(outcome.is_err());
        assert!(!rejected.exists());
        std::fs::write(root.join("unrelated.txt"), format!("cycle:{cycle}")).unwrap();
        let restored = output.join("restored.png");
        assert!(render(&mut renderer, &snapshot, &root, Some(&restored)).unwrap());
        assert_eq!(image::open(&restored).unwrap().to_rgba8(), reference);
        std::fs::remove_file(root.join("unrelated.txt")).unwrap();
        renderer.release_presentation_resources();
        renderer
            .graphics
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .unwrap();
        released(&renderer);
        assert!(source_owners.iter().all(|owner| owner.upgrade().is_none()));
        assert!(model_owners.iter().all(|owner| owner.upgrade().is_none()));
        assert!(gpu_owners.iter().all(|owner| owner.upgrade().is_none()));
        records.push(
            json!({"cycle":cycle,"staticGpuPayloadBytesWhileLoaded":static_bytes,
            "coldParses":1,"coldDecodes":4,"coldStaticUploads":4,"warmAdditionalWork":0,
            "rejectedMutations":3,"pixelDifference":0,"releasedOwners":0,"releasedCounters":0}),
        );
        phase(&output, "settle", cycle, json!({"staticGpuPayloadBytes":0}));
        idle(&renderer, 5);
    }
    phase(&output, "final", 100, json!({"staticGpuPayloadBytes":0}));
    idle(&renderer, 60);
    std::fs::write(
        output.join("lifecycle.json"),
        serde_json::to_vec_pretty(&json!({
            "result":"PASS", "cycles":records, "adapter":format!("{:?}",renderer.graphics.adapter_info),
            "fullPerformanceQualification":"NOT_RUN"
        }))
        .unwrap(),
    )
    .unwrap();
    phase(&output, "complete", 100, json!({}));
}
