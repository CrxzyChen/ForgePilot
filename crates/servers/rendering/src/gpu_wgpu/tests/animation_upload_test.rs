use super::*;
use crate::frame_upload_events::{AnimationUpload, Capture};
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};

fn observed(r: &mut Renderer, s: &Value, root: &Path, png: Option<&Path>) -> Value {
    let mut c = Capture::new(
        Some(s),
        r.graphics.device_generation,
        s["tick"].as_u64().unwrap(),
        None,
    );
    c.include_animation();
    r.scene.frame_upload_observation = Some(c);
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
        .frame_upload_observation
        .take()
        .unwrap()
        .finish(&result)
        .unwrap()
}
fn uploads(v: &Value) -> Vec<Value> {
    v["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["category"].as_str().unwrap().starts_with("animation-"))
        .cloned()
        .collect()
}

#[test]
#[ignore = "actual GPU; resident static inputs and batched palette observations"]
fn batched_palette_observation_preserves_payload_and_warm_residency() {
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_SELECTED_RESIDENCY_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = PathBuf::from(manifest["root"].as_str().unwrap());
    let output = PathBuf::from(std::env::var("AIGAME_SELECTED_RESIDENCY_OUTPUT").unwrap());
    std::fs::create_dir_all(&output).unwrap();
    // A one-frame cadence isolates upload residency from the separate far-LOD scheduler.
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(manifest["snapshot"].as_str().unwrap()).unwrap())
            .unwrap();
    let mut s = selected_actor(&snapshot, 10.);
    let mut r = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    let reset = || crate::animation_gpu_batch::PALETTE_WORK.with(|v| v.set((0, 0)));
    let work = || crate::animation_gpu_batch::PALETTE_WORK.with(|v| v.get());
    reset();
    let cold = observed(&mut r, &s, &root, None);
    let cold_events = uploads(&cold);
    assert_eq!(cold_events.len(), 12);
    assert_eq!(work(), (1, 1));
    let palettes = cold_events
        .iter()
        .filter(|e| e["category"] == "animation-skin-palette")
        .cloned()
        .collect::<Vec<_>>();
    assert_eq!(palettes.len(), 4);
    reset();
    let same = observed(&mut r, &s, &root, None);
    assert!(uploads(&same).is_empty());
    assert_eq!(work(), (0, 0));
    s["tick"] = 154.into();
    reset();
    let warm = observed(&mut r, &s, &root, None);
    assert_eq!(uploads(&warm), palettes);
    assert_eq!(work(), (1, 1));
    r.release_presentation_resources();
    reset();
    let recreated = observed(&mut r, &s, &root, None);
    assert_eq!(uploads(&recreated), cold_events);
    assert_eq!(work(), (1, 1));
    for sample in [&cold, &same, &warm, &recreated] {
        assert_eq!(sample["complete"], true);
        assert_eq!(sample["droppedEvents"], 0);
    }
    std::fs::write(output.join("batched-palette-observations.json"),serde_json::to_vec_pretty(&json!({"cold":cold,"same":same,"warm":warm,"recreated":recreated,"scope":"Logical data-range events, four palettes on one actual page; warm static uploads zero."})).unwrap()).unwrap();
}

#[test]
#[ignore = "actual GPU and admitted selected-animation fixture"]
fn animation_upload_actual_selected_calls_parity_hold_failure_and_device() {
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_SELECTED_RESIDENCY_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = PathBuf::from(manifest["root"].as_str().unwrap());
    let output = PathBuf::from(std::env::var("AIGAME_SELECTED_RESIDENCY_OUTPUT").unwrap());
    std::fs::create_dir_all(&output).unwrap();
    let snapshot: Value =
        serde_json::from_slice(&std::fs::read(manifest["snapshot"].as_str().unwrap()).unwrap())
            .unwrap();
    let mut s = selected_actor(&snapshot, 40.);
    let mut r = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert_ne!(r.graphics.adapter_info.device_type, wgpu::DeviceType::Cpu);
    let cold = observed(&mut r, &s, &root, Some(&output.join("observed.png")));
    let events = uploads(&cold);
    assert_eq!(events.len(), 12);
    let source: Value = serde_json::from_slice(
        &std::fs::read(
            root.join(
                s["payload"]["drawables"][0]["animation"]["sourcePath"]
                    .as_str()
                    .unwrap(),
            ),
        )
        .unwrap(),
    )
    .unwrap();
    for draw in s["payload"]["drawables"].as_array().unwrap() {
        let mesh = &draw["asset"];
        let animation = &draw["animation"];
        let model = crate::static_glb::decode(
            &std::fs::read(root.join(mesh["projectPath"].as_str().unwrap())).unwrap(),
        )
        .unwrap();
        assert_eq!(model.parts.len(), 1);
        let vertices = model.parts[0].vertices.len();
        let skin = source["skins"]
            .as_array()
            .unwrap()
            .iter()
            .find(|skin| skin["id"] == animation["skinId"])
            .unwrap();
        let palette = skin["bindings"].as_array().unwrap().len();
        for (category, bytes) in [
            ("animation-skin-vertices", vertices * 128),
            ("animation-skin-palette", palette * 64),
            ("animation-original-attributes", vertices * 60),
        ] {
            let selected: Vec<_> = events
                .iter()
                .filter(|e| e["category"] == category && e["resource"]["meshId"] == mesh["id"])
                .collect();
            assert_eq!(selected.len(), 1);
            let e = selected[0];
            assert_eq!(e["payloadBytes"], bytes);
            assert_eq!(e["operation"], "buffer-initialize");
            assert!(e["texture"].is_null());
            assert_eq!(e["resource"]["sourceSha256"], animation["sourceHash"]);
            assert_eq!(e["resource"]["meshSha256"], mesh["sourceHash"]);
            assert_eq!(e["resource"]["skinId"], skin["id"]);
            assert_eq!(e["resource"]["animationId"], source["animationId"]);
        }
    }
    // Same tick retains its actual outputs. Comparing captured pixels exercises the
    // ordinary render path with observation disabled, without changing clocks.
    r.render(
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
    let same = observed(&mut r, &s, &root, None);
    assert!(uploads(&same).is_empty());
    s["tick"] = 151.into();
    let held = observed(&mut r, &s, &root, None);
    assert!(uploads(&held).is_empty());
    s["tick"] = 154.into();
    let refresh = observed(&mut r, &s, &root, None);
    assert_eq!(uploads(&refresh), events);
    let mut old = Capture::new(Some(&s), 1, 155, None);
    old.buffer("camera2d-uniform", 32, false);
    r.scene.frame_upload_observation = Some(old);
    s["tick"] = 158.into();
    assert!(render(&mut r, &s, &root).unwrap());
    let legacy = r
        .scene
        .frame_upload_observation
        .take()
        .unwrap()
        .finish(&Ok(true))
        .unwrap();
    assert_eq!(legacy["format"], "native-player-frame-upload-events/1");
    assert!(uploads(&legacy).is_empty());
    // Re-admit different source bytes in a private copied fixture; preserve its file.
    let path = root.join(
        s["payload"]["drawables"][0]["animation"]["sourcePath"]
            .as_str()
            .unwrap(),
    );
    let original = std::fs::read(&path).unwrap();
    let mut changed = original.clone();
    changed.push(b'\n');
    std::fs::write(&path, &changed).unwrap();
    for d in s["payload"]["drawables"].as_array_mut().unwrap() {
        d["animation"]["sourceHash"] = hash(&changed).into();
    }
    let revised = observed(&mut r, &s, &root, None);
    assert_eq!(uploads(&revised).len(), 12);
    assert!(
        uploads(&revised)
            .iter()
            .all(|e| e["resource"]["sourceSha256"] == hash(&changed))
    );
    std::fs::write(&path, original).unwrap();
    // Real device destruction/recovery retains admitted CPU owners but uploads anew.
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
    assert_eq!(r.graphics.device_generation, 2);
    let recreated = observed(&mut r, &s, &root, None);
    assert_eq!(uploads(&recreated).len(), 12);
    assert_eq!(recreated["context"]["deviceGeneration"], 2);
    // Actual low-level partial failure: valid skin calls precede rejected UV pack.
    use bytemuck::Zeroable;
    let mut vertex = crate::animation_skinning::SkinVertex::zeroed();
    vertex.position[3] = 1.;
    vertex.normal = [0., 0., 1., 0.];
    vertex.outline_normal = vertex.normal;
    vertex.tangent = [1., 0., 0., 1.];
    vertex.weights0[0] = 1.;
    let palette = [glam::Mat4::IDENTITY.to_cols_array()];
    let skinner = crate::animation_skinning::GpuSkinner::new(&r.graphics.device);
    let mut encoder = r
        .graphics
        .device
        .create_command_encoder(&Default::default());
    let mut partial = Capture::new(None, 2, 1, None);
    partial.include_animation();
    let h = "a".repeat(64);
    let mut trace = AnimationUpload::new(
        &mut partial,
        "animation:test",
        "skin:test",
        "mesh:test",
        &h,
        &h,
    );
    let deformed = skinner
        .encode_observed(
            &r.graphics.device,
            &mut encoder,
            &[vertex],
            &palette,
            Some(&mut trace),
        )
        .unwrap();
    let mut original = crate::gpu_wgpu::drawing::Vertex3D::zeroed();
    original.uv[0] = f32::NAN;
    let failure = skinner
        .encode_render_vertices_observed(
            &r.graphics.device,
            &mut encoder,
            &deformed,
            &[original],
            Some(&mut trace),
        )
        .unwrap_err();
    assert_eq!(failure, "Invalid source UV");
    drop(trace);
    let partial = partial.finish(&Err(failure)).unwrap();
    assert_eq!(uploads(&partial).len(), 2);
    assert_eq!(partial["outcome"], "FAILED");
    let mut invalid = Capture::new(None, 2, 1, None);
    invalid.include_animation();
    let mut trace = AnimationUpload::new(
        &mut invalid,
        "animation:test",
        "skin:test",
        "mesh:test",
        &h,
        &h,
    );
    vertex.weights0[0] = 0.;
    assert!(
        skinner
            .encode_observed(
                &r.graphics.device,
                &mut encoder,
                &[vertex],
                &palette,
                Some(&mut trace)
            )
            .is_err()
    );
    drop(trace);
    let invalid = invalid.finish(&Err("invalid".into())).unwrap();
    assert!(uploads(&invalid).is_empty());
    // Two consumers of the same immutable selected owners share GPU outputs and
    // must not report a second CPU upload. A fresh owner must produce new calls.
    let asset = &s["payload"]["drawables"][0]["asset"];
    let mut resources = crate::animation_selected_resources::Resources::default();
    let model = resources
        .model(
            &root,
            asset["projectPath"].as_str().unwrap(),
            asset["sourceHash"].as_str().unwrap(),
        )
        .unwrap();
    vertex.weights0[0] = 1.;
    let bound = std::sync::Arc::new(crate::animation_mesh::BoundMesh {
        vertices: std::sync::Arc::new(vec![vertex; model.resource().parts[0].vertices.len()]),
        palette: palette.to_vec(),
        source_bounds: None,
        bone_ids: std::sync::Arc::new(vec!["bone:test".into()]),
    });
    let mut commands = crate::animation_gpu_batch::Batch::default();
    let mut cache = crate::animation_frame_skin::FrameSkinCache::default();
    let mut reused = Capture::new(None, 2, 1, None);
    reused.include_animation();
    let mut trace = AnimationUpload::new(
        &mut reused,
        "animation:test",
        "skin:test",
        "mesh:test",
        &h,
        &h,
    );
    let a = cache
        .encode_selected_observed(
            &skinner,
            &r.graphics.device,
            &mut commands,
            &bound,
            &model,
            0,
            false,
            Some(&mut trace),
        )
        .unwrap();
    let b = cache
        .encode_selected_observed(
            &skinner,
            &r.graphics.device,
            &mut commands,
            &bound,
            &model,
            0,
            false,
            Some(&mut trace),
        )
        .unwrap();
    assert_eq!(a.0, b.0);
    assert_eq!((cache.encoded, cache.reused), (1, 1));
    drop(trace);
    let reused = reused.finish(&Ok(true)).unwrap();
    assert_eq!(uploads(&reused).len(), 3);
    // Distinct poses of one immutable mesh upload static inputs once, palettes twice.
    let mut shared = Capture::new(None, 2, 2, None);
    shared.include_animation();
    let mut trace = AnimationUpload::new(
        &mut shared,
        "animation:test",
        "skin:test",
        "mesh:test",
        &h,
        &h,
    );
    let mut shared_cache = crate::animation_frame_skin::FrameSkinCache::default();
    let pose = std::sync::Arc::new(crate::animation_mesh::BoundMesh {
        vertices: std::sync::Arc::clone(&bound.vertices),
        palette: vec![glam::Mat4::from_translation(glam::vec3(1., 0., 0.)).to_cols_array()],
        source_bounds: bound.source_bounds,
        bone_ids: std::sync::Arc::clone(&bound.bone_ids),
    });
    let first = shared_cache
        .encode_selected_observed(
            &skinner,
            &r.graphics.device,
            &mut commands,
            &bound,
            &model,
            0,
            false,
            Some(&mut trace),
        )
        .unwrap();
    let second = shared_cache
        .encode_selected_observed(
            &skinner,
            &r.graphics.device,
            &mut commands,
            &pose,
            &model,
            0,
            false,
            Some(&mut trace),
        )
        .unwrap();
    assert_ne!(first.0, second.0);
    drop(trace);
    let shared = shared.finish(&Ok(true)).unwrap();
    let shared_events = uploads(&shared);
    assert_eq!(shared_events.len(), 4);
    assert_eq!(
        shared_events
            .iter()
            .filter(|e| e["category"] == "animation-skin-palette")
            .count(),
        2
    );
    assert_eq!(
        shared_events
            .iter()
            .filter(|e| e["category"] == "animation-skin-vertices")
            .count(),
        1
    );
    assert_eq!(
        shared_events
            .iter()
            .filter(|e| e["category"] == "animation-original-attributes")
            .count(),
        1
    );
    commands.submit(&r.graphics.queue);
    r.graphics.queue.submit([encoder.finish()]);
    crate::animation_frame_skin::verify_selected_owned_inputs(&root, &output);
    let proof = json!({"status":"PASS","cold":cold,"sameTick":same,"held":held,"warmRefresh":refresh,"legacy":legacy,"revised":revised,"recreated":recreated,"partialFailure":partial,"invalid":invalid,"sameFrameReuse":reused,"pixelParity":true,"actualDeviceGeneration":2,"adapter":format!("{:?}",r.graphics.adapter_info),"qualification":"NOT_RUN"});
    let p = output.join("observations.json");
    std::fs::write(&p, serde_json::to_vec_pretty(&proof).unwrap()).unwrap();
    println!("FRAME_UPLOAD_ARTIFACT={}", p.display());
}
