//! Neutral immutable inputs through the actual scene-generation boundary.
use super::*;
use crate::gpu_wgpu::render_pipeline::preparation::RenderScene;
use serde_json::{Value, json};
use std::{sync::mpsc, time::Duration};

struct Fixture {
    root: PathBuf,
    source: Vec<u8>,
    model: Vec<u8>,
    snapshot: Value,
}
fn sha(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn remove_fixture(root: &Path, name: &str) {
    let expected = format!("animation-generation-{name}-{}", std::process::id());
    let temp = std::env::temp_dir().canonicalize().unwrap();
    let resolved = root.canonicalize().unwrap();
    assert!(resolved.is_absolute());
    assert_eq!(resolved.parent(), Some(temp.as_path()));
    assert_eq!(root.file_name().unwrap().to_str().unwrap(), expected);
    assert_eq!(resolved.file_name().unwrap().to_str().unwrap(), expected);
    std::fs::remove_dir_all(&resolved).unwrap();
}
fn fixture(name: &str) -> Fixture {
    let root = std::env::temp_dir().join(format!(
        "animation-generation-{name}-{}",
        std::process::id()
    ));
    std::fs::create_dir_all(root.join("animations")).unwrap();
    let (mut doc, bin) = crate::static_glb::tests::fixture();
    doc["meshes"][0]["primitives"][0]["extras"] = json!({"forgepilotVertexMapping":{
        "version":1,"partId":"part:triangle","sourcePartId":"part:triangle","vertexIds":["v:0","v:1","v:2"]}});
    let model = crate::static_glb::tests::glb(&doc, &bin);
    let identity = glam::DMat4::IDENTITY.to_cols_array();
    let source = serde_json::to_vec(&json!({"schemaVersion":"1.2.0","animationId":"animation:test","ticksPerSecond":60,
        "nodes":[],"skeletons":[{"id":"skeleton:test","bones":[{"id":"bone:root","parentId":null,
        "pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}]}],
        "skins":[{"id":"skin:test","skeletonId":"skeleton:test","meshResourceId":"mesh:test","meshPartId":"part:triangle",
        "bindingMode":"rest-pose","bindMatrix":identity,"bindings":[{"boneId":"bone:root","inverseBindMatrix":identity}],
        "vertices":(0..3).map(|i|json!({"vertexId":format!("v:{i}"),"influences":[{"boneId":"bone:root","weight":1.0}]})).collect::<Vec<_>>()}],
        "clips":[{"id":"clip:move","durationTicks":60,"tracks":[{"id":"track:move","target":{"kind":"bone","id":"bone:root"},
        "path":"translation","interpolation":"LINEAR","keys":[{"id":"key:start","tick":0,"value":[0,0,0]},{"id":"key:end","tick":60,"value":[6,0,0]}]}]}]})).unwrap();
    std::fs::write(root.join("animations/test.animation.json"), &source).unwrap();
    std::fs::write(root.join("mesh.glb"), &model).unwrap();
    let snapshot = json!({"sessionId":"session:first","generation":1,"tick":20,"payload":{"activeSceneId":"scene:neutral",
        "drawables":[{"id":"draw:test","space":"3d","primitive":"mesh3d","visible":true,
        "transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],
        "asset":{"id":"mesh:test","kind":"mesh","projectPath":"mesh.glb","sourceHash":sha(&model)},
        "animation":{"schemaVersion":"1.9.0","descriptorPath":null,"sourcePath":"animations/test.animation.json","sourceHash":sha(&source),"skinId":"skin:test",
        "state":{"schemaVersion":"1.0.0","instanceId":"animation-instance:test","animationId":"animation:test","clipId":"clip:move",
        "simulationTicksPerSecond":60,"anchorTick":0,"positionTick":0,"speed":{"numerator":1,"denominator":1},"playing":true,"loop":true}}}],
        "lights":[],"cameras":[]}});
    Fixture {
        root,
        source,
        model,
        snapshot,
    }
}
fn bound(
    resources: &mut Resources,
    source: &Arc<Source>,
    model: &Arc<Model>,
    snapshot: &Value,
) -> crate::animation_mesh::BoundMesh {
    let state =
        serde_json::from_value(snapshot["payload"]["drawables"][0]["animation"]["state"].clone())
            .unwrap();
    let poses = source
        .resource()
        .sample_typed(&state, snapshot["tick"].as_u64().unwrap())
        .unwrap();
    let result = resources
        .bindings
        .bind(
            source,
            model,
            "skin:test",
            "mesh:test",
            0,
            &poses,
            &mut crate::animation_frame_hierarchy::FrameHierarchyCache::default(),
        )
        .unwrap();
    let reference = source
        .resource()
        .bind_poses(&poses, "skin:test", "mesh:test", &model.resource().parts[0])
        .unwrap();
    assert_eq!(result.palette, reference.palette);
    assert_eq!(
        bytemuck::cast_slice::<_, u8>(&result.vertices),
        bytemuck::cast_slice::<_, u8>(&reference.vertices)
    );
    result
}

#[test]
fn seventeen_pinned_animation_sources_share_the_selected_capacity_with_cold_loading() {
    let f = fixture("selected-entry-limit");
    let mut resources = Resources::default();
    resources.configure(crate::resource_budget::Limits {
        animation_source_entries: Some(17), ..Default::default()
    }).unwrap();
    let hash = sha(&f.source);
    for i in 0..16 {
        let path = format!("past-{i}.json");
        std::fs::write(f.root.join(&path), &f.source).unwrap();
        resources.source(&f.root, &path, &hash).unwrap();
    }
    resources.enable_background();
    let (tx, rx) = mpsc::channel();
    resources.set_wake(Arc::new(move || { let _ = tx.send(()); }));
    let items = crate::visual::snapshot::snapshot_render_items(&f.snapshot).unwrap();
    assert!(!resources.prepare(&f.root, &items).unwrap());
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(resources.prepare(&f.root, &items).unwrap());
    assert_eq!(resources.sources.len(), 17);
    let mut extra = f.snapshot.clone();
    extra["payload"]["drawables"][0]["animation"]["sourcePath"] = json!("animations/extra.animation.json");
    let items = crate::visual::snapshot::snapshot_render_items(&extra).unwrap();
    std::fs::write(f.root.join("animations/extra.animation.json"), &f.source).unwrap();
    assert!(!resources.prepare(&f.root, &items).unwrap());
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(resources.prepare(&f.root, &items).unwrap_err(), "NATIVE_ANIMATION_SOURCE_ENTRY_BUDGET_EXCEEDED");
    assert_eq!(resources.sources.len(), 17);
    drop(resources);
    remove_fixture(&f.root,"selected-entry-limit");
}

#[test]
fn generation_reuses_verified_resources_but_rebuilds_pose_and_cadence() {
    let mut f = fixture("reuse");
    let mut scene = RenderScene::new(None, None);
    scene.set_generation(Some(&f.snapshot)).unwrap();
    let resources = &mut scene.resources.content.selected_animation_resources;
    let source = resources
        .source(&f.root, "animations/test.animation.json", &sha(&f.source))
        .unwrap();
    let model = resources
        .model(&f.root, "mesh.glb", &sha(&f.model))
        .unwrap();
    let first = bound(resources, &source, &model, &f.snapshot);
    let before = resources.residency();
    let input = crate::animation_selected_cadence::Input {
        actor: "animation-instance:test".into(),
        revision: "verified-version".into(),
        distance: 40.,
        playback_rate: 1.,
        playing: true,
        tick: 20,
    };
    scene
        .selected_animation_cadence
        .begin(1, &[input.clone()])
        .unwrap();
    scene.selected_animation_cadence.commit().unwrap();
    let mut rewound = input;
    rewound.tick = 5;
    assert_eq!(
        scene
            .selected_animation_cadence
            .begin(2, &[rewound.clone()])
            .unwrap_err(),
        "NATIVE_ANIMATION_CLOCK_ORDER_INVALID"
    );
    f.snapshot["sessionId"] = json!("session:restored");
    f.snapshot["generation"] = json!(2);
    f.snapshot["tick"] = json!(5);
    scene.set_generation(Some(&f.snapshot)).unwrap();
    assert_eq!(scene.selected_animation_cadence.resident_actors(), 0);
    scene
        .selected_animation_cadence
        .begin(1, &[rewound])
        .unwrap();
    assert!(
        scene
            .selected_animation_cadence
            .decision("animation-instance:test")
            .unwrap()
            .refresh
    );
    scene.selected_animation_cadence.commit().unwrap();
    let resources = &mut scene.resources.content.selected_animation_resources;
    let items = crate::visual::snapshot::snapshot_render_items(&f.snapshot).unwrap();
    resources.retain(&f.root, &items).unwrap();
    assert_eq!(resources.residency(), before);
    let same_source = resources
        .source(&f.root, "animations/test.animation.json", &sha(&f.source))
        .unwrap();
    let same_model = resources
        .model(&f.root, "mesh.glb", &sha(&f.model))
        .unwrap();
    assert!(Arc::ptr_eq(&source, &same_source));
    assert!(Arc::ptr_eq(&model, &same_model));
    let next = bound(resources, &same_source, &same_model, &f.snapshot);
    assert!(Arc::ptr_eq(&first.vertices, &next.vertices));
    assert!(Arc::ptr_eq(&first.bone_ids, &next.bone_ids));
    assert_ne!(first.palette, next.palette);
    assert_eq!(
        (
            resources.work.source_reads,
            resources.work.source_parses,
            resources.work.mesh_reads,
            resources.work.mesh_decodes
        ),
        (1, 1, 1, 1)
    );
    assert_eq!(resources.bindings.residency()["prepared"], 1);
    // A retained version never grants permission to sample an invalid new instance.
    let mut bad_state = f.snapshot["payload"]["drawables"][0]["animation"]["state"].clone();
    bad_state["clipId"] = json!("clip:missing");
    assert!(
        source
            .resource()
            .sample_typed(&serde_json::from_value(bad_state).unwrap(), 5)
            .is_err()
    );
    assert!(
        resources
            .source(&f.root, "animations/test.animation.json", "invalid")
            .is_err()
    );
    let other_root = f.root.join("other-project");
    std::fs::create_dir_all(other_root.join("animations")).unwrap();
    std::fs::write(other_root.join("animations/test.animation.json"), &f.source).unwrap();
    let other = resources
        .source(
            &other_root,
            "animations/test.animation.json",
            &sha(&f.source),
        )
        .unwrap();
    assert!(!Arc::ptr_eq(&source, &other));
    drop(other);
    let mut changed: Value = serde_json::from_slice(&f.source).unwrap();
    changed["animationId"] = json!("animation:changed");
    let changed = serde_json::to_vec(&changed).unwrap();
    std::fs::write(f.root.join("animations/test.animation.json"), &changed).unwrap();
    let revised = resources
        .source(&f.root, "animations/test.animation.json", &sha(&changed))
        .unwrap();
    assert!(!Arc::ptr_eq(&source, &revised));
    assert!(Arc::ptr_eq(
        &source,
        &resources
            .source(&f.root, "animations/test.animation.json", &sha(&f.source))
            .unwrap()
    ));
    drop(revised);
    while resources.sources.len() < SOURCE_ENTRIES {
        let path = format!("source-extra-{}.json", resources.sources.len());
        std::fs::write(f.root.join(&path), &f.source).unwrap();
        resources.source(&f.root, &path, &sha(&f.source)).unwrap();
    }
    let before_pressure = resources.residency();
    f.snapshot["generation"] = json!(3);
    scene.set_generation(Some(&f.snapshot)).unwrap();
    let resources = &mut scene.resources.content.selected_animation_resources;
    assert_eq!(resources.residency(), before_pressure);
    std::fs::write(f.root.join("overflow.json"), &f.source).unwrap();
    assert_eq!(
        resources
            .source(&f.root, "overflow.json", &sha(&f.source))
            .err()
            .unwrap(),
        "NATIVE_ANIMATION_SOURCE_ENTRY_BUDGET_EXCEEDED"
    );
    assert_eq!(resources.sources.len(), SOURCE_ENTRIES);
    let weak_source = Arc::downgrade(&source);
    let weak_model = Arc::downgrade(&model);
    let weak_vertices = Arc::downgrade(&first.vertices);
    drop((source, model, same_source, same_model, first, next));
    scene.resources.clear_animation();
    assert_eq!(
        scene
            .resources
            .content
            .selected_animation_resources
            .residency()["sources"],
        0
    );
    assert_eq!(
        scene
            .resources
            .content
            .selected_animation_resources
            .residency()["skinBindings"]["packedHeapBytes"],
        0
    );
    assert!(weak_source.upgrade().is_none());
    assert!(weak_model.upgrade().is_none());
    assert!(weak_vertices.upgrade().is_none());
    remove_fixture(&f.root, "reuse");
}

#[test]
fn generation_cancels_cold_jobs_without_releasing_the_slot_or_retained_budget() {
    let mut f = fixture("cancel");
    let mut scene = RenderScene::new(None, None);
    scene.set_generation(Some(&f.snapshot)).unwrap();
    let resources = &mut scene.resources.content.selected_animation_resources;
    let source = resources
        .source(&f.root, "animations/test.animation.json", &sha(&f.source))
        .unwrap();
    let weak_source = Arc::downgrade(&source);
    drop(source);
    let charged = resources.residency()["encodedSourceBytes"]
        .as_u64()
        .unwrap();
    assert!(charged > 0);
    resources.enable_background();
    let (wake_tx, wake_rx) = mpsc::channel();
    resources.set_wake(Arc::new(move || {
        let _ = wake_tx.send(());
    }));
    let (started_tx, started_rx) = mpsc::channel();
    let (release_tx, release_rx) = mpsc::channel();
    assert!(
        resources
            .cold
            .as_mut()
            .unwrap()
            .poll("old-generation", move || {
                started_tx.send(()).unwrap();
                release_rx.recv().unwrap();
                Err("OLD_GENERATION_FAILURE_MUST_NOT_ESCAPE".into())
            })
            .unwrap()
            .is_none()
    );
    started_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    f.snapshot["sessionId"] = json!("session:restored");
    f.snapshot["generation"] = json!(2);
    scene.set_generation(Some(&f.snapshot)).unwrap();
    let resources = &mut scene.resources.content.selected_animation_resources;
    assert_eq!(
        resources.residency()["encodedSourceBytes"]
            .as_u64()
            .unwrap(),
        charged
    );
    assert!(weak_source.upgrade().is_some());
    assert_eq!(resources.cold.as_ref().unwrap().work.cancelled, 1);
    let items = crate::visual::snapshot::snapshot_render_items(&f.snapshot).unwrap();
    assert!(!resources.prepare(&f.root, &items).unwrap());
    assert_eq!(resources.cold.as_ref().unwrap().work.submitted, 1);
    assert_eq!(resources.cold.as_ref().unwrap().work.discarded, 0);
    release_tx.send(()).unwrap();
    wake_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(!resources.prepare(&f.root, &items).unwrap());
    wake_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(resources.prepare(&f.root, &items).unwrap());
    assert_eq!(resources.cold.as_ref().unwrap().work.discarded, 1);
    assert_eq!(resources.cold.as_ref().unwrap().work.peak_in_flight, 1);
    assert_eq!(
        (resources.work.source_reads, resources.work.mesh_reads),
        (1, 1)
    );
    let model = resources
        .model(&f.root, "mesh.glb", &sha(&f.model))
        .unwrap();
    let weak_model = Arc::downgrade(&model);
    drop(model);
    // Invalid new published identity still enters and fails verified cold admission.
    let mut invalid = f.snapshot.clone();
    invalid["payload"]["drawables"][0]["animation"]["sourceHash"] = json!("0".repeat(64));
    let invalid = crate::visual::snapshot::snapshot_render_items(&invalid).unwrap();
    assert!(!resources.prepare(&f.root, &invalid).unwrap());
    wake_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(
        resources
            .prepare(&f.root, &invalid)
            .unwrap_err()
            .contains("HASH_MISMATCH")
    );
    assert_eq!(
        resources.residency()["encodedSourceBytes"]
            .as_u64()
            .unwrap(),
        charged
    );
    assert_eq!(resources.work.source_evictions, 0);
    // A completed real Prepared is also discarded at the generation barrier.
    std::fs::write(f.root.join("second.glb"), &f.model).unwrap();
    f.snapshot["payload"]["drawables"][0]["asset"]["projectPath"] = json!("second.glb");
    let second = crate::visual::snapshot::snapshot_render_items(&f.snapshot).unwrap();
    assert!(!resources.prepare(&f.root, &second).unwrap());
    wake_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    let submitted = resources.cold.as_ref().unwrap().work.submitted;
    let delivered = resources.cold.as_ref().unwrap().work.delivered;
    assert_eq!(resources.models.len(), 1);
    f.snapshot["generation"] = json!(3);
    scene.set_generation(Some(&f.snapshot)).unwrap();
    let resources = &mut scene.resources.content.selected_animation_resources;
    assert_eq!(resources.models.len(), 1);
    assert_eq!(resources.cold.as_ref().unwrap().work.delivered, delivered);
    assert!(!resources.prepare(&f.root, &second).unwrap());
    assert_eq!(
        resources.cold.as_ref().unwrap().work.submitted,
        submitted + 1
    );
    assert_eq!(resources.cold.as_ref().unwrap().work.delivered, delivered);
    wake_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(resources.prepare(&f.root, &second).unwrap());
    assert_eq!(resources.models.len(), 2);
    assert_eq!(resources.cold.as_ref().unwrap().work.peak_in_flight, 1);
    // No subsequent frame is needed for full terminal release.
    scene.resources.clear_animation();
    assert_eq!(
        scene
            .resources
            .content
            .selected_animation_resources
            .residency()["sources"],
        0
    );
    assert_eq!(
        scene
            .resources
            .content
            .selected_animation_resources
            .residency()["models"],
        0
    );
    assert_eq!(
        scene
            .resources
            .content
            .selected_animation_resources
            .residency()["skinBindings"]["entries"],
        0
    );
    assert!(weak_source.upgrade().is_none());
    assert!(weak_model.upgrade().is_none());
    remove_fixture(&f.root, "cancel");
}
