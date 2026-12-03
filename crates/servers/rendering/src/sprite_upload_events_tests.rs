use super::*;
use crate::gpu_wgpu::drawing::GpuSprite;
use crate::visual::draw::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use crate::*;

#[test]
fn upload_event_bounds_identity_and_derived_fields_are_explicit() {
    let mut trace = Capture::new(None, 4, 7, None);
    for _ in 0..300 {
        trace.record(None, "buffer-write", "sprite-affine", &["basis"], 16);
    }
    let result = trace.finish(&Ok(false)).unwrap();
    assert_eq!(result["events"].as_array().unwrap().len(), 256);
    assert_eq!(result["droppedEvents"], 44);
    assert_eq!(result["complete"], false);
    assert_eq!(result["unattributedEvents"], 256);
    assert_eq!(result["outcome"], "DEFERRED");
    assert_eq!(result["context"]["sourceTick"], Value::Null);
    assert!(serde_json::to_vec(&result).unwrap().len() <= MAX_BYTES);
    let hostile = Identity {
        render: "\u{1}".repeat(4096),
        object: "\"".repeat(4096),
        component: Some("\\".repeat(4096)),
    };
    let mut trace = Capture::new(None, 1, 2, None);
    for _ in 0..256 {
        trace.record(
            Some(&hostile),
            "buffer-write",
            "sprite-instance",
            &["tint"],
            64,
        );
    }
    let result = trace
        .finish(&Err("later-render-stage-failed".into()))
        .unwrap();
    assert_eq!(result["outcome"], "FAILED");
    assert!(result["droppedEvents"].as_u64().unwrap() > 0);
    assert!(serde_json::to_vec(&result).unwrap().len() <= MAX_BYTES);
    let mut gpu = GpuSprite {
        position: [0.; 2],
        size: [1.; 2],
        layer: 0.,
        rotation: 0.,
        tint: [1.; 4],
        pivot: [0.5; 2],
        uv_origin: [0.; 2],
        uv_size: [1.; 2],
    };
    let original = gpu;
    gpu.position[0] = -0.;
    assert_eq!(changed(Some(&original), &gpu), vec!["position"]);
    assert!(identity(&json!({"id":"draw","objectId":"object"}), false).is_none());
    assert!(identity(&json!({"id":"x".repeat(4097),"objectId":"object"}), true).is_none());
}

#[test]
#[ignore = "actual GPU; explicit sprite upload observation and pixel equivalence"]
fn upload_events_actual_gpu_default_stable_changed_reorder_and_recreation() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../artifacts/engine-functional/r17-sprite-upload-events")
        .join(format!(
            "gpu-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    fs::create_dir_all(&root).unwrap();
    image::RgbaImage::from_pixel(4, 4, image::Rgba([255, 255, 255, 255]))
        .save(root.join("white.png"))
        .unwrap();
    let snapshot = json!({"sessionId":"session:fixture","generation":3,"tick":7,
        "uploadProvenance":{"source":{"format":"native-scene-source-address/1","selection":null,"sceneId":"scene:fixture","path":"scenes/main.game.json","sourceSha256":"a".repeat(64),"sourceRevision":"fixture:revision"}},
        "payload":{"cameras":[],"lights":[],"drawables":(0..64).map(|i|json!({"id":format!("render:sprite-{i}"),"objectId":format!("fixture:sprite-{i}"),"uploadComponentId":"instance:sprite2d","space":"2d","primitive":"sprite2d","visible":true,"layer":i%3,
        "transform2d":{"position":[(i%8)as f64*2.-7.,(i/8)as f64*2.-7.],"rotation":0,"scale":[1,1]},"size":[1.5,1.5],"pivot":[0.5,0.5],"tint":[1,1,1,1],"filter":"nearest","asset":{"projectPath":"white.png"}})).collect::<Vec<_>>()}});
    let mut items = snapshot_render_items(&snapshot).unwrap();
    let camera = snapshot_camera(&snapshot, 128, 128);
    let scene = snapshot_scene3d(&snapshot, 128, 128).unwrap();
    let mut default = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    assert!(
        default
            .render(
                &items,
                camera,
                scene,
                &root,
                Some(&root.join("default.png"))
            )
            .unwrap()
    );
    assert!(default.scene.sprite_instances.observation.is_none());
    let work = default.scene.sprite_instances.work;
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let mut records = Vec::new();
    renderer.scene.sprite_instances.observation = Some(Capture::new(
        Some(&snapshot),
        renderer.graphics.device_generation,
        1,
        None,
    ));
    let result = renderer.render(
        &items,
        camera,
        scene,
        &root,
        Some(&root.join("observed.png")),
    );
    assert_eq!(result, Ok(true));
    let cold = renderer
        .scene
        .sprite_instances
        .observation
        .take()
        .unwrap()
        .finish(&result)
        .unwrap();
    assert_eq!(cold["events"].as_array().unwrap().len(), 128);
    assert_eq!(cold["complete"], true);
    assert_eq!(cold["unattributedEvents"], 0);
    assert_eq!(
        cold["events"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["payloadBytes"].as_u64().unwrap())
            .sum::<u64>(),
        5120
    );
    assert_eq!(renderer.scene.sprite_instances.work, work);
    assert_eq!(
        fs::read(root.join("default.png")).unwrap(),
        fs::read(root.join("observed.png")).unwrap()
    );
    records.push(cold);
    renderer.scene.sprite_instances.observation = Some(Capture::new(
        Some(&snapshot),
        renderer.graphics.device_generation,
        2,
        None,
    ));
    let result = renderer.render(&items, camera, scene, &root, None);
    let stable = renderer
        .scene
        .sprite_instances
        .observation
        .take()
        .unwrap()
        .finish(&result)
        .unwrap();
    assert!(stable["events"].as_array().unwrap().is_empty());
    assert_eq!(renderer.scene.sprite_instances.work, work);
    records.push(stable);
    let RenderItem::Sprite(sprite) = &mut items[0] else {
        panic!()
    };
    let changed_id = sprite.upload_identity.as_ref().unwrap().render.clone();
    sprite.gpu.tint = [1., 0., 0., 0.5];
    sprite.affine_basis = Some([1., 0.25, 0., 1.]);
    renderer.scene.sprite_instances.observation = Some(Capture::new(
        Some(&snapshot),
        renderer.graphics.device_generation,
        3,
        None,
    ));
    let result = renderer.render(
        &items,
        camera,
        scene,
        &root,
        Some(&root.join("changed.png")),
    );
    let changed = renderer
        .scene
        .sprite_instances
        .observation
        .take()
        .unwrap()
        .finish(&result)
        .unwrap();
    let events = changed["events"].as_array().unwrap();
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["renderId"], changed_id);
    assert_eq!(events[0]["changedOutputFields"], json!(["tint"]));
    assert_eq!(
        events[0]["sourceDependencies"],
        json!([{"componentType":"render:sprite2d","field":"tint"}])
    );
    assert_eq!(events[1]["category"], "sprite-affine");
    assert_eq!(events[1]["changedOutputFields"], json!(["basis"]));
    assert!(
        !events[1]["unresolvedDependencies"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert_eq!(changed["context"]["sourceTick"], 7);
    assert_eq!(changed["context"]["renderAttempt"], 3);
    assert_eq!(
        renderer.scene.sprite_instances.work.output_uploads - work.output_uploads,
        2
    );
    records.push(changed);
    let RenderItem::Sprite(sprite) = &mut items[0] else {
        panic!()
    };
    sprite.gpu.tint = [0., 1., 0., 1.];
    renderer.scene.sprite_instances.observation = Some(Capture::new(
        Some(&snapshot),
        renderer.graphics.device_generation,
        31,
        None,
    ));
    let failed = renderer.render(
        &items,
        camera,
        scene,
        &root,
        Some(&root.join("absent/capture.png")),
    );
    assert!(failed.is_err());
    let retained = renderer
        .scene
        .sprite_instances
        .observation
        .take()
        .unwrap()
        .finish(&failed)
        .unwrap();
    assert_eq!(retained["outcome"], "FAILED");
    assert_eq!(retained["events"].as_array().unwrap().len(), 1);
    assert_eq!(
        retained["events"][0]["changedOutputFields"],
        json!(["tint"])
    );
    records.push(retained);
    assert!(
        renderer
            .render(
                &items,
                camera,
                scene,
                &root,
                Some(&root.join("after-failed-capture.png"))
            )
            .unwrap()
    );
    items.reverse();
    renderer.scene.sprite_instances.observation = Some(Capture::new(
        Some(&snapshot),
        renderer.graphics.device_generation,
        4,
        None,
    ));
    let result = renderer.render(&items, camera, scene, &root, None);
    let reordered = renderer
        .scene
        .sprite_instances
        .observation
        .take()
        .unwrap()
        .finish(&result)
        .unwrap();
    let RenderItem::Sprite(first) = &items[0] else {
        panic!()
    };
    assert_eq!(
        reordered["events"][0]["renderId"],
        first.upload_identity.as_ref().unwrap().render
    );
    records.push(reordered);
    assert!(renderer.render(&[], camera, scene, &root, None).unwrap());
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 0);
    let mut rebuilt = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    rebuilt.scene.sprite_instances.observation = Some(Capture::new(
        Some(&snapshot),
        rebuilt.graphics.device_generation,
        5,
        None,
    ));
    let result = rebuilt.render(
        &items,
        camera,
        scene,
        &root,
        Some(&root.join("rebuilt.png")),
    );
    let fresh = rebuilt
        .scene
        .sprite_instances
        .observation
        .take()
        .unwrap()
        .finish(&result)
        .unwrap();
    assert_eq!(fresh["events"].as_array().unwrap().len(), 128);
    records.push(fresh);
    assert_eq!(
        fs::read(root.join("after-failed-capture.png")).unwrap(),
        fs::read(root.join("rebuilt.png")).unwrap()
    );
    fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","records":records,"scope":"actual GPU calls with synthetic detached provenance; not compiler/raw-source or live control qualification","qualification":"NOT_RUN"})).unwrap()).unwrap();
    println!("R17_SPRITE_UPLOAD_GPU {}", root.display());
}
