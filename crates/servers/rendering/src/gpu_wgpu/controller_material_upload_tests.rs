use crate::controller_upload_events::Capture;
use crate::visual::draw::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use crate::*;
use sha2::{Digest, Sha256};

#[test]
fn controller_material_versions_bounds_and_missing_metadata() {
    let mut old = Capture::new(None, 1, 1, None);
    old.material(0, 16, None);
    let old = old.finish(&Ok(true)).unwrap();
    assert_eq!(old["format"], "native-player-controller-upload-events/1");
    assert_eq!(old["events"], json!([]));
    assert!(
        old["excludes"]
            .as_array()
            .unwrap()
            .contains(&json!("controller-material-uploads"))
    );
    let mut new = Capture::new(None, 1, 1, None).with_materials();
    for _ in 0..300 {
        new.material(0, 64, Some(([4, 4, 0], true)));
    }
    let new = new.finish(&Err("x".repeat(2000))).unwrap();
    assert_eq!(new["format"], "native-player-controller-upload-events/2");
    assert_eq!(new["events"].as_array().unwrap().len(), 256);
    assert_eq!(new["droppedEvents"], 44);
    assert_eq!(new["unattributedEvents"], 256);
    assert_eq!(new["complete"], false);
    assert_eq!(new["errorTruncated"], true);
    assert_eq!(
        new["events"][0]["texture"],
        json!({"width":4,"height":4,"mipLevel":0,"colorSpace":"linear"})
    );
    assert!(serde_json::to_vec(&new).unwrap().len() <= 524288);
    assert!(
        !new["excludes"]
            .as_array()
            .unwrap()
            .contains(&json!("controller-material-uploads"))
    );
}

pub fn textured_glb(revised: bool) -> Vec<u8> {
    let original = static_upload_events::tests::glb();
    let n = u32::from_le_bytes(original[12..16].try_into().unwrap()) as usize;
    let mut doc: Value = serde_json::from_slice(&original[20..20 + n]).unwrap();
    doc["materials"][0]["extras"] = json!({"forgepilotPbr":{"version":1}});
    doc["materials"][0]["normalTexture"] = json!({"index":0});
    doc["materials"][0]["occlusionTexture"] = json!({"index":0});
    doc["materials"][0]["pbrMetallicRoughness"]["metallicRoughnessTexture"] = json!({"index":0});
    doc["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"] =
        json!([1., if revised { 0.25 } else { 1. }, 1., 1.]);
    let mut binary = original[28 + n..].to_vec();
    let offset = binary.len();
    binary.extend(bytemuck::cast_slice(&[1f32, 0., 0., 1.].repeat(3)));
    doc["buffers"][0]["byteLength"] = binary.len().into();
    doc["bufferViews"]
        .as_array_mut()
        .unwrap()
        .push(json!({"buffer":0,"byteOffset":offset,"byteLength":48}));
    doc["accessors"]
        .as_array_mut()
        .unwrap()
        .push(json!({"bufferView":4,"componentType":5126,"count":3,"type":"VEC4"}));
    for primitive in doc["meshes"][0]["primitives"].as_array_mut().unwrap() {
        primitive["attributes"]["TANGENT"] = 3.into();
    }
    let mut text = serde_json::to_vec(&doc).unwrap();
    while text.len() % 4 != 0 {
        text.push(b' ');
    }
    let mut tail = (binary.len() as u32).to_le_bytes().to_vec();
    tail.extend(b"BIN\0");
    tail.extend(binary);
    let mut bytes = b"glTF".to_vec();
    bytes.extend(2u32.to_le_bytes());
    bytes.extend(((20 + text.len() + tail.len()) as u32).to_le_bytes());
    bytes.extend((text.len() as u32).to_le_bytes());
    bytes.extend(b"JSON");
    bytes.extend(text);
    bytes.extend(tail);
    bytes
}

#[test]
#[ignore = "actual GPU; explicit borrowed controller material upload and pixel parity"]
fn controller_material_actual_gpu_borrowed_geometry_mips_parity_failure_and_device() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../artifacts/engine-functional/r17-controller-material-upload")
        .join(format!(
            "gpu-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    fs::create_dir_all(&root).unwrap();
    let raw = textured_glb(false);
    fs::write(root.join("mesh.glb"), &raw).unwrap();
    let hash = format!("{:x}", Sha256::digest(&raw));
    let model = static_mesh_gpu::read_model("mesh.glb", &root, Some(&hash)).unwrap();
    let source = json!({"sessionId":"session:material-test","generation":1,"tick":7,"payload":{"activeSceneId":"scene:material-test","controller":{"observation":{"revision":"revision:one"},"catalog":{"controllerPath":"animations/controllers.json","controllerHash":"a".repeat(64),"basePath":"animations/base.json","baseHash":"b".repeat(64),"parts":[{"resource":"mesh:material-test","sourceHash":hash,"skinId":"skin:material-test","animationPath":"animations/source.json","animationHash":"c".repeat(64)}]}}}});
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    assert_ne!(
        renderer.graphics.adapter_info.device_type,
        wgpu::DeviceType::Cpu
    );
    let original = static_mesh_gpu::upload(
        &renderer.graphics.device,
        &renderer.graphics.queue,
        &renderer.sprite_bind_group_layout,
        &renderer.material_data_layout,
        &renderer.white_texture,
        &model,
    )
    .unwrap();
    let geometry = original
        .parts
        .iter()
        .map(|p| p.geometry.clone())
        .collect::<Vec<_>>();
    let upload = |r: &Renderer,
                  m: &static_glb::StaticModel,
                  g: &[crate::gpu_wgpu::drawing::MeshGeometry],
                  capture: &mut Capture| {
        static_mesh_gpu::upload_with_geometry_observed(
            &r.graphics.device,
            &r.graphics.queue,
            &r.sprite_bind_group_layout,
            &r.material_data_layout,
            &r.white_texture,
            m,
            g,
            Some((capture, 0)),
        )
    };
    let mut trace = Capture::new(Some(&source), 1, 1, None).with_materials();
    let observed = upload(&renderer, &model, &geometry, &mut trace).unwrap();
    let cold = trace.finish(&Ok(true)).unwrap();
    let events = cold["events"].as_array().unwrap();
    assert_eq!(events.len(), 7);
    assert_eq!(
        events
            .iter()
            .map(|e| e["payloadBytes"].as_u64().unwrap())
            .sum::<u64>(),
        168 + crate::material_data_binding::SETTINGS_BYTES as u64
    );
    for space in ["srgb", "linear"] {
        let mips = events
            .iter()
            .filter(|e| e["texture"]["colorSpace"] == space)
            .collect::<Vec<_>>();
        assert_eq!(
            mips.iter()
                .map(|e| e["payloadBytes"].as_u64().unwrap())
                .collect::<Vec<_>>(),
            vec![64, 16, 4]
        );
        for (e, (size, level)) in mips.iter().zip([(4, 0), (2, 1), (1, 2)]) {
            assert_eq!(e["texture"]["width"], size);
            assert_eq!(e["texture"]["height"], size);
            assert_eq!(e["texture"]["mipLevel"], level);
            assert_eq!(e["operation"], "texture-write");
        }
    }
    assert_eq!(
        events
            .iter()
            .filter(|e| e["category"] == "controller-material-settings"
                && e["payloadBytes"] == crate::material_data_binding::SETTINGS_BYTES
                && e["operation"] == "buffer-initialize")
            .count(),
        1
    );
    assert_eq!(cold["unattributedEvents"], 0);
    for event in events {
        assert_eq!(event["resources"][0]["resource"], "mesh:material-test");
        assert_eq!(event["resources"][0]["contentSha256"], hash);
        assert_eq!(event["instanceId"], Value::Null);
        for key in [
            "part", "image", "material", "slot", "buffer", "index", "channel",
        ] {
            assert!(event.get(key).is_none());
        }
    }
    assert!(
        observed
            .parts
            .iter()
            .zip(&geometry)
            .all(|(p, b)| p.geometry.buffer == b.buffer && p.geometry.bytes == b.bytes)
    );
    assert_eq!(
        observed.gpu_bytes,
        static_mesh_gpu::material_gpu_bytes(&model).unwrap()
    );
    assert_eq!(
        observed.gpu_bytes,
        168 + crate::material_data_binding::SETTINGS_BYTES as u64
    );
    let snapshot = json!({"payload":{"drawables":[{"id":"mesh:draw","objectId":"object:draw","space":"3d","primitive":"mesh3d","visible":true,"layer":0,"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],"asset":{"id":"mesh:material-test","kind":"mesh","projectPath":"mesh.glb","sourceHash":hash,"derivedHash":hash}}],"lights":[],"resources":[],"cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,4],"rotation":[0,0,0,1],"scale":[1,1,1]},"verticalFovRadians":1.,"near":0.1,"far":100}]}});
    let items = snapshot_render_items(&snapshot).unwrap();
    let key = if let RenderItem::Mesh3D(m) = &items[0] {
        m.cache_key.clone()
    } else {
        panic!("mesh")
    };
    let render = |r: &mut Renderer, name: &str| {
        r.render(
            &items,
            snapshot_camera(&snapshot, 128, 128),
            snapshot_scene3d(&snapshot, 128, 128).unwrap(),
            &root,
            Some(&root.join(name)),
        )
    };
    renderer
        .scene
        .resources
        .gpu
        .mesh_cache
        .insert(key.clone(), original);
    assert_eq!(render(&mut renderer, "normal.png"), Ok(true));
    renderer
        .scene
        .resources
        .gpu
        .mesh_cache
        .insert(key, observed);
    assert_eq!(render(&mut renderer, "observed.png"), Ok(true));
    assert_eq!(
        fs::read(root.join("normal.png")).unwrap(),
        fs::read(root.join("observed.png")).unwrap()
    );
    let visible = image::open(root.join("observed.png"))
        .unwrap()
        .to_rgba8()
        .pixels()
        .filter(|p| p[1] > p[0].saturating_add(20))
        .count();
    assert!(visible > 100);
    let mut old = Capture::new(Some(&source), 1, 2, None);
    upload(&renderer, &model, &geometry, &mut old).unwrap();
    assert_eq!(old.finish(&Ok(true)).unwrap()["events"], json!([]));
    let mut invalid = Capture::new(Some(&source), 1, 3, None).with_materials();
    let failure = upload(&renderer, &model, &[], &mut invalid);
    assert!(failure.is_err());
    assert_eq!(
        invalid.finish(&Err("geometry".into())).unwrap()["events"],
        json!([])
    );
    // Invalid model admission rejects before issuing any device calls.
    let mut bad = static_glb::decode(&raw).unwrap();
    bad.parts[1].texture.as_mut().unwrap().image = 999;
    let mut late = Capture::new(Some(&source), 1, 4, None).with_materials();
    let failure = upload(&renderer, &bad, &geometry, &mut late);
    assert!(failure.is_err());
    let late = late.finish(&failure.map(|_| true)).unwrap();
    assert_eq!(late["outcome"], "FAILED");
    // Admission computes texture budget first, so malformed image references fail before writes.
    assert_eq!(late["events"], json!([]));
    let mut later = Capture::new(Some(&source), 1, 5, None).with_materials();
    upload(&renderer, &model, &geometry, &mut later).unwrap();
    let failed = render(&mut renderer, "missing/fail.png");
    assert!(failed.is_err());
    let failed = later.finish(&failed).unwrap();
    assert_eq!(failed["events"], cold["events"]);
    assert_eq!(failed["outcome"], "FAILED");
    let revised_raw = textured_glb(true);
    let revised_hash = format!("{:x}", Sha256::digest(&revised_raw));
    assert_ne!(revised_hash, hash);
    fs::write(root.join("revised.glb"), &revised_raw).unwrap();
    let revised = static_mesh_gpu::read_model("revised.glb", &root, Some(&revised_hash)).unwrap();
    let mut revised_source = source.clone();
    revised_source["payload"]["controller"]["catalog"]["parts"][0]["sourceHash"] =
        revised_hash.clone().into();
    let mut changed = Capture::new(Some(&revised_source), 1, 6, None).with_materials();
    let revised_binding = upload(&renderer, &revised, &geometry, &mut changed).unwrap();
    let changed = changed.finish(&Ok(true)).unwrap();
    assert_eq!(changed["events"].as_array().unwrap().len(), 7);
    for event in changed["events"].as_array().unwrap() {
        assert_eq!(event["resources"][0]["contentSha256"], revised_hash);
    }
    let key = if let RenderItem::Mesh3D(m) = &items[0] {
        m.cache_key.clone()
    } else {
        unreachable!()
    };
    renderer
        .scene
        .resources
        .gpu
        .mesh_cache
        .insert(key, revised_binding);
    assert_eq!(render(&mut renderer, "revised.png"), Ok(true));
    assert_ne!(
        fs::read(root.join("revised.png")).unwrap(),
        fs::read(root.join("observed.png")).unwrap()
    );
    let replacement = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let fresh = static_mesh_gpu::upload(
        &replacement.graphics.device,
        &replacement.graphics.queue,
        &replacement.sprite_bind_group_layout,
        &replacement.material_data_layout,
        &replacement.white_texture,
        &model,
    )
    .unwrap();
    let fresh_geometry = fresh
        .parts
        .iter()
        .map(|p| p.geometry.clone())
        .collect::<Vec<_>>();
    let mut second = Capture::new(Some(&source), 2, 1, None).with_materials();
    upload(&replacement, &model, &fresh_geometry, &mut second).unwrap();
    let second = second.finish(&Ok(true)).unwrap();
    assert_eq!(second["events"], cold["events"]);
    assert_eq!(second["context"]["deviceGeneration"], 2);
    let path = root.join("observations.json");
    fs::write(&path,serde_json::to_vec_pretty(&json!({"cold":cold,"failedAfterCalls":failed,"invalidReference":late,"changedMaterialContent":changed,"replacementDevice":second,"visiblePixels":visible,"pixelsEqual":true,"adapter":format!("{:?}",renderer.graphics.adapter_info),"scope":"ACTUAL_GPU_CONTROLLED_METADATA_AND_REAL_MODEL_CONTENT_REVISION_NOT_AUTHENTICATED_CONTROLLER_CATALOG_OR_PHYSICAL_DEVICE_LOSS","qualification":"NOT_RUN"})).unwrap()).unwrap();
    println!("CONTROLLER_MATERIAL_ARTIFACT={}", path.display());
}
