//! A missing static dependency must not repeatedly sample or submit dynamic poses.
use crate::*;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::sync::{Arc, mpsc};
use std::time::Duration;
#[test]
#[ignore = "local GPU; bounded cold dependencies and dynamic pose work"]
fn static_readiness_precedes_dynamic_animation_and_preserves_failure() {
    let root = std::path::PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("animation-readiness");
    std::fs::create_dir_all(root.join("animations")).unwrap();
    let (mut doc, bin) = crate::static_glb::tests::fixture();
    doc["meshes"][0]["primitives"][0]["extras"] = json!({"forgepilotVertexMapping":{"version":1,"partId":"part:triangle","sourcePartId":"part:triangle","vertexIds":["v:0","v:1","v:2"]}});
    let model = crate::static_glb::tests::glb(&doc, &bin);
    let identity = glam::DMat4::IDENTITY.to_cols_array();
    let source=serde_json::to_vec(&json!({"schemaVersion":"1.2.0","animationId":"animation:test","ticksPerSecond":60,"nodes":[],
        "skeletons":[{"id":"skeleton:test","bones":[{"id":"bone:root","parentId":null,"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}]}],
        "skins":[{"id":"skin:test","skeletonId":"skeleton:test","meshResourceId":"mesh:test","meshPartId":"part:triangle","bindingMode":"rest-pose","bindMatrix":identity,"bindings":[{"boneId":"bone:root","inverseBindMatrix":identity}],"vertices":(0..3).map(|i|json!({"vertexId":format!("v:{i}"),"influences":[{"boneId":"bone:root","weight":1.0}]})).collect::<Vec<_>>()}],"clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]}]})).unwrap();
    std::fs::write(root.join("animations/test.animation.json"), &source).unwrap();
    std::fs::write(root.join("mesh.glb"), &model).unwrap();
    let sha = |v: &[u8]| format!("{:x}", Sha256::digest(v));
    let mut snapshot = json!({"tick":2,"payload":{"drawables":[{"id":"draw:test","space":"3d","primitive":"mesh3d","visible":true,"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],"asset":{"id":"mesh:test","kind":"mesh","projectPath":"mesh.glb","sourceHash":sha(&model)},"animation":{"schemaVersion":"1.9.0","descriptorPath":null,"sourcePath":"animations/test.animation.json","sourceHash":sha(&source),"skinId":"skin:test","state":{"schemaVersion":"1.0.0","instanceId":"animation-instance:test","animationId":"animation:test","clipId":"clip:idle","simulationTicksPerSecond":60,"anchorTick":0,"positionTick":0,"speed":{"numerator":1,"denominator":1},"playing":true,"loop":true}}}],"lights":[],"cameras":[]}});
    let camera = visual::snapshot::snapshot_camera(&snapshot, 64, 64);
    let scene = visual::snapshot::snapshot_scene3d(&snapshot, 64, 64).unwrap();
    let items = visual::snapshot::snapshot_render_items(&snapshot).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert!(renderer.render(&items, camera, scene, &root, None).unwrap());
    let before = renderer.scene.selected_animation_deformations;
    assert!(before > 0, "fixture must perform real dynamic skinning");
    let cpu_before = renderer
        .scene
        .resources
        .content
        .selected_animation_resources
        .work
        .source_parses;
    renderer
        .scene
        .resources
        .content
        .selected_animation_resources
        .enable_background();
    let (done, completed) = mpsc::channel();
    let mut lane = crate::content::ReadLane::default();
    lane.wake = Some(Arc::new(move || {
        let _ = done.send(());
    }));
    renderer.scene.resources.content.mesh_reads = Some(lane);
    let (started, starts) = mpsc::channel();
    let mut holds = Vec::new();
    let mut blockers = Vec::new();
    for i in 0..ai_game_resources::pool::WORKERS {
        let (release, wait) = mpsc::channel();
        let start = started.clone();
        let mut lane = crate::content::ReadLane::<()>::default();
        assert!(
            lane.poll(&format!("barrier:{i}"), move || {
                start.send(()).unwrap();
                wait.recv_timeout(Duration::from_secs(10))
                    .map_err(|e| e.to_string())?;
                Ok(())
            })
            .unwrap()
            .is_none()
        );
        holds.push(release);
        blockers.push(lane);
    }
    for _ in 0..ai_game_resources::pool::WORKERS {
        starts.recv_timeout(Duration::from_secs(5)).unwrap();
    }
    let obj = "v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n";
    std::fs::write(root.join("late.obj"), obj).unwrap();
    let mut late = snapshot["payload"]["drawables"][0].clone();
    late.as_object_mut().unwrap().remove("animation");
    late["id"] = json!("draw:late");
    late["asset"] = json!({"id":"mesh:late","kind":"mesh","projectPath":"late.obj","sourceHash":sha(obj.as_bytes())});
    snapshot["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .push(late);
    for tick in 3..7 {
        snapshot["tick"] = json!(tick);
        let items = visual::snapshot::snapshot_render_items(&snapshot).unwrap();
        assert!(!renderer.render(&items, camera, scene, &root, None).unwrap());
        assert_eq!(
            renderer.scene.selected_animation_deformations, before,
            "incomplete frame must not submit new skinning"
        );
    }
    // Live presentation may advance the ready actor while the independent object
    // is absent. Explicit complete captures above retain their original fence.
    let mut pixels = Vec::new();
    for tick in 7..10 {
        snapshot["tick"] = json!(tick);
        snapshot["payload"]["drawables"][0]["transform3d"]["position"][0] =
            json!((tick - 7) as f64 * 0.3);
        let items = visual::snapshot::snapshot_render_items(&snapshot).unwrap();
        let path = root.join(format!("available-{tick}.png"));
        let outcome = renderer
            .render_with_publication(&items, camera, scene, &root, Some(&path), false, |_| Ok(()))
            .unwrap();
        assert_eq!(outcome, crate::gpu_wgpu::renderer::FrameOutcome::Submitted);
        assert!(renderer.scene.selected_animation_deformations > before);
        let crate::visual::draw::RenderItem::Mesh3D(late) = &items[1] else {
            unreachable!()
        };
        assert!(
            !renderer
                .scene
                .resources
                .gpu
                .mesh_cache
                .contains_key(&late.cache_key)
        );
        pixels.push(image::open(path).unwrap().to_rgba8());
    }
    assert_ne!(
        pixels[0], pixels[2],
        "ready actor must actually move while the resource lane is blocked"
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .submitted,
        1
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .work
            .source_parses,
        cpu_before
    );
    for release in holds {
        release.send(()).unwrap();
    }
    completed.recv_timeout(Duration::from_secs(5)).unwrap();
    let items = visual::snapshot::snapshot_render_items(&snapshot).unwrap();
    assert!(renderer.render(&items, camera, scene, &root, None).unwrap());
    assert!(renderer.scene.selected_animation_deformations > before);
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .delivered,
        1
    );
    let after = renderer.scene.selected_animation_deformations;
    snapshot["payload"]["drawables"][1]["asset"]["sourceHash"] = json!("0".repeat(64));
    let items = visual::snapshot::snapshot_render_items(&snapshot).unwrap();
    assert!(!renderer.render(&items, camera, scene, &root, None).unwrap());
    completed.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(
        renderer
            .render(&items, camera, scene, &root, None)
            .unwrap_err()
            .contains("HASH_MISMATCH")
    );
    assert_eq!(renderer.scene.selected_animation_deformations, after);
    renderer.scene.retire();
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        0
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .residency()["sources"],
        0
    );
}
