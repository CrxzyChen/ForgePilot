//! Actual native resource admission, shader execution and cache lifecycle.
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
#[ignore = "requires GPU and fixtures from scripts/check-material-graph.ts"]
fn material_graph_native_pixels_cache_failures_and_lifecycle() {
    let root =
        PathBuf::from(std::env::var("AIGAME_GRAPH_EVIDENCE").expect("graph fixture directory"));
    verify_graph(root);
}

#[test]
#[ignore = "requires GPU and fixtures from scripts/check-landscape-surfaces.ts"]
fn layered_material_native_pixels_cache_failures_and_lifecycle() {
    let root =
        PathBuf::from(std::env::var("AIGAME_LAYER_EVIDENCE").expect("layer fixture directory"));
    verify_graph(root);
}

fn verify_graph(root: PathBuf) {
    let read = |name: &str| -> Value {
        serde_json::from_slice(&std::fs::read(root.join(name)).unwrap()).unwrap()
    };
    let graph = read("graph.json");
    let program = crate::material::graph::compile(&graph).unwrap();
    let mut reversed = graph.clone();
    reversed["nodes"].as_array_mut().unwrap().reverse();
    assert_eq!(
        program.hash,
        crate::material::graph::compile(&reversed).unwrap().hash
    );
    let invalid = read("invalid-graphs.json");
    for case in invalid.as_array().unwrap() {
        assert!(
            crate::material::graph::compile(&case["graph"]).is_err(),
            "accepted {}",
            case["name"]
        );
    }
    let bytes = std::fs::read(root.join("graph.glb")).unwrap();
    let decoded = crate::static_glb::decode(&bytes).unwrap();
    assert_eq!(decoded.parts[0].graph.as_ref().unwrap().hash, program.hash);
    // Test hostile published assets, independently of the TS authoring checks.
    let json_len = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    let document: Value = serde_json::from_slice(&bytes[20..20 + json_len]).unwrap();
    let encode = |doc: &Value| {
        let mut json = serde_json::to_vec(doc).unwrap();
        while json.len() % 4 != 0 {
            json.push(b' ');
        }
        let tail = &bytes[20 + json_len..];
        let mut out = bytes[..12].to_vec();
        out[8..12].copy_from_slice(&((20 + json.len() + tail.len()) as u32).to_le_bytes());
        out.extend_from_slice(&(json.len() as u32).to_le_bytes());
        out.extend_from_slice(b"JSON");
        out.extend(json);
        out.extend(tail);
        out
    };
    for case in invalid.as_array().unwrap() {
        let mut d = document.clone();
        d["materials"][0]["extras"]["forgepilotMaterialGraph"] = case["graph"].clone();
        assert!(
            crate::static_glb::decode(&encode(&d)).is_err(),
            "GLB accepted {}",
            case["name"]
        );
    }
    let mut d = document.clone();
    d["materials"][0]["alphaMode"] = json!("BLEND");
    assert!(crate::static_glb::decode(&encode(&d)).is_err());
    let mut d = document.clone();
    d["materials"][0]["extras"]["forgepilotOutline"] =
        json!({"version":1,"width":0.,"color":[0.,0.,0.]});
    assert!(crate::static_glb::decode(&encode(&d)).is_err());
    let mut d = document.clone();
    d.as_object_mut().unwrap().remove("extensionsRequired");
    assert!(
        crate::static_glb::decode(&encode(&d))
            .unwrap_err()
            .contains("MATERIAL_GRAPH_CAPABILITY_REQUIRED")
    );
    let snapshot = read("snapshot.json");
    let items = snapshot_render_items(&snapshot).unwrap();
    let revised = snapshot_render_items(&read("revised-snapshot.json")).unwrap();
    let plain = snapshot_render_items(&read("plain-snapshot.json")).unwrap();
    let camera = CameraUniform {
        origin: [0.; 2],
        extent: [1280., 720.],
        basis: [1., 0., 0., 1.],
    };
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
    let frame = |r: &mut Renderer, items: &[_], time: f32, path: Option<&std::path::Path>| {
        let mut scene =
            snapshot_scene3d(&snapshot, r.graphics.config.width, r.graphics.config.height).unwrap();
        scene.ambient_and_intensity[2] = time;
        let deadline = Instant::now() + Duration::from_secs(30);
        while !r.render(items, camera, scene, &root, path).unwrap() {
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(1));
        }
    };
    for (name, time) in [("t0", 0.), ("repeat", 0.), ("t1", 1.7)] {
        frame(
            &mut renderer,
            &items,
            time,
            Some(&root.join(format!("{name}.png"))),
        );
    }
    let image = |name: &str| image::open(root.join(name)).unwrap().into_rgba8();
    assert_eq!(image("t0.png"), image("repeat.png"));
    let changed = image("t0.png")
        .pixels()
        .zip(image("t1.png").pixels())
        .filter(|(a, b)| {
            a.0[..3]
                .iter()
                .zip(&b.0[..3])
                .any(|(a, b)| a.abs_diff(*b) > 3)
        })
        .count();
    assert!(
        changed > 10000,
        "graph had no substantial visible time response: {changed}"
    );
    let work = |r: &Renderer| json!({"graphs":r.scene_pipeline.graph_work(),"reads":r.scene.resources.gpu.static_resource_work.read_attempts,"decodes":r.scene.resources.gpu.static_resource_work.decoded_models,"uploads":r.scene.resources.gpu.static_resource_work.gpu_uploads,"bytes":r.scene.static_gpu_payload_bytes().unwrap()});
    let before = work(&renderer);
    assert_eq!(renderer.scene_pipeline.graph_work(), (1, 1));
    let mut cpu = Vec::new();
    for i in 0..180 {
        let start = Instant::now();
        frame(&mut renderer, &items, i as f32 / 60., None);
        cpu.push(start.elapsed().as_secs_f64() * 1000.);
    }
    assert_eq!(
        before,
        work(&renderer),
        "warm graph caused resource work or compilation"
    );
    frame(&mut renderer, &revised, 0., Some(&root.join("revised.png")));
    assert_eq!(renderer.scene_pipeline.graph_work(), (1, 2));
    assert_ne!(image("t0.png"), image("revised.png"));
    frame(&mut renderer, &plain, 0., Some(&root.join("plain.png")));
    assert_eq!(renderer.scene_pipeline.graph_work(), (0, 2));
    frame(&mut renderer, &items, 0., Some(&root.join("reentry.png")));
    assert_eq!(renderer.scene_pipeline.graph_work(), (1, 3));
    assert_eq!(image("t0.png"), image("reentry.png"));
    renderer.resize(winit::dpi::PhysicalSize::new(800, 600));
    frame(&mut renderer, &items, 0., None);
    assert_eq!(renderer.scene_pipeline.graph_work(), (1, 3));
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene_pipeline.graph_work(), (0, 3));
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    let hardware = format!("{:?}", renderer.graphics.adapter_info);
    renderer.graphics.device.destroy();
    drop(renderer);
    let mut rebuilt = pollster::block_on(Renderer::create(
        Graphics::offscreen_instance().unwrap(),
        None,
        true,
        1280,
        720,
        None,
        true,
    ))
    .unwrap();
    rebuilt.clear_color = snapshot_3d_clear(&snapshot);
    frame(&mut rebuilt, &items, 0., Some(&root.join("rebuilt.png")));
    assert_eq!(rebuilt.scene_pipeline.graph_work(), (1, 1));
    assert_eq!(image("t0.png"), image("rebuilt.png"));
    rebuilt.release_presentation_resources();
    std::fs::write(root.join("gpu-tests.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","invalidGraphCases":invalid.as_array().unwrap().len(),"changedPixels":changed,"warmBefore":before,"cpuSubmitMs":cpu,"hardware":hardware,"releasedBytes":0,"scope":"Native offscreen render, explicit device destruction/reconstruction; no physical input or swapchain latency claim."})).unwrap()).unwrap();
}
