use super::*;
use serde_json::Value;
use std::path::PathBuf;

#[test]
#[ignore = "requires fresh selected mapped mesh/source fixture; no GPU device"]
fn exact_verified_binding_reuse_pose_identity_pressure_and_frame_release() {
    let fixture: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_SELECTED_RESIDENCY_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = PathBuf::from(fixture["root"].as_str().unwrap());
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(fixture["snapshot"].as_str().unwrap()).unwrap())
            .unwrap();
    let draw = snapshot["payload"]["drawables"]
        .as_array()
        .unwrap()
        .iter()
        .find(|draw| draw["animation"]["schemaVersion"] == "1.9.0")
        .unwrap();
    let binding = &draw["animation"];
    let mut resources = crate::animation_selected_resources::Resources::default();
    let source = resources
        .source(
            &root,
            binding["sourcePath"].as_str().unwrap(),
            binding["sourceHash"].as_str().unwrap(),
        )
        .unwrap();
    let items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
    let native = items
        .iter()
        .find_map(|item| match item {
            crate::visual::draw::RenderItem::Mesh3D(mesh)
                if mesh.semantic_id.as_deref() == draw["id"].as_str() =>
            {
                Some(mesh)
            }
            _ => None,
        })
        .unwrap();
    let animation = native.animation.as_ref().unwrap();
    let model = resources
        .model(
            &root,
            native.project_path.as_deref().unwrap(),
            &animation.mesh_hash,
        )
        .unwrap();
    let skin = binding["skinId"].as_str().unwrap();
    let mesh = &animation.mesh_id;
    let part = model
        .resource()
        .parts
        .iter()
        .position(|part| {
            part.vertex_mapping.as_ref().is_some_and(|mapping| {
                mapping.source_part_id == source.resource().skin_part_id(skin).unwrap()
            })
        })
        .unwrap();
    let poses = source
        .resource()
        .sample_playback(&binding["state"], snapshot["tick"].as_u64().unwrap())
        .unwrap();
    let poses = Arc::new(poses);
    let mut hierarchy = crate::animation_frame_hierarchy::FrameHierarchyCache::default();
    let mut cache = Cache::default();
    let first = cache
        .bind(
            &source,
            &model,
            skin,
            mesh,
            part,
            &poses,
            &mut hierarchy,
            &mut resources.bindings,
        )
        .unwrap();
    for _ in 0..31 {
        let next = cache
            .bind(
                &source,
                &model,
                skin,
                mesh,
                part,
                &poses,
                &mut hierarchy,
                &mut resources.bindings,
            )
            .unwrap();
        assert!(Arc::ptr_eq(&first, &next));
    }
    assert_eq!(
        cache.palettes.len(),
        1,
        "identical pose resolves the palette once"
    );
    let reference = source
        .resource()
        .bind_poses(&poses, skin, mesh, &model.resource().parts[part])
        .unwrap();
    assert_eq!(
        bytemuck::cast_slice::<_, u8>(&first.vertices),
        bytemuck::cast_slice::<_, u8>(&reference.vertices)
    );
    assert_eq!(first.palette, reference.palette);
    assert_eq!((cache.work.prepared, cache.work.reused), (1, 31));
    let mut changed = poses.clone();
    Arc::make_mut(&mut changed)
        .values_mut()
        .next()
        .unwrap()
        .translation[0] += 0.25;
    let altered = cache
        .bind(
            &source,
            &model,
            skin,
            mesh,
            part,
            &changed,
            &mut hierarchy,
            &mut resources.bindings,
        )
        .unwrap();
    assert!(!Arc::ptr_eq(&first, &altered));
    assert_ne!(first.palette, altered.palette);
    assert!(Arc::ptr_eq(&first.vertices, &altered.vertices));
    assert!(Arc::ptr_eq(&first.bone_ids, &altered.bone_ids));
    Arc::make_mut(&mut changed)
        .values_mut()
        .next()
        .unwrap()
        .rotation = [0.; 4];
    assert!(
        cache
            .bind(
                &source,
                &model,
                skin,
                mesh,
                part,
                &changed,
                &mut hierarchy,
                &mut resources.bindings
            )
            .is_err()
    );
    assert!(
        cache
            .bind(
                &source,
                &model,
                "skin:unknown",
                mesh,
                part,
                &poses,
                &mut hierarchy,
                &mut resources.bindings
            )
            .is_err()
    );
    assert!(
        cache
            .bind(
                &source,
                &model,
                skin,
                "resource:unknown",
                part,
                &poses,
                &mut hierarchy,
                &mut resources.bindings
            )
            .is_err()
    );
    assert!(
        cache
            .bind(
                &source,
                &model,
                skin,
                mesh,
                usize::MAX,
                &poses,
                &mut hierarchy,
                &mut resources.bindings
            )
            .is_err()
    );
    let mut other_resources = crate::animation_selected_resources::Resources::default();
    let other_source = other_resources
        .source(
            &root,
            binding["sourcePath"].as_str().unwrap(),
            binding["sourceHash"].as_str().unwrap(),
        )
        .unwrap();
    let other_model = other_resources
        .model(
            &root,
            native.project_path.as_deref().unwrap(),
            &animation.mesh_hash,
        )
        .unwrap();
    assert!(!Arc::ptr_eq(
        &first,
        &cache
            .bind(
                &other_source,
                &model,
                skin,
                mesh,
                part,
                &poses,
                &mut hierarchy,
                &mut resources.bindings
            )
            .unwrap()
    ));
    assert!(!Arc::ptr_eq(
        &first,
        &cache
            .bind(
                &source,
                &other_model,
                skin,
                mesh,
                part,
                &poses,
                &mut hierarchy,
                &mut resources.bindings
            )
            .unwrap()
    ));
    let mut pressure = Cache {
        bytes: MAX_BYTES,
        ..Cache::default()
    };
    let a = pressure
        .bind(
            &source,
            &model,
            skin,
            mesh,
            part,
            &poses,
            &mut hierarchy,
            &mut resources.bindings,
        )
        .unwrap();
    let b = pressure
        .bind(
            &source,
            &model,
            skin,
            mesh,
            part,
            &poses,
            &mut hierarchy,
            &mut resources.bindings,
        )
        .unwrap();
    assert!(!Arc::ptr_eq(&a, &b));
    assert!(pressure.values.is_empty());
    assert_eq!(a.palette, b.palette);
    assert_eq!(pressure.work.prepared, 2);
    let weak = Arc::downgrade(&first);
    drop(first);
    drop(cache);
    assert!(weak.upgrade().is_none());
    let mut next_frame = Cache::default();
    let next = next_frame
        .bind(
            &source,
            &model,
            skin,
            mesh,
            part,
            &poses,
            &mut hierarchy,
            &mut resources.bindings,
        )
        .unwrap();
    assert_eq!((next_frame.work.prepared, next_frame.work.reused), (1, 0));
    assert!(Arc::ptr_eq(&next.vertices, &altered.vertices));
    assert_eq!(resources.bindings.residency()["prepared"], 3);
    let mut packed_pressure = crate::animation_binding_cache::Cache::pressure();
    let a = packed_pressure
        .bind(&source, &model, skin, mesh, part, &poses, &mut hierarchy)
        .unwrap();
    let b = packed_pressure
        .bind(&source, &model, skin, mesh, part, &poses, &mut hierarchy)
        .unwrap();
    assert!(!Arc::ptr_eq(&a.vertices, &b.vertices));
    assert_eq!(
        bytemuck::cast_slice::<_, u8>(&a.vertices),
        bytemuck::cast_slice::<_, u8>(&b.vertices)
    );
    assert_eq!(packed_pressure.residency()["entries"], 0);
    assert_eq!(packed_pressure.residency()["uncached"], 2);
    resources.retain(&root, &items).unwrap();
    assert_eq!(resources.bindings.residency()["entries"], 3);
    resources.retain(&root, &[]).unwrap();
    assert_eq!(resources.bindings.residency()["entries"], 3);
    resources.clear();
    assert_eq!(resources.bindings.residency()["entries"], 0);
    assert_eq!(resources.bindings.residency()["packedHeapBytes"], 0);
    resources
        .bindings
        .bind(&source, &model, skin, mesh, part, &poses, &mut hierarchy)
        .unwrap();
    resources.clear();
    assert_eq!(resources.bindings.residency()["entries"], 0);
}
