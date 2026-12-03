use super::*;
use crate::gpu_wgpu::drawing::GpuMesh3D;
use crate::visual::draw::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use crate::*;
use sha2::{Digest, Sha256};
fn gpu() -> GpuMesh3D {
    GpuMesh3D {
        model: glam::Mat4::IDENTITY.to_cols_array_2d(),
        color: [1.; 4],
        alpha_cutoff: -1.,
        toon: [-1., 0., 0.],
        toon_shadow: [0.; 3],
        outline: [0.; 4],
        emissive: [0.; 3],
        material_factors: [0., -1., 1.],
    }
}
#[test]
fn mesh_upload_bounds_fields_missing_identity_and_error() {
    assert_eq!(std::mem::size_of::<GpuMesh3D>(), 148);
    let before = gpu();
    let mut after = before;
    after.color[0] = 0.5;
    assert_eq!(changed(Some(&before), &after), vec!["color"]);
    after.model[3][0] = 1.;
    assert_eq!(changed(Some(&before), &after), vec!["worldMatrix", "color"]);
    let mut capture = Capture::new(None, 1, 1, None);
    for _ in 0..300 {
        capture.instance(None, "buffer-write", None, &after, 148);
    }
    let result = capture.finish(&Err("\u{1}".repeat(200000))).unwrap();
    assert_eq!(result["events"].as_array().unwrap().len(), 256);
    assert_eq!(result["droppedEvents"], 44);
    assert_eq!(result["unattributedEvents"], 256);
    assert_eq!(result["error"].as_str().unwrap().chars().count(), 1024);
    assert_eq!(result["errorTruncated"], true);
    assert!(serde_json::to_vec(&result).unwrap().len() <= MAX_BYTES);
    let snapshot = json!({"payload":{"drawables":(0..300).map(|i|json!({"primitive":"mesh3d","id":format!("{i}{}","\u{1}".repeat(4000)),"objectId":"o","uploadMeshComponentId":"mesh","uploadMaterialComponentId":"mat"})).collect::<Vec<_>>()}});
    let mut capture = Capture::new(Some(&snapshot), 2, 2, None);
    assert!(capture.omitted > 0);
    for draw in snapshot["payload"]["drawables"].as_array().unwrap() {
        capture.instance(draw["id"].as_str(), "buffer-initialize", None, &after, 148);
    }
    let result = capture.finish(&Ok(false)).unwrap();
    assert_eq!(result["complete"], false);
    assert!(result["droppedEvents"].as_u64().unwrap() > 0);
    assert!(serde_json::to_vec(&result).unwrap().len() <= MAX_BYTES);
    assert_eq!(result["outcome"], "DEFERRED");
}
#[test]
fn mesh_upload_expired_activity_discards_events_and_releases_slot() {
    use std::sync::{Arc, mpsc};
    let port = Arc::new(renderer_diagnostics::Port::default());
    let owned = port.clone();
    let (tx, rx) = mpsc::channel();
    let thread =
        std::thread::spawn(move || owned.request(|request| tx.send(request).map_err(|_| ())));
    let request = rx.recv().unwrap();
    let mut capture = Capture::new(None, 1, 1, Some(request.activity()));
    capture.instance(None, "buffer-initialize", None, &gpu(), 148);
    assert_eq!(
        port.request(|_| panic!("busy dispatch")),
        Err("PLAYER_CONTROL_RENDERER_BUSY".into())
    );
    assert_eq!(
        thread.join().unwrap(),
        Err("PLAYER_CONTROL_RENDERER_TIMEOUT".into())
    );
    capture.instance(None, "buffer-write", None, &gpu(), 148);
    assert!(capture.events.is_empty());
    assert!(capture.finish(&Ok(true)).is_err());
    drop(request);
    assert!(
        port.request(|request| {
            request.fulfill(|| Ok(json!({"released":true})));
            Ok(())
        })
        .unwrap()["released"]
            .as_bool()
            .unwrap()
    );
}
#[test]
#[ignore = "actual GPU; scoped mesh upload calls, raw pixels and work equality"]
fn mesh_upload_actual_gpu_outputs_shared_settings_failure_and_device() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../artifacts/engine-functional/r17-mesh-upload-events")
        .join(format!(
            "gpu-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    fs::create_dir_all(&root).unwrap();
    let bytes = static_upload_events::tests::glb();
    fs::write(root.join("mesh.glb"), &bytes).unwrap();
    let hash = format!("{:x}", Sha256::digest(&bytes));
    image::RgbaImage::from_pixel(4, 4, image::Rgba([128, 128, 255, 255]))
        .save(root.join("normal.png"))
        .unwrap();
    let image_hash = format!(
        "{:x}",
        Sha256::digest(fs::read(root.join("normal.png")).unwrap())
    );
    let draw = |id: &str| json!({"id":format!("render:{id}"),"objectId":format!("object:{id}"),"uploadMeshComponentId":"mesh:component","uploadMaterialComponentId":"material:component","space":"3d","primitive":"mesh3d","visible":true,"layer":0,"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],"asset":{"id":"asset:mesh","kind":"mesh","projectPath":"mesh.glb","sourceHash":hash,"derivedHash":hash},"materialBinding":{"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":0.,"roughness":1.,"doubleSided":true,"normalTexture":{"id":"image:normal","kind":"image","projectPath":"normal.png","sourceHash":image_hash}}});
    let mut source = json!({"tick":9,"sessionId":"session:gpu-fixture","generation":1,"uploadProvenance":{"format":"native-player-upload-provenance/2","source":{"format":"native-scene-source-address/1","path":"scenes/controlled.game.json","sceneId":"scene:controlled","selection":null,"sourceSha256":"a".repeat(64),"sourceRevision":"b".repeat(64)}},"payload":{"drawables":[draw("a"),draw("b")],"lights":[],"resources":[],"cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,4],"rotation":[0,0,0,1],"scale":[1,1,1]},"verticalFovRadians":1.,"near":0.1,"far":100}]}});
    let render = |renderer: &mut Renderer, source: &Value, capture: Option<&Path>| {
        renderer.render(
            &snapshot_render_items(source).unwrap(),
            snapshot_camera(source, 128, 128),
            snapshot_scene3d(source, 128, 128).unwrap(),
            &root,
            capture,
        )
    };
    let arm = |r: &mut Renderer, s: &Value, n| {
        r.scene.mesh_upload_observation =
            Some(Capture::new(Some(s), r.graphics.device_generation, n, None))
    };
    let finish = |r: &mut Renderer, outcome: &Result<bool, String>| {
        r.scene
            .mesh_upload_observation
            .take()
            .unwrap()
            .finish(outcome)
            .unwrap()
    };
    let mut records = Vec::new();
    let mut normal = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    assert!(normal.scene.mesh_upload_observation.is_none());
    assert_eq!(
        render(&mut normal, &source, Some(&root.join("default.png"))),
        Ok(true)
    );
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    arm(&mut renderer, &source, 1);
    let outcome = render(&mut renderer, &source, Some(&root.join("observed.png")));
    assert_eq!(outcome, Ok(true));
    let cold = finish(&mut renderer, &outcome);
    let events = cold["events"].as_array().unwrap();
    assert_eq!(
        events
            .iter()
            .filter(|e| e["category"] == "mesh-instance")
            .count(),
        4
    );
    assert_eq!(
        events
            .iter()
            .filter(|e| e["category"] == "material-data-settings")
            .count(),
        2
    );
    assert_eq!(
        events
            .iter()
            .map(|e| e["payloadBytes"].as_u64().unwrap())
            .sum::<u64>(),
        4 * 148 + 2 * 16
    );
    assert_eq!(cold["unattributedEvents"], 0);
    for e in events {
        if e["category"] == "mesh-instance" {
            assert_eq!(e["meshComponentId"], "mesh:component");
            assert_eq!(e["materialComponentId"], "material:component");
            assert!(e["objectId"] == "object:a" || e["objectId"] == "object:b");
        } else {
            assert_eq!(e["attribution"], "SHARED_BINDING_NOT_UNIQUE_DRAW");
            assert_eq!(e["resources"][0]["contentSha256"], hash);
            assert_eq!(e["resources"][1]["contentSha256"], image_hash);
        }
        assert!(
            e.get("partIndex").is_none() && e.get("cacheKey").is_none() && e.get("slot").is_none()
        );
    }
    assert_eq!(
        fs::read(root.join("default.png")).unwrap(),
        fs::read(root.join("observed.png")).unwrap()
    );
    assert_eq!(
        serde_json::to_value(normal.scene.mesh_instances.work).unwrap(),
        serde_json::to_value(renderer.scene.mesh_instances.work).unwrap()
    );
    assert_eq!(
        serde_json::to_value(&normal.scene.material_images.work).unwrap(),
        serde_json::to_value(&renderer.scene.material_images.work).unwrap()
    );
    records.push(cold);
    arm(&mut renderer, &source, 2);
    let outcome = render(&mut renderer, &source, None);
    assert_eq!(finish(&mut renderer, &outcome)["events"], json!([]));
    source["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .reverse();
    arm(&mut renderer, &source, 3);
    let outcome = render(&mut renderer, &source, None);
    assert_eq!(finish(&mut renderer, &outcome)["events"], json!([]));
    source["payload"]["drawables"][0]["transform3d"]["position"][0] = json!(0.2);
    arm(&mut renderer, &source, 4);
    let outcome = render(&mut renderer, &source, None);
    let changed = finish(&mut renderer, &outcome);
    assert_eq!(changed["events"].as_array().unwrap().len(), 2);
    for e in changed["events"].as_array().unwrap() {
        assert_eq!(e["objectId"], "object:b");
        assert_eq!(e["changedOutputFields"], json!(["worldMatrix"]));
        assert_eq!(e["operation"], "buffer-write");
    }
    records.push(changed);
    source["payload"]["drawables"][0]["materialBinding"]["roughness"] = json!(0.4);
    arm(&mut renderer, &source, 5);
    let outcome = render(&mut renderer, &source, None);
    let changed = finish(&mut renderer, &outcome);
    assert_eq!(changed["events"].as_array().unwrap().len(), 2);
    for e in changed["events"].as_array().unwrap() {
        assert_eq!(e["changedOutputFields"], json!(["materialFactors"]));
    }
    records.push(changed);
    let items = snapshot_render_items(&source).unwrap();
    let before = renderer.scene.mesh_instances.work.output_uploads;
    let mut invalid = items.clone();
    if let RenderItem::Mesh3D(m) = &mut invalid[0] {
        let m = std::sync::Arc::make_mut(m);
        m.gpu.color[0] = f32::NAN;
    }
    arm(&mut renderer, &source, 6);
    let failed = renderer
        .scene
        .mesh_instances
        .prepare_observed(
            &invalid,
            &renderer.scene.resources.gpu.mesh_cache,
            &renderer.graphics.device,
            &renderer.graphics.queue,
            65536,
            renderer.scene.mesh_upload_observation.as_mut(),
        )
        .map(|_| true);
    assert!(failed.is_err());
    assert_eq!(finish(&mut renderer, &failed)["events"], json!([]));
    assert_eq!(renderer.scene.mesh_instances.work.output_uploads, before);
    let mut later = items.clone();
    if let RenderItem::Mesh3D(m) = &mut later[0] {
        let m = std::sync::Arc::make_mut(m);
        m.gpu.model[3][0] += 0.2;
    }
    arm(&mut renderer, &source, 7);
    renderer
        .scene
        .mesh_instances
        .prepare_observed(
            &later,
            &renderer.scene.resources.gpu.mesh_cache,
            &renderer.graphics.device,
            &renderer.graphics.queue,
            65536,
            renderer.scene.mesh_upload_observation.as_mut(),
        )
        .unwrap();
    let failed = finish(
        &mut renderer,
        &Err("controlled later renderer failure".into()),
    );
    assert_eq!(failed["outcome"], "FAILED");
    assert_eq!(failed["events"].as_array().unwrap().len(), 2);
    records.push(failed);
    renderer.scene.mesh_instances.clear();
    renderer.scene.material_images.clear();
    arm(&mut renderer, &source, 8);
    let outcome = render(&mut renderer, &source, None);
    assert_eq!(
        finish(&mut renderer, &outcome)["events"]
            .as_array()
            .unwrap()
            .len(),
        6
    );
    // Model the generation assigned by device_recovery::begin for one owner.
    // Creating two independent offscreen renderers alone starts both at generation 1;
    // this controlled boundary is not a physical device-loss recovery test.
    let mut recreated = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    recreated.graphics.device_generation = renderer.graphics.device_generation + 1;
    arm(&mut recreated, &source, 1);
    let outcome = render(&mut recreated, &source, None);
    let fresh = finish(&mut recreated, &outcome);
    assert_eq!(fresh["events"].as_array().unwrap().len(), 6);
    assert_ne!(
        fresh["context"]["deviceGeneration"],
        records[0]["context"]["deviceGeneration"]
    );
    records.push(fresh);
    fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","scope":"ACTUAL_GPU_WITH_CONTROLLED_SOURCE_METADATA","deviceGenerationScope":"CONTROLLED_SAME_OWNER_REPLACEMENT_NOT_PHYSICAL_DEVICE_LOSS","records":records,"coldBytes":624,"qualification":"NOT_RUN"})).unwrap()).unwrap();
    println!(
        "MESH_UPLOAD_ARTIFACT={}",
        root.join("result.json").display()
    );
}
