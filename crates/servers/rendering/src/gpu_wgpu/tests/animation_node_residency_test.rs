use crate::{
    Renderer, visual::snapshot::snapshot_camera, visual::snapshot::snapshot_render_items,
    visual::snapshot::snapshot_scene3d,
};
use serde_json::{Value, json};
use std::{path::Path, sync::Arc};

fn render(
    renderer: &mut Renderer,
    snapshot: &Value,
    root: &Path,
    output: &Path,
) -> Result<bool, String> {
    renderer.render(
        &snapshot_render_items(snapshot)?,
        snapshot_camera(snapshot, 1280, 720),
        snapshot_scene3d(snapshot, 1280, 720)?,
        root,
        Some(output),
    )
}
fn centers(renderer: &Renderer) -> Value {
    json!(
        renderer
            .scene
            .resources
            .gpu
            .mesh_cache
            .iter()
            .map(|(key, mesh)| (
                key.clone(),
                mesh.parts.iter().map(|p| p.sort_center).collect::<Vec<_>>()
            ))
            .collect::<std::collections::BTreeMap<_, _>>()
    )
}
// JSON's f64 reader may round the printed f32 value by one f64 ULP.
// Compare the actual renderer's f32 bits, without introducing a tolerance.
fn center_bits(value: &Value) -> Value {
    match value {
        Value::Number(number) => json!((number.as_f64().unwrap() as f32).to_bits()),
        Value::Array(values) => Value::Array(values.iter().map(center_bits).collect()),
        Value::Object(values) => Value::Object(
            values
                .iter()
                .map(|(k, v)| (k.clone(), center_bits(v)))
                .collect(),
        ),
        _ => panic!("Invalid sort center evidence"),
    }
}
#[test]
#[ignore = "requires copied neutral node fixtures and actual GPU"]
fn node_residency_pixels_work_and_validation() {
    let output = std::path::PathBuf::from(std::env::var("AIGAME_NODE_RESIDENCY_OUTPUT").unwrap());
    let cases: Value =
        serde_json::from_slice(&std::fs::read(output.join("cases.json")).unwrap()).unwrap();
    let baseline = std::env::var("AIGAME_NODE_RESIDENCY_BASELINE")
        .ok()
        .map(std::path::PathBuf::from);
    let previous: Option<Value> = baseline
        .as_ref()
        .map(|p| serde_json::from_slice(&std::fs::read(p.join("node.json")).unwrap()).unwrap());
    let mut records = Vec::new();
    for (index, case) in cases.as_array().unwrap().iter().enumerate() {
        let root = Path::new(case["root"].as_str().unwrap());
        let snapshot = &case["snapshot"];
        let mut renderer = pollster::block_on(Renderer::offscreen(1280, 720)).unwrap();
        let capture = output.join(format!("case-{index}.png"));
        assert!(render(&mut renderer, snapshot, root, &capture).unwrap());
        let expected = image::open(&capture).unwrap().to_rgba8();
        let sort_centers = centers(&renderer);
        if let Some(baseline) = &baseline {
            assert_eq!(
                expected,
                image::open(baseline.join(format!("case-{index}.png")))
                    .unwrap()
                    .to_rgba8()
            );
            assert_eq!(
                center_bits(&sort_centers),
                center_bits(&previous.as_ref().unwrap()[index]["centers"])
            );
            for _ in 0..2 {
                assert!(render(&mut renderer, snapshot, root, &capture).unwrap());
            }
            assert_eq!(image::open(&capture).unwrap().to_rgba8(), expected);
            assert_eq!(
                (
                    renderer.scene.resources.content.animation_sources.parses,
                    renderer.scene.resources.content.animation_models.decodes,
                    renderer.scene.resources.gpu.animation_gpu.uploads
                ),
                (1, 1, 1)
            );
            assert_eq!(renderer.scene.resources.gpu.animation_gpu.bindings.len(), 1);
            let prototype = renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .values()
                .next()
                .unwrap();
            assert!(prototype.parts.iter().all(|p| p.animated_bounds.is_none()));
            let draws: Vec<_> = renderer.scene.resources.gpu.mesh_cache.values().collect();
            assert_eq!(draws.len(), 2);
            assert!(
                draws
                    .iter()
                    .all(|d| Arc::ptr_eq(&d.static_allocation, &prototype.static_allocation))
            );
            for (first, second) in draws[0].parts.iter().zip(&draws[1].parts) {
                if first.animated_bounds.is_some() {
                    assert_ne!(first.geometry.buffer, second.geometry.buffer);
                } else {
                    assert_eq!(first.geometry.buffer, second.geometry.buffer);
                }
            }
            assert!(
                draws
                    .iter()
                    .all(|d| d.parts.iter().any(|p| p.animated_bounds.is_some()))
            );
            assert_eq!(
                renderer.scene.static_gpu_payload_bytes().unwrap(),
                prototype.gpu_bytes
            );
            // Warm hits still validate every draw and protected publication.
            let mut invalid = snapshot.clone();
            invalid["payload"]["drawables"][1]["animation"]["meshBindingId"] =
                "mesh-binding:missing".into();
            let rejected = output.join(format!("rejected-{index}.png"));
            assert!(render(&mut renderer, &invalid, root, &rejected).is_err());
            assert!(!rejected.exists());
            let mesh = root.join(
                snapshot["payload"]["drawables"][0]["asset"]["projectPath"]
                    .as_str()
                    .unwrap(),
            );
            let bytes = std::fs::read(&mesh).unwrap();
            let mut changed = bytes.clone();
            changed[0] ^= 1;
            std::fs::write(&mesh, &changed).unwrap();
            let result = render(&mut renderer, snapshot, root, &rejected);
            std::fs::write(&mesh, &bytes).unwrap();
            assert!(result.is_err());
            assert!(!rejected.exists());
            crate::animation_frame_batch::ENABLED.with(|v| v.set(false));
            let result = render(&mut renderer, snapshot, root, &capture);
            crate::animation_frame_batch::ENABLED.with(|v| v.set(true));
            assert!(result.unwrap());
            assert_eq!(image::open(&capture).unwrap().to_rgba8(), expected);
            assert_eq!(centers(&renderer), sort_centers);
        }
        let work = json!({"sourceParses":renderer.scene.resources.content.animation_sources.parses,"modelDecodes":renderer.scene.resources.content.animation_models.decodes,"gpuUploads":renderer.scene.resources.gpu.animation_gpu.uploads});
        renderer.release_presentation_resources();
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
        assert!(
            renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .is_empty()
        );
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
        records.push(json!({"case":index,"centers":sort_centers,"work":work,"releasePayload":0}));
    }
    std::fs::write(
        output.join("node.json"),
        serde_json::to_vec_pretty(&records).unwrap(),
    )
    .unwrap();
}

#[test]
#[ignore = "requires copied neutral node fixtures and actual GPU"]
fn node_dependency_revision_verified_before_submit() {
    let output = std::path::PathBuf::from(std::env::var("AIGAME_NODE_RESIDENCY_OUTPUT").unwrap());
    let cases: Value =
        serde_json::from_slice(&std::fs::read(output.join("cases.json")).unwrap()).unwrap();
    let mut records = Vec::new();
    for (index, case) in cases.as_array().unwrap().iter().enumerate() {
        let root = Path::new(case["root"].as_str().unwrap());
        let snapshot = &case["snapshot"];
        let drawable = &snapshot["payload"]["drawables"][0];
        let manifest: Value = serde_json::from_slice(
            &std::fs::read(root.join("assets/asset-manifest.json")).unwrap(),
        )
        .unwrap();
        let asset = manifest["assets"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["id"] == drawable["asset"]["id"])
            .unwrap();
        let mut paths = std::collections::BTreeSet::from([
            "assets/asset-manifest.json".to_owned(),
            asset["source"]["path"].as_str().unwrap().to_owned(),
            drawable["asset"]["projectPath"]
                .as_str()
                .unwrap()
                .to_owned(),
            drawable["animation"]["sourcePath"]
                .as_str()
                .unwrap()
                .to_owned(),
            drawable["morph"]["morphPath"].as_str().unwrap().to_owned(),
        ]);
        for kind in ["layerStack", "machine"] {
            if let Some(path) = drawable["animation"][kind]["path"].as_str() {
                paths.insert(path.to_owned());
            }
        }
        let mut renderer = pollster::block_on(Renderer::offscreen(1280, 720)).unwrap();
        let capture = output.join(format!("case-{index}.png"));
        assert!(render(&mut renderer, snapshot, root, &capture).unwrap());
        let expected = image::open(&capture).unwrap().to_rgba8();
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
        let allocation = Arc::downgrade(
            &renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .values()
                .next()
                .unwrap()
                .static_allocation,
        );
        for path in paths {
            for missing in [false, true] {
                let reads = crate::animation_frame_io::FrameReads::begin().unwrap();
                let mut frame = crate::animation_frame_batch::FramePoseCache::default();
                for item in snapshot_render_items(snapshot).unwrap() {
                    if let crate::visual::draw::RenderItem::Mesh3D(draw) = item {
                        crate::animation_node_draw::prepare(
                            &mut renderer.preparation(),
                            &draw,
                            root,
                            &mut frame,
                        )
                        .unwrap();
                    }
                }
                let file = root.join(&path);
                let bytes = std::fs::read(&file).unwrap();
                let withheld = file.with_extension("withheld");
                if missing {
                    assert!(!withheld.exists());
                    std::fs::rename(&file, &withheld).unwrap();
                } else {
                    let mut changed = bytes.clone();
                    changed[0] ^= 1;
                    std::fs::write(&file, &changed).unwrap();
                }
                // Renderer::render calls this same barrier before drawing/submitting.
                let result = reads.verify();
                if missing {
                    std::fs::rename(&withheld, &file).unwrap();
                } else {
                    std::fs::write(&file, &bytes).unwrap();
                }
                drop(frame);
                records.push(json!({"case":index,"path":path,"fault":if missing {"missing"} else {"changed"},"rejected":result.is_err(),"error":result.err()}));
                assert!(render(&mut renderer, snapshot, root, &capture).unwrap());
                assert_eq!(image::open(&capture).unwrap().to_rgba8(), expected);
                assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 1);
            }
        }
        renderer.release_presentation_resources();
        assert!(source_owners.iter().all(|v| v.upgrade().is_none()));
        assert!(model_owners.iter().all(|v| v.upgrade().is_none()));
        assert!(allocation.upgrade().is_none());
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    }
    std::fs::write(
        output.join("dependencies.json"),
        serde_json::to_vec_pretty(&records).unwrap(),
    )
    .unwrap();
    assert_eq!(records.len(), 34);
    assert!(
        records.iter().all(|r| r["rejected"] == true),
        "A changed/missing dependency escaped pre-submit verification; inspect dependencies.json"
    );
}
