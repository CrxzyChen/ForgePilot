use super::*;
use serde_json::json;
use std::sync::mpsc;
use std::time::Duration;
#[test]
fn background_animation_versions_reuse_cancel_and_failure() {
    let root = std::env::temp_dir().join(format!("cold-animation-{}", std::process::id()));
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
    // One dependency batch contains two model versions and a repeated binding.
    std::fs::write(root.join("second.glb"), &model).unwrap();
    let mut second = snapshot["payload"]["drawables"][0].clone();
    second["id"] = json!("draw:second");
    second["asset"]["projectPath"] = json!("second.glb");
    snapshot["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .push(second.clone());
    second["id"] = json!("draw:duplicate");
    snapshot["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .push(second);
    let items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
    let mut resources = Resources::default();
    resources.enable_background();
    let (tx, rx) = mpsc::channel();
    resources.set_wake(Arc::new(move || {
        let _ = tx.send(());
    }));
    assert!(!resources.prepare(&root, &items).unwrap());
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(resources.prepare(&root, &items).unwrap());
    assert_eq!(
        (resources.work.source_reads, resources.work.mesh_reads),
        (1, 2)
    );
    assert_eq!(resources.bindings.residency()["prepared"], 2);
    resources.retain(&root, &[]).unwrap();
    assert!(resources.prepare(&root, &[]).unwrap());
    resources.retain(&root, &items).unwrap();
    assert!(resources.prepare(&root, &items).unwrap());
    assert_eq!(
        (resources.work.source_reads, resources.work.mesh_reads),
        (1, 2)
    );
    assert_eq!(resources.cold.as_ref().unwrap().work.submitted, 1);
    for _ in 0..20 {
        assert!(resources.prepare(&root, &items).unwrap());
    }
    assert_eq!(resources.cold.as_ref().unwrap().work.submitted, 1);
    assert_eq!(resources.bindings.residency()["prepared"], 2);
    let mut invalid = snapshot.clone();
    invalid["payload"]["drawables"][0]["animation"]["sourceHash"] = json!("0".repeat(64));
    let invalid = crate::visual::snapshot::snapshot_render_items(&invalid).unwrap();
    assert!(!resources.prepare(&root, &invalid).unwrap());
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(
        resources
            .prepare(&root, &invalid)
            .unwrap_err()
            .contains("HASH_MISMATCH")
    );
    resources.clear();
    assert_eq!(resources.residency()["sources"], 0);
    assert_eq!(resources.bindings.residency()["entries"], 0);
    let (release, hold) = mpsc::channel();
    let (started, start) = mpsc::channel();
    assert!(
        resources
            .cold
            .as_mut()
            .unwrap()
            .poll("old-version", move || {
                started.send(()).unwrap();
                hold.recv().unwrap();
                Err("STALE_FAILURE".into())
            })
            .unwrap()
            .is_none()
    );
    start.recv_timeout(Duration::from_secs(5)).unwrap();
    resources.cancel_preparation();
    release.send(()).unwrap();
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(!resources.prepare(&root, &items).unwrap());
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(resources.prepare(&root, &items).unwrap());
    assert_eq!(resources.cold.as_ref().unwrap().work.discarded, 1);
    resources.clear();
    resources.bindings = crate::animation_binding_cache::Cache::pressure();
    resources.bindings.require_prepared();
    assert!(!resources.prepare(&root, &items).unwrap());
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(
        resources
            .prepare(&root, &items)
            .unwrap_err()
            .contains("PREPARE_BUDGET_EXCEEDED")
    );
    assert_eq!(resources.residency()["sources"], 0);
    resources.clear();
    std::fs::remove_dir_all(root).unwrap();
}
