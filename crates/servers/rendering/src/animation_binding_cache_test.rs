use super::*;
use serde_json::json;
use sha2::{Digest, Sha256};
#[test]
fn immutable_packing_pose_versions_pressure_and_retirement() {
    let root = std::env::temp_dir().join(format!("immutable-packing-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let (mut doc, bin) = crate::static_glb::tests::fixture();
    doc["meshes"][0]["primitives"][0]["extras"] = json!({"forgepilotVertexMapping":{
        "version":1,"partId":"part:triangle","sourcePartId":"part:triangle","vertexIds":["v:0","v:1","v:2"]}});
    let model_bytes = crate::static_glb::tests::glb(&doc, &bin);
    let identity = glam::DMat4::IDENTITY.to_cols_array();
    let rest = json!({"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]});
    let mut source_json = json!({"schemaVersion":"1.2.0","animationId":"animation:test","ticksPerSecond":60,
        "nodes":[],"skeletons":[{"id":"skeleton:test","bones":[{"id":"bone:root","parentId":null,"pose":rest}]}],
        "skins":[{"id":"skin:test","skeletonId":"skeleton:test","meshResourceId":"mesh:test","meshPartId":"part:triangle",
        "bindingMode":"rest-pose","bindMatrix":identity,"bindings":[{"boneId":"bone:root","inverseBindMatrix":identity}],
        "vertices":(0..3).map(|i|json!({"vertexId":format!("v:{i}"),"influences":[{"boneId":"bone:root","weight":1.0}]})).collect::<Vec<_>>()}],
        "clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]}]});
    let source_bytes = serde_json::to_vec(&source_json).unwrap();
    let sha = |v: &[u8]| format!("{:x}", Sha256::digest(v));
    std::fs::write(root.join("source.json"), &source_bytes).unwrap();
    std::fs::write(root.join("part.glb"), &model_bytes).unwrap();
    let mut resources = crate::animation_selected_resources::Resources::default();
    let source = resources
        .source(&root, "source.json", &sha(&source_bytes))
        .unwrap();
    let model = resources
        .model(&root, "part.glb", &sha(&model_bytes))
        .unwrap();
    let mut poses =
        serde_json::from_value::<BTreeMap<String, Pose>>(json!({"bone:root":rest})).unwrap();
    let mut hierarchy = crate::animation_frame_hierarchy::FrameHierarchyCache::default();
    let bind =
        |cache: &mut Cache,
         src: &Arc<Source>,
         poses: &BTreeMap<String, Pose>,
         hierarchy: &mut crate::animation_frame_hierarchy::FrameHierarchyCache| {
            cache.bind(src, &model, "skin:test", "mesh:test", 0, poses, hierarchy)
        };
    let first = bind(&mut resources.bindings, &source, &poses, &mut hierarchy).unwrap();
    for index in 1..=32 {
        poses.get_mut("bone:root").unwrap().translation[0] = index as f64 / 32.;
        hierarchy = Default::default();
        let next = bind(&mut resources.bindings, &source, &poses, &mut hierarchy).unwrap();
        let reference = source
            .resource()
            .bind_poses(&poses, "skin:test", "mesh:test", &model.resource().parts[0])
            .unwrap();
        assert!(Arc::ptr_eq(&first.vertices, &next.vertices));
        assert!(Arc::ptr_eq(&first.bone_ids, &next.bone_ids));
        assert_eq!(next.palette, reference.palette);
        assert_ne!(first.palette, next.palette);
        assert_eq!(
            bytemuck::cast_slice::<_, u8>(&next.vertices),
            bytemuck::cast_slice::<_, u8>(&reference.vertices)
        );
    }
    assert_eq!(
        (resources.bindings.prepared, resources.bindings.hits),
        (1, 32)
    );
    poses.get_mut("bone:root").unwrap().rotation = [0.; 4];
    assert!(bind(&mut resources.bindings, &source, &poses, &mut hierarchy).is_err());
    poses.get_mut("bone:root").unwrap().rotation = [0., 0., 0., 1.];
    source_json["animationId"] = json!("animation:revised");
    let revised = serde_json::to_vec(&source_json).unwrap();
    std::fs::write(root.join("source.json"), &revised).unwrap();
    let revised = resources
        .source(&root, "source.json", &sha(&revised))
        .unwrap();
    let changed = bind(&mut resources.bindings, &revised, &poses, &mut hierarchy).unwrap();
    assert!(!Arc::ptr_eq(&first.vertices, &changed.vertices));
    let mut pressure = Cache::pressure();
    let a = bind(&mut pressure, &source, &poses, &mut hierarchy).unwrap();
    let b = bind(&mut pressure, &source, &poses, &mut hierarchy).unwrap();
    assert!(!Arc::ptr_eq(&a.vertices, &b.vertices));
    assert!(pressure.values.is_empty());
    assert_eq!(pressure.skipped, 2);
    let weak_source = Arc::downgrade(&source);
    let weak_model = Arc::downgrade(&model);
    let weak_packed = Arc::downgrade(&first.vertices);
    drop(first);
    drop(source);
    drop(model);
    drop(revised);
    drop(changed);
    resources.retain(&root, &[]).unwrap();
    assert_eq!(resources.bindings.values.len(), 2);
    assert!(weak_source.upgrade().is_some());
    assert!(weak_model.upgrade().is_some());
    assert!(weak_packed.upgrade().is_some());
    resources.clear();
    assert_eq!(
        (resources.bindings.bytes, resources.bindings.values.len()),
        (0, 0)
    );
    assert!(weak_source.upgrade().is_none());
    assert!(weak_model.upgrade().is_none());
    assert!(weak_packed.upgrade().is_none());
    std::fs::remove_file(root.join("source.json")).unwrap();
    std::fs::remove_file(root.join("part.glb")).unwrap();
    std::fs::remove_dir(&root).unwrap();
}
