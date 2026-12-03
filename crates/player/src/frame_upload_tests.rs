use ai_game_rendering::draw_types::GpuSprite;

use crate::frame_upload_events::Capture;
use crate::projection::draw::{RenderItem, SpriteDraw};
use crate::projection::snapshot::{snapshot_camera, snapshot_scene3d};
use crate::*;
use ai_game_rendering::inspection::backend::drawing::{GpuMesh3D, GpuPrimitive};
#[test]
fn animation_upload_version_identity_bounds_and_cancellation() {
    use crate::frame_upload_events::AnimationUpload;
    let h = "a".repeat(64);
    let mut old = Capture::new(None, 1, 1, None);
    AnimationUpload::new(&mut old, "animation:a", "skin:a", "mesh:a", &h, &h)
        .initialized("animation-skin-palette", 64);
    let old = old.finish(&Ok(true)).unwrap();
    assert_eq!(old["format"], "native-player-frame-upload-events/1");
    assert_eq!(old["events"], json!([]));
    let mut capture = Capture::new(None, 1, 1, None);
    capture.include_animation();
    for _ in 0..300 {
        AnimationUpload::new(&mut capture, "animation:a", "skin:a", "mesh:a", &h, &h)
            .initialized("animation-skin-palette", 64);
    }
    let value = capture.finish(&Err("after upload".into())).unwrap();
    assert_eq!(value["format"], "native-player-frame-upload-events/2");
    let kept = value["events"].as_array().unwrap().len();
    assert!(kept > 0 && kept < 256);
    assert_eq!(value["droppedEvents"], 300 - kept);
    assert_eq!(value["outcome"], "FAILED");
    let mut rows = Capture::new(None, 1, 1, None);
    rows.include_animation();
    for _ in 0..300 {
        rows.buffer("camera2d-uniform", 32, false);
    }
    let rows = rows.finish(&Ok(true)).unwrap();
    assert_eq!(rows["events"].as_array().unwrap().len(), 256);
    assert_eq!(rows["droppedEvents"], 44);
    let mut large = Capture::new(None, 1, 1, None);
    large.include_animation();
    for _ in 0..256 {
        AnimationUpload::new(
            &mut large,
            &"a".repeat(4096),
            &"s".repeat(4096),
            &"m".repeat(4096),
            &h,
            &h,
        )
        .initialized("animation-skin-vertices", 128);
    }
    let large = large.finish(&Ok(true)).unwrap();
    assert!(large["droppedEvents"].as_u64().unwrap() > 0);
    assert!(serde_json::to_vec(&large).unwrap().len() <= 524288);
    for (id, hash) in [
        ("x".repeat(4097), h.clone()),
        ("bad\n".into(), h.clone()),
        ("animation:a".into(), "z".repeat(64)),
    ] {
        let mut c = Capture::new(None, 1, 1, None);
        c.include_animation();
        AnimationUpload::new(&mut c, &id, "skin:a", "mesh:a", &hash, &h)
            .initialized("animation-skin-vertices", 128);
        assert_eq!(
            c.finish(&Ok(true)).unwrap()["events"][0]["resource"]["unavailable"],
            "ANIMATION_DERIVATION_IDENTITY_UNAVAILABLE"
        );
    }
    let mut pending = None;
    let port = renderer_diagnostics::Port::default();
    port.request(|request| {
        let mut c = Capture::new(None, 1, 1, Some(request.activity()));
        c.include_animation();
        pending = Some(c);
        request.fulfill(|| Ok(json!({})));
        Ok(())
    })
    .unwrap();
    let mut c = pending.unwrap();
    assert!(!c.animation_enabled());
    AnimationUpload::new(&mut c, "animation:a", "skin:a", "mesh:a", &h, &h)
        .initialized("animation-skin-palette", 64);
    assert_eq!(
        c.finish(&Ok(true)).unwrap_err(),
        "PLAYER_CONTROL_RENDERER_TIMEOUT"
    );
}
#[test]
fn frame_upload_bounds_outcomes_missing_metadata_and_cancel() {
    let mut capture = Capture::new(None, 1, 1, None);
    for _ in 0..300 {
        capture.buffer("camera2d-uniform", 32, false);
    }
    let value = capture.finish(&Err("错".repeat(2000))).unwrap();
    assert_eq!(value["events"].as_array().unwrap().len(), 256);
    assert_eq!(value["droppedEvents"], 44);
    assert_eq!(value["complete"], false);
    assert_eq!(value["outcome"], "FAILED");
    assert_eq!(value["errorTruncated"], true);
    let mut large = Capture::new(None, 1, 1, None);
    for _ in 0..256 {
        large.texture(Some((&"i".repeat(4096), &"a".repeat(64))), "", 4, [1, 1]);
    }
    let large = large.finish(&Ok(true)).unwrap();
    assert!(large["events"].as_array().unwrap().len() < 256);
    assert!(large["droppedEvents"].as_u64().unwrap() > 0);
    assert!(serde_json::to_vec(&large).unwrap().len() <= 524288);
    assert!(serde_json::to_vec(&value).unwrap().len() <= 524288);
    assert!(value["context"]["sourceSession"].is_null());
    let empty = Capture::new(None, 2, 2, None).finish(&Ok(false)).unwrap();
    assert_eq!(empty["events"], json!([]));
    assert_eq!(empty["outcome"], "DEFERRED");
    let mut bad = Capture::new(None, 1, 1, None);
    bad.texture(Some((&"x".repeat(5000), "bad")), "", 4, [1, 1]);
    let bad = bad.finish(&Ok(true)).unwrap();
    assert_eq!(
        bad["events"][0]["resource"]["unavailable"],
        "UI_IMAGE_IDENTITY_UNAVAILABLE"
    );
    let mut pending = None;
    let port = renderer_diagnostics::Port::default();
    port.request(|request| {
        pending = Some(Capture::new(None, 1, 1, Some(request.activity())));
        request.fulfill(|| Ok(json!({})));
        Ok(())
    })
    .unwrap();
    let mut cancelled = pending.unwrap();
    cancelled.buffer("camera2d-uniform", 32, false);
    assert_eq!(
        cancelled.finish(&Ok(true)).unwrap_err(),
        "PLAYER_CONTROL_RENDERER_TIMEOUT"
    );
}
fn sprite(source: ui_raster_v2::Source, x: f32) -> RenderItem {
    RenderItem::Sprite(SpriteDraw {
        upload_identity: None,
        cache_key: source.key().into(),
        ui_raster: Some(source),
        expected_hash: None,
        project_path: String::new(),
        filter: wgpu::FilterMode::Linear,
        atlas_region: None,
        atlas_pixels: false,
        affine_basis: None,
        screen_space: true,
        gpu: GpuSprite {
            position: [x, 650.],
            size: [64., 64.],
            layer: 20000.,
            rotation: 0.,
            tint: [1.; 4],
            pivot: [0., 0.],
            uv_origin: [0., 0.],
            uv_size: [1., 1.],
        },
    })
}
fn primitive() -> GpuPrimitive {
    GpuPrimitive {
        position: [1., 1.],
        size: [1., 1.],
        layer: 0.,
        color: [0.4, 0.6, 0.2, 1.],
        basis: [1., 0., 0., 1.],
    }
}
fn finish(r: &mut Renderer, result: &Result<bool, String>) -> Value {
    r.inspect_scene_mut()
        .frame_upload_observation
        .take()
        .unwrap()
        .finish(result)
        .unwrap()
}
#[test]
#[ignore = "actual GPU; frame uniform, primitive and admitted UI upload parity"]
fn frame_upload_actual_gpu_calls_cache_parity_failure_and_device() {
    let package_path = PathBuf::from(std::env::var("AIGAME_FRAME_UI_PACKAGE").unwrap());
    let root = package_path.parent().unwrap();
    let package: Value = serde_json::from_slice(&fs::read(&package_path).unwrap()).unwrap();
    let native = &package["runtime"]["native"];
    let actions = serde_json::from_value(native["program"]["input_actions"].clone()).unwrap();
    let admitted = ui_bundle_v3::admit(
        &native["ui"],
        &actions,
        &native["program"]["registry"],
        native["resources"].as_array().unwrap(),
    )
    .unwrap();
    let images = ui_bundle_v3::load_images::<crate::ui_files::UiFiles>(&admitted, root).unwrap();
    let id = &admitted.bundle().images[0].id;
    let mut glyphs = ai_game_text::TextServer::new(false).unwrap();
    let glyph = glyphs.get('中', 32., 1., 1).unwrap();
    let items = vec![
        RenderItem::Primitive(primitive()),
        RenderItem::UiPrimitive(primitive()),
        sprite(
            crate::ui_bundle_v3::raster_source(&admitted, &images, id).unwrap(),
            100.,
        ),
        sprite(ui_raster_v2::Source::glyph(glyph.clone()), 200.),
    ];
    let out = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../artifacts/engine-functional/r17-frame-upload-events")
        .join(format!(
            "gpu-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    fs::create_dir_all(&out).unwrap();
    let snapshot = json!({"sessionId":"session:frame-upload-test","generation":1,"tick":7,"payload":{"activeSceneId":"scene:frame-upload","lights":[]}});
    let mut r = pollster::block_on(Renderer::offscreen(320, 180)).unwrap();
    assert_ne!(
        r.inspect_graphics().adapter_info.device_type,
        wgpu::DeviceType::Cpu
    );
    r.inspect_pipeline_mut().shadow.settings = Some(ai_game_rendering::shadow::ShadowSettings {
        version: 1,
        center: [0.; 3],
        radius: 2.,
        resolution: 1024,
        bias: 0.002,
    });
    let draw = |r: &mut Renderer, items: &[RenderItem], path: Option<&Path>| {
        r.render(
            items,
            snapshot_camera(&snapshot, 320, 180),
            snapshot_scene3d(&snapshot, 320, 180).unwrap(),
            root,
            path,
        )
    };
    r.inspect_scene_mut().frame_upload_observation =
        Some(Capture::new(Some(&snapshot), 1, 1, None));
    r.configure_scene_output(Some(&snapshot)).unwrap();
    let result = draw(&mut r, &items, Some(&out.join("observed.png")));
    assert_eq!(result, Ok(true));
    let cold = finish(&mut r, &result);
    let categories = cold["events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["category"].as_str().unwrap())
        .collect::<std::collections::BTreeSet<_>>();
    for required in [
        "camera2d-uniform",
        "scene3d-uniform",
        "point-light-uniform",
        "shadow-matrix",
        "shadow-settings",
        "world-rectangle-instances",
        "ui-rectangle-instances",
        "ui-image-texture",
        "ui-glyph-texture",
    ] {
        assert!(categories.contains(required), "missing {required}: {cold}");
    }
    for e in cold["events"].as_array().unwrap() {
        if e["operation"] == "texture-write" {
            assert_eq!(
                e["payloadBytes"].as_u64().unwrap(),
                e["texture"]["width"].as_u64().unwrap()
                    * e["texture"]["height"].as_u64().unwrap()
                    * 4
            );
            assert!(e["resource"]["id"].as_str().unwrap().starts_with(
                if e["category"] == "ui-image-texture" {
                    "image:"
                } else {
                    "font:"
                }
            ));
        }
    }
    assert!(!serde_json::to_string(&cold).unwrap().contains("ui2:"));
    let payload_before = r.inspect_scene().static_gpu_payload_bytes();
    r.inspect_scene_mut().frame_upload_observation =
        Some(Capture::new(Some(&snapshot), 1, 2, None));
    let result = draw(&mut r, &items, Some(&out.join("warm.png")));
    assert_eq!(result, Ok(true));
    let warm = finish(&mut r, &result);
    assert!(
        warm["events"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| e["operation"] == "buffer-write"
                && !e["category"].as_str().unwrap().contains("rectangle"))
    );
    assert_eq!(r.inspect_scene().static_gpu_payload_bytes(), payload_before);
    assert_eq!(
        draw(&mut r, &items, Some(&out.join("unobserved.png"))),
        Ok(true)
    );
    for p in ["warm.png", "unobserved.png"] {
        assert_eq!(
            image::open(out.join("observed.png")).unwrap().into_rgba8(),
            image::open(out.join(p)).unwrap().into_rgba8()
        );
    }
    assert!(
        image::open(out.join("observed.png"))
            .unwrap()
            .into_rgba8()
            .pixels()
            .map(|p| p.0)
            .collect::<std::collections::BTreeSet<_>>()
            .len()
            > 10
    );
    let mut rectangle = primitive();
    rectangle.color[0] = 0.9;
    let rectangles = vec![
        RenderItem::Primitive(rectangle),
        RenderItem::UiPrimitive(rectangle),
    ];
    r.inspect_scene_mut().frame_upload_observation =
        Some(Capture::new(Some(&snapshot), 1, 3, None));
    let result = draw(&mut r, &rectangles, None);
    assert_eq!(result, Ok(true));
    let rectangle_changed = finish(&mut r, &result);
    assert_eq!(
        rectangle_changed["events"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| e["category"].as_str().unwrap().contains("rectangle")
                && e["operation"] == "buffer-write"
                && e["payloadBytes"] == std::mem::size_of::<GpuPrimitive>())
            .count(),
        2
    );
    let changed = vec![sprite(
        ui_raster_v2::Source::glyph(glyphs.get('文', 32., 1., 1).unwrap()),
        200.,
    )];
    r.inspect_scene_mut().frame_upload_observation =
        Some(Capture::new(Some(&snapshot), 1, 3, None));
    let result = draw(&mut r, &changed, None);
    assert_eq!(result, Ok(true));
    let changed = finish(&mut r, &result);
    assert_eq!(
        changed["events"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| e["category"] == "ui-glyph-texture")
            .count(),
        1
    );
    let mut bad = primitive();
    bad.color[0] = f32::NAN;
    r.inspect_scene_mut().frame_upload_observation =
        Some(Capture::new(Some(&snapshot), 1, 4, None));
    let result = draw(&mut r, &[RenderItem::UiPrimitive(bad)], None);
    assert!(result.is_err());
    let failed = finish(&mut r, &result);
    assert_eq!(failed["outcome"], "FAILED");
    assert!(!failed["events"].as_array().unwrap().is_empty());
    assert!(
        failed["events"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| e["category"] != "ui-rectangle-instances")
    );
    r.inspect_scene_mut().frame_upload_observation =
        Some(Capture::new(Some(&snapshot), 1, 5, None));
    assert!(
        ui_raster_v2::load(
            &mut r.inspect_preparation(),
            &ui_raster_v2::Source::glyph(glyph.clone()),
            "incorrect-key",
            wgpu::FilterMode::Linear
        )
        .is_err()
    );
    let invalid = finish(&mut r, &Err("invalid identity".into()));
    assert_eq!(invalid["events"], json!([]));
    let mut replacement = pollster::block_on(Renderer::offscreen(320, 180)).unwrap();
    replacement.inspect_scene_mut().frame_upload_observation =
        Some(Capture::new(Some(&snapshot), 2, 6, None));
    let result = draw(&mut replacement, &items, None);
    assert_eq!(result, Ok(true));
    let recreated = finish(&mut replacement, &result);
    assert_eq!(recreated["context"]["deviceGeneration"], 2);
    assert_eq!(
        recreated["events"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| e["operation"] == "texture-write")
            .count(),
        2
    );
    let mut fallback = Capture::new(Some(&snapshot), 1, 7, None);
    let mut encoder = r
        .inspect_graphics()
        .device
        .create_command_encoder(&Default::default());
    let mut instance: GpuMesh3D = bytemuck::Zeroable::zeroed();
    instance.model = glam::Mat4::IDENTITY.to_cols_array_2d();
    let result = r.inspect_pipeline().shadow.depth.render_upload_observed(
        &r.inspect_graphics().device,
        &r.inspect_graphics().queue,
        &mut encoder,
        glam::Mat4::IDENTITY.to_cols_array(),
        &[ai_game_rendering::inspection::unprepared_rigid_caster(
            r.inspect_mesh_vertex_buffer().slice(..),
            r.inspect_mesh_vertex_count(),
            &r.inspect_white_texture().bind_group,
            instance,
            true,
        )],
        None,
        Some(&mut fallback),
    );
    assert!(result.is_ok());
    r.inspect_graphics().queue.submit([encoder.finish()]);
    let fallback = fallback.finish(&Ok(true)).unwrap();
    assert_eq!(
        fallback["events"][0]["category"],
        "shadow-fallback-instance"
    );
    assert_eq!(
        fallback["events"][0]["payloadBytes"],
        std::mem::size_of::<GpuMesh3D>()
    );
    assert_eq!(fallback["events"].as_array().unwrap().len(), 2);
    let evidence = out.join("observations.json");
    fs::write(&evidence,serde_json::to_vec_pretty(&json!({"cold":cold,"warm":warm,"rectangleChanged":rectangle_changed,"fallback":fallback,"changed":changed,"failed":failed,"invalid":invalid,"recreated":recreated,"deviceReplacement":"EXPLICIT_SECOND_REAL_GPU_DEVICE","qualification":"NOT_EVALUATED"})).unwrap()).unwrap();
    println!("FRAME_UPLOAD_ARTIFACT={}", evidence.display());
}
