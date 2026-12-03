use crate::{
    Renderer, visual::snapshot::snapshot_camera, visual::snapshot::snapshot_render_items,
    visual::snapshot::snapshot_scene3d,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{Arc, Weak},
};

fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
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
    crate::static_glb::decode(&changed).unwrap();
    changed
}
fn draw(renderer: &mut Renderer, snapshot: &Value, root: &Path, output: &Path) {
    assert!(
        renderer
            .render(
                &snapshot_render_items(snapshot).unwrap(),
                snapshot_camera(snapshot, 1280, 720),
                snapshot_scene3d(snapshot, 1280, 720).unwrap(),
                root,
                Some(output)
            )
            .unwrap()
    );
}
fn allocations(renderer: &Renderer) -> BTreeMap<String, Weak<()>> {
    renderer
        .scene
        .resources
        .gpu
        .animation_gpu
        .bindings
        .iter()
        .map(|(key, binding)| (key.clone(), Arc::downgrade(&binding.static_allocation)))
        .collect()
}
fn work(renderer: &Renderer) -> (u64, u64, u64) {
    (
        renderer.scene.resources.content.animation_sources.parses,
        renderer.scene.resources.content.animation_models.decodes,
        renderer.scene.resources.gpu.animation_gpu.uploads,
    )
}
#[test]
#[ignore = "requires neutral GLB fixture and actual GPU"]
fn animation_revision_closure_preserves_unaffected_resources() {
    let root = std::path::PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_FIXTURE").unwrap());
    let output = std::path::PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_OUTPUT").unwrap());
    let original: Value =
        serde_json::from_slice(&std::fs::read(root.join("tick-30.json")).unwrap()).unwrap();
    let mesh = root.join("part-0.glb");
    let bytes = std::fs::read(&mesh).unwrap();
    let changed = changed_metadata(&bytes);
    let old_key = format!("animation-static/1:{}", hash(&bytes));
    let new_key = format!("animation-static/1:{}", hash(&changed));
    let mut revised = original.clone();
    for item in revised["payload"]["drawables"].as_array_mut().unwrap() {
        if item["asset"]["projectPath"] == "part-0.glb" {
            item["asset"]["derivedHash"] = hash(&changed).into();
        }
    }
    let mut records = Vec::new();
    for exact in [false, true] {
        let mut renderer = pollster::block_on(Renderer::offscreen(1280, 720)).unwrap();
        let name = if exact { "exact-fit" } else { "ordinary" };
        let reference = output.join(format!("{name}-reference.png"));
        draw(&mut renderer, &original, &root, &reference);
        assert_eq!(work(&renderer), (1, 4, 4));
        let baseline = image::open(reference).unwrap().to_rgba8();
        let payload = renderer.scene.static_gpu_payload_bytes().unwrap();
        if exact {
            renderer.scene.resources.gpu.static_mesh_budget =
                renderer.scene.owned_resource_gpu_payload_bytes().unwrap();
        }
        let prior = allocations(&renderer);
        std::fs::write(&mesh, &changed).unwrap();
        let capture = output.join(format!("{name}-revised.png"));
        let rendered = renderer.render(
            &snapshot_render_items(&revised).unwrap(),
            snapshot_camera(&revised, 1280, 720),
            snapshot_scene3d(&revised, 1280, 720).unwrap(),
            &root,
            Some(&capture),
        );
        std::fs::write(&mesh, &bytes).unwrap();
        assert!(rendered.unwrap());
        // Persist actual work before assertion so a pre-fix failure remains inspectable.
        std::fs::write(output.join(format!("{name}-work.json")), serde_json::to_vec_pretty(&json!({
            "sourceParses":work(&renderer).0,"modelDecodes":work(&renderer).1,
            "gpuUploads":work(&renderer).2,"payload":renderer.scene.static_gpu_payload_bytes().unwrap(),
            "budget":renderer.scene.resources.gpu.static_mesh_budget
        })).unwrap()).unwrap();
        assert_eq!(
            work(&renderer),
            (1, 5, 5),
            "{name}: replacing one resource rebuilt unrelated GPU data"
        );
        assert_eq!(image::open(capture).unwrap().to_rgba8(), baseline);
        assert!(prior[&old_key].upgrade().is_none());
        assert!(
            renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .contains_key(&new_key)
        );
        for (key, weak) in prior.iter().filter(|(key, _)| *key != &old_key) {
            assert!(Arc::ptr_eq(
                &weak.upgrade().expect("unaffected allocation released"),
                &renderer.scene.resources.gpu.animation_gpu.bindings[key].static_allocation
            ));
        }
        std::fs::write(&mesh, &changed).unwrap();
        let mut reordered = revised.clone();
        reordered["payload"]["drawables"]
            .as_array_mut()
            .unwrap()
            .reverse();
        for (index, snapshot) in [&revised, &reordered].into_iter().enumerate() {
            let capture = output.join(format!("{name}-warm-{index}.png"));
            draw(&mut renderer, snapshot, &root, &capture);
            assert_eq!(image::open(capture).unwrap().to_rgba8(), baseline);
            assert_eq!(work(&renderer), (1, 5, 5));
        }
        std::fs::write(&mesh, &bytes).unwrap();
        let prior = allocations(&renderer);
        let capture = output.join(format!("{name}-restored.png"));
        draw(&mut renderer, &original, &root, &capture);
        assert_eq!(image::open(capture).unwrap().to_rgba8(), baseline);
        assert_eq!(work(&renderer), (1, 6, 6));
        assert!(prior[&new_key].upgrade().is_none());
        for (key, weak) in prior.iter().filter(|(key, _)| *key != &new_key) {
            assert!(Arc::ptr_eq(
                &weak.upgrade().unwrap(),
                &renderer.scene.resources.gpu.animation_gpu.bindings[key].static_allocation
            ));
        }
        assert_eq!(renderer.scene.resources.gpu.animation_gpu.bindings.len(), 4);
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), payload);
        records.push(
            json!({"mode":name,"coldUploads":4,"revisionUploads":1,"restoreUploads":1,
            "warmAdditionalWork":0,"unaffectedAllocationsRetained":3,"pixelDifference":0,
            "residentPayloadBytes":payload,"budgetBytes":renderer.scene.resources.gpu.static_mesh_budget}),
        );
        renderer.release_presentation_resources();
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    }
    std::fs::write(
        output.join("closure.json"),
        serde_json::to_vec_pretty(&json!({
            "result":"PASS","scenarios":records,"performanceQualification":"NOT_RUN"
        }))
        .unwrap(),
    )
    .unwrap();
}
