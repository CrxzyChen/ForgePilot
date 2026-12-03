use super::*;
use serde_json::json;
use sha2::{Digest, Sha256};

#[test]
fn immutable_owner_identity_skeleton_validation_budget_and_release() {
    let root = std::env::temp_dir().join(format!("selected-hierarchy-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let pose = json!({"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]});
    let mut document = json!({"schemaVersion":"1.2.0","animationId":"animation:hierarchy","ticksPerSecond":60,
        "nodes":[],"skeletons":[
            {"id":"skeleton:a","bones":[{"id":"bone:a","parentId":null,"pose":pose}]},
            {"id":"skeleton:b","bones":[{"id":"bone:b","parentId":null,"pose":pose}]}],
        "skins":[],"clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]}]});
    let mut resources = crate::animation_selected_resources::Resources::default();
    let mut load = |document: &serde_json::Value| {
        let bytes = serde_json::to_vec(document).unwrap();
        let hash = format!("{:x}", Sha256::digest(&bytes));
        std::fs::write(root.join("source.json"), bytes).unwrap();
        resources.source(&root, "source.json", &hash).unwrap()
    };
    let source = load(&document);
    let poses =
        Arc::new(serde_json::from_value::<Poses>(json!({"bone:a":pose,"bone:b":pose})).unwrap());
    let mut cache = FrameHierarchyCache::default();
    let a = cache.selected_world(&source, "skeleton:a", &poses).unwrap();
    for _ in 0..8 {
        assert!(Arc::ptr_eq(
            &a,
            &cache.selected_world(&source, "skeleton:a", &poses).unwrap()
        ));
    }
    assert_eq!((cache.evaluated, cache.reused), (1, 8));
    assert_eq!(cache.values.len(), 1);
    let b = cache.selected_world(&source, "skeleton:b", &poses).unwrap();
    assert!(b.contains_key("bone:b"));
    assert!(!b.contains_key("bone:a"));
    assert!(
        cache
            .selected_world(&source, "skeleton:unknown", &poses)
            .is_err()
    );
    let mut moved = poses.clone();
    Arc::make_mut(&mut moved)
        .get_mut("bone:a")
        .unwrap()
        .translation[0] = 0.5;
    let moved_world = cache.selected_world(&source, "skeleton:a", &moved).unwrap();
    assert_eq!(moved_world["bone:a"].w_axis.x, 0.5);
    assert_eq!(a["bone:a"].w_axis.x, 0.0);
    let selected = BTreeMap::from([("bone:a".into(), moved["bone:a"].clone())]);
    assert_eq!(
        *moved_world,
        world_matrices(
            source.resource().constraint_bones("skeleton:a").unwrap(),
            &selected
        )
        .unwrap()
    );
    Arc::make_mut(&mut moved)
        .get_mut("bone:a")
        .unwrap()
        .rotation = [0.; 4];
    assert!(cache.selected_world(&source, "skeleton:a", &moved).is_err());
    Arc::make_mut(&mut moved).remove("bone:a");
    assert!(cache.selected_world(&source, "skeleton:a", &moved).is_err());
    // Another admitted source version cannot reuse an owner-identity entry.
    document["animationId"] = json!("animation:revised");
    let revised = load(&document);
    let revised_world = cache
        .selected_world(&revised, "skeleton:a", &poses)
        .unwrap();
    assert!(!Arc::ptr_eq(&a, &revised_world));
    assert_eq!(*a, *revised_world);
    let mut pressure = FrameHierarchyCache {
        bytes: MAX_BYTES,
        ..Default::default()
    };
    let p = pressure
        .selected_world(&source, "skeleton:a", &poses)
        .unwrap();
    let q = pressure
        .selected_world(&source, "skeleton:a", &poses)
        .unwrap();
    assert_eq!(*p, *q);
    assert!(!Arc::ptr_eq(&p, &q));
    assert!(pressure.values.is_empty());
    let mut entries = FrameHierarchyCache::default();
    for n in 0..4096u32 {
        entries.values.insert(
            Key::Exact(n.to_le_bytes().to_vec()),
            Entry {
                world: a.clone(),
                _owners: None,
            },
        );
    }
    entries
        .selected_world(&source, "skeleton:a", &poses)
        .unwrap();
    assert_eq!(entries.values.len(), 4096);
    let weak_source = Arc::downgrade(&source);
    let weak_poses = Arc::downgrade(&poses);
    drop(load);
    resources.clear();
    drop(source);
    drop(revised);
    drop(poses);
    drop(moved);
    assert!(weak_source.upgrade().is_some());
    assert!(weak_poses.upgrade().is_some());
    drop(cache);
    assert!(weak_source.upgrade().is_none());
    assert!(weak_poses.upgrade().is_none());
    std::fs::remove_file(root.join("source.json")).unwrap();
    std::fs::remove_dir(root).unwrap();
}
