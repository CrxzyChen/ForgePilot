use super::*;
use crate::static_upload_events::Capture;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};

fn observed(r: &mut Renderer, s: &Value, root: &Path, png: Option<&Path>) -> Value {
    r.scene.static_upload_observation = Some(Capture::new(
        Some(s),
        r.graphics.device_generation,
        s["tick"].as_u64().unwrap(),
        None,
    ));
    r.configure_scene_output(Some(s)).unwrap();
    let result = r.render(
        &snapshot_render_items(s).unwrap(),
        snapshot_camera(s, 64, 64),
        snapshot_scene3d(s, 64, 64).unwrap(),
        root,
        png,
    );
    assert_eq!(result, Ok(true));
    r.scene
        .static_upload_observation
        .take()
        .unwrap()
        .finish(&result)
        .unwrap()
}
fn events(v: &Value) -> &[Value] {
    v["events"].as_array().unwrap()
}
fn start(r: &mut Renderer) {
    r.scene.static_upload_observation =
        Some(Capture::new(None, r.graphics.device_generation, 1, None));
}
fn finish(r: &mut Renderer, outcome: Result<bool, String>) -> Value {
    r.scene
        .static_upload_observation
        .take()
        .unwrap()
        .finish(&outcome)
        .unwrap()
}

#[test]
#[ignore = "actual GPU and private selected-animation fixture; static prototype CPU calls"]
fn animation_static_upload_actual_calls_cache_revision_failure_and_device() {
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_SELECTED_RESIDENCY_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = PathBuf::from(manifest["root"].as_str().unwrap());
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(manifest["snapshot"].as_str().unwrap()).unwrap())
            .unwrap();
    let output = PathBuf::from(std::env::var("AIGAME_SELECTED_RESIDENCY_OUTPUT").unwrap());
    std::fs::create_dir_all(&output).unwrap();
    let mut s = selected_actor(&snapshot, 40.);
    let mut r = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert_ne!(r.graphics.adapter_info.device_type, wgpu::DeviceType::Cpu);
    let cold = observed(&mut r, &s, &root, Some(&output.join("observed.png")));
    std::fs::write(
        output.join("cold.json"),
        serde_json::to_vec_pretty(&cold).unwrap(),
    )
    .unwrap();
    println!(
        "FRAME_UPLOAD_ARTIFACT={}",
        output.join("cold.json").display()
    );
    assert_eq!(
        events(&cold).len(),
        8,
        "four actual immutable prototypes must each report vertex and material initialization"
    );
    for draw in s["payload"]["drawables"].as_array().unwrap() {
        let asset = &draw["asset"];
        let path = asset["projectPath"].as_str().unwrap();
        let bytes = std::fs::read(root.join(path)).unwrap();
        assert_eq!(hash(&bytes), asset["sourceHash"]);
        let model = crate::static_glb::decode(&bytes).unwrap();
        assert_eq!(model.parts.len(), 1);
        for (category, size) in [
            ("static-mesh-vertices", model.parts[0].vertices.len() * 60),
            (
                "static-mesh-material-settings",
                crate::material_data_binding::SETTINGS_BYTES,
            ),
        ] {
            let found: Vec<_> = events(&cold)
                .iter()
                .filter(|e| e["resource"]["path"] == path && e["category"] == category)
                .collect();
            assert_eq!(found.len(), 1);
            let e = found[0];
            assert_eq!(e["payloadBytes"], size);
            assert_eq!(e["resource"]["contentSha256"], asset["sourceHash"]);
            assert!(e["resource"]["unavailable"].is_null());
            assert!(e["texture"].is_null());
            assert_eq!(e["operation"], "buffer-initialize");
        }
    }
    // A separate cold device with capture disabled establishes identical pixels.
    let mut plain = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    plain.configure_scene_output(Some(&s)).unwrap();
    plain
        .render(
            &snapshot_render_items(&s).unwrap(),
            snapshot_camera(&s, 64, 64),
            snapshot_scene3d(&s, 64, 64).unwrap(),
            &root,
            Some(&output.join("unobserved.png")),
        )
        .unwrap();
    assert_eq!(
        image::open(output.join("observed.png"))
            .unwrap()
            .into_rgba8(),
        image::open(output.join("unobserved.png"))
            .unwrap()
            .into_rgba8()
    );
    drop(plain);
    let same = observed(&mut r, &s, &root, None);
    assert!(events(&same).is_empty());
    s["tick"] = 151.into();
    let held = observed(&mut r, &s, &root, None);
    assert!(events(&held).is_empty());
    s["tick"] = 154.into();
    let warm = observed(&mut r, &s, &root, None);
    assert!(events(&warm).is_empty());
    let source_path = root.join(
        s["payload"]["drawables"][0]["animation"]["sourcePath"]
            .as_str()
            .unwrap(),
    );
    let original_source = std::fs::read(&source_path).unwrap();
    let mut changed_source = original_source.clone();
    changed_source.push(b'\n');
    std::fs::write(&source_path, &changed_source).unwrap();
    for draw in s["payload"]["drawables"].as_array_mut().unwrap() {
        draw["animation"]["sourceHash"] = hash(&changed_source).into();
    }
    let source_revision = observed(&mut r, &s, &root, None);
    assert!(events(&source_revision).is_empty());
    // Re-admit a valid GLB with different JSON whitespace and unchanged geometry.
    let mesh_path = root.join(
        s["payload"]["drawables"][0]["asset"]["projectPath"]
            .as_str()
            .unwrap(),
    );
    let original_mesh = std::fs::read(&mesh_path).unwrap();
    let mut glb = gltf::binary::Glb::from_slice(&original_mesh).unwrap();
    let mut text = glb.json.to_vec();
    text.extend_from_slice(b"    ");
    glb.json = std::borrow::Cow::Owned(text);
    let changed_mesh = glb.to_vec().unwrap();
    assert_ne!(hash(&changed_mesh), hash(&original_mesh));
    std::fs::write(&mesh_path, &changed_mesh).unwrap();
    s["payload"]["drawables"][0]["asset"]["sourceHash"] = hash(&changed_mesh).into();
    let mesh_revision = observed(&mut r, &s, &root, None);
    assert_eq!(events(&mesh_revision).len(), 2);
    assert!(
        events(&mesh_revision)
            .iter()
            .all(|e| e["resource"]["contentSha256"] == hash(&changed_mesh))
    );
    // A fresh owner cannot admit changed bytes under the old hash.
    let mut invalid = s.clone();
    invalid["payload"]["drawables"][0]["asset"]["sourceHash"] = hash(&original_mesh).into();
    let mut rejected = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    start(&mut rejected);
    let err = render(&mut rejected, &invalid, &root).unwrap_err();
    let invalid = finish(&mut rejected, Err(err));
    assert!(events(&invalid).is_empty());
    drop(rejected);
    // Release all draw resources; next use really uploads the four prototypes again.
    let mut empty = s.clone();
    empty["payload"]["drawables"] = json!([]);
    observed(&mut r, &empty, &root, None);
    let released = observed(&mut r, &s, &root, None);
    assert_eq!(events(&released).len(), 8);
    r.graphics.health.destroy(&r.graphics.device);
    let mut recovery = crate::device_recovery::Recovery::default();
    recovery.begin(r).unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut r = loop {
        if let Some(r) = recovery.poll().unwrap() {
            break r;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(10));
    };
    let recreated = observed(&mut r, &s, &root, None);
    assert_eq!(events(&recreated).len(), 8);
    assert_eq!(recreated["context"]["deviceGeneration"], 2);
    std::fs::write(&source_path, original_source).unwrap();
    std::fs::write(&mesh_path, original_mesh).unwrap();
    // Synthetic material fixture: same sampler/sRGB image shares a mip chain;
    // linear normal-map use requires its own chain. No invented file identity.
    let mut model = crate::static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
    assert_eq!(model.parts.len(), 2);
    model.images[0] = image::RgbaImage::from_pixel(2, 2, image::Rgba([40, 220, 80, 255]));
    for part in &mut model.parts {
        part.normal_texture = part.texture.clone();
    }
    model.texture_mips =
        crate::content::mip::Prepared::for_model(&model.parts, &model.images, 256 * 1024 * 1024)
            .unwrap();
    let synthetic_hash = hash(b"synthetic-textured-prototype");
    start(&mut r);
    r.preparation()
        .animation_static_binding(&model, &synthetic_hash)
        .unwrap();
    let textured = finish(&mut r, Ok(true));
    assert_eq!(events(&textured).len(), 8);
    assert_eq!(textured["unavailableResourceEvents"], 8);
    assert!(
        events(&textured)
            .iter()
            .all(|e| e["resource"]["path"].is_null()
                && e["resource"]["contentSha256"].is_null()
                && e["resource"]["unavailable"] == "RESOURCE_PATH_UNAVAILABLE")
    );
    let textures: Vec<_> = events(&textured)
        .iter()
        .filter(|e| e["category"] == "static-mesh-texture")
        .collect();
    assert_eq!(textures.len(), 4);
    for color in ["srgb", "linear"] {
        for (mip, bytes) in [(0, 16), (1, 4)] {
            assert_eq!(
                textures
                    .iter()
                    .filter(|e| e["texture"]["colorSpace"] == color
                        && e["texture"]["mipLevel"] == mip
                        && e["payloadBytes"] == bytes)
                    .count(),
                1
            );
        }
    }
    start(&mut r);
    r.preparation()
        .animation_static_binding(&model, &synthetic_hash)
        .unwrap();
    let shared = finish(&mut r, Ok(true));
    assert!(events(&shared).is_empty());
    r.scene.resources.gpu.static_mesh_budget = 0;
    start(&mut r);
    let err = r
        .preparation()
        .animation_static_binding(&model, &hash(b"budget-rejected"))
        .unwrap_err();
    assert_eq!(err, "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED");
    let budget = finish(&mut r, Err(err));
    assert!(events(&budget).is_empty());
    r.scene.resources.gpu.static_mesh_budget = crate::static_mesh_gpu::STATIC_MESH_GPU_BUDGET;
    // First sRGB mip chain succeeds before the oversized normal texture fails.
    let oversized = r.graphics.device.limits().max_texture_dimension_2d + 1;
    model.images.push(image::RgbaImage::new(oversized, 1));
    model.parts[0].normal_texture.as_mut().unwrap().image = 1;
    start(&mut r);
    let err = r
        .preparation()
        .animation_static_binding(&model, &hash(b"partial-failure"))
        .unwrap_err();
    assert_eq!(err, "GLB texture exceeds device limit");
    let partial = finish(&mut r, Err(err));
    assert_eq!(events(&partial).len(), 2);
    assert!(
        events(&partial)
            .iter()
            .all(|e| e["category"] == "static-mesh-texture")
    );
    let proof = json!({"status":"PASS","cold":cold,"sameTick":same,"held":held,"warmRefresh":warm,"sourceRevision":source_revision,"meshRevision":mesh_revision,"invalid":invalid,"released":released,"recreated":recreated,"textured":textured,"shared":shared,"budget":budget,"partialFailure":partial,"pixelParity":true,"actualDeviceGeneration":r.graphics.device_generation,"adapter":format!("{:?}",r.graphics.adapter_info),"qualification":"NOT_RUN"});
    let path = output.join("observations.json");
    std::fs::write(&path, serde_json::to_vec_pretty(&proof).unwrap()).unwrap();
    println!("FRAME_UPLOAD_ARTIFACT={}", path.display());
}
