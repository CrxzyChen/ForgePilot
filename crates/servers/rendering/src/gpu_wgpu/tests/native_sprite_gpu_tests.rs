use super::*;
use crate::visual::draw::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};

#[test]
#[ignore = "actual GPU; bounded sprite upload batches, pixels and failure atomicity"]
fn sprite_upload_batch_keeps_pixels_budget_failure_and_retirement() {
    let output = std::env::var_os("AIGAME_SPRITE_BATCH_ARTIFACTS")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../../../artifacts/engine-functional/sprite-upload-batch")
                .join(format!(
                    "{}-{}",
                    std::process::id(),
                    std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap()
                        .as_nanos()
                ))
        });
    fs::create_dir_all(&output).unwrap();
    image::RgbaImage::from_pixel(4, 4, image::Rgba([255, 255, 255, 255]))
        .save(output.join("white.png"))
        .unwrap();
    let snapshot = json!({"payload":{"cameras":[{"space":"2d","primary":true,"orthographicHeight":18,"transform2d":{"position":[0,0]}}],
        "drawables":(0..64).map(|i|json!({"id":format!("render:batch-{i}"),"objectId":format!("object:batch-{i}"),
            "space":"2d","primitive":"sprite2d","visible":true,"layer":0,
            "transform2d":{"position":[(i%8)as f64*2.-7.,(i/8)as f64*2.-7.],"rotation":0,"scale":[1,1]},
            "size":[1.5,1.5],"pivot":[0.5,0.5],"tint":[1,1,1,1],"filter":"nearest",
            "asset":{"id":"image:white","kind":"image","projectPath":"white.png"}})).collect::<Vec<_>>()}});
    let mut items = snapshot_render_items(&snapshot).unwrap();
    let camera = snapshot_camera(&snapshot, 128, 128);
    let scene = snapshot_scene3d(&snapshot, 128, 128).unwrap();
    let capture = |renderer: &mut Renderer, items: &[RenderItem], name: &str| {
        let path = output.join(format!("{name}.png"));
        assert!(
            renderer
                .render(items, camera, scene, &output, Some(&path))
                .unwrap()
        );
        fs::read(path).unwrap()
    };
    let center = |index: usize| {
        let x = (index % 8) as f64 * 2. - 7.;
        let y = (index / 8) as f64 * 2. - 7.;
        (
            (64. + x * 128. / 18.).round() as u32,
            (64. - y * 128. / 18.).round() as u32,
        )
    };
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let cold_pixels = capture(&mut renderer, &items, "cold");
    let cold = renderer.scene.sprite_instances.work;
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 64);
    assert_eq!(renderer.scene.sprite_instances.payload_bytes(), 5120);
    assert_eq!(cold.buffer_allocations, 128);
    assert_eq!(cold.buffer_releases, 0);
    assert_eq!(cold.output_uploads, 128);
    assert_eq!(cold.output_bytes, 5120);
    assert_eq!(cold.upload_batches, 1);
    for slot in 0..64 {
        let row = renderer.scene.sprite_instances.get(slot).unwrap();
        assert_eq!((row.instance.size(), row.affine.size()), (64, 16));
    }
    let decoded = image::load_from_memory(&cold_pixels).unwrap().to_rgba8();
    for index in 0..64 {
        let (x, y) = center(index);
        let pixel = decoded.get_pixel(x, y).0;
        assert!(
            pixel[0] > 200 && pixel[1] > 200 && pixel[2] > 200,
            "cold sprite {index}: {pixel:?}"
        );
    }
    let first_buffer = renderer
        .scene
        .sprite_instances
        .get(0)
        .unwrap()
        .instance
        .clone();
    assert_eq!(capture(&mut renderer, &items, "warm"), cold_pixels);
    assert_eq!(renderer.scene.sprite_instances.work, cold);

    if let RenderItem::Sprite(sprite) = &mut items[0] {
        sprite.gpu.tint = [1., 0., 0., 1.];
        sprite.affine_basis = Some([1., 0.25, 0., 1.]);
    } else {
        panic!("sprite missing");
    }
    let paired_pixels = capture(&mut renderer, &items, "paired-change");
    let paired = renderer.scene.sprite_instances.work;
    assert_ne!(paired_pixels, cold_pixels);
    assert_eq!(paired.buffer_allocations, cold.buffer_allocations);
    assert_eq!(paired.upload_batches, cold.upload_batches);
    assert_eq!(paired.output_uploads, cold.output_uploads + 2);
    assert_eq!(paired.output_bytes, cold.output_bytes + 80);
    assert_eq!(
        renderer.scene.sprite_instances.get(0).unwrap().instance,
        first_buffer
    );
    let decoded = image::load_from_memory(&paired_pixels).unwrap().to_rgba8();
    let (x, y) = center(0);
    let pixel = decoded.get_pixel(x, y).0;
    assert!(
        pixel[0] > 200 && pixel[1] < 10 && pixel[2] < 10,
        "paired update: {pixel:?}"
    );

    if let RenderItem::Sprite(sprite) = &mut items[1] {
        sprite.gpu.tint = [0., 0., 1., 1.];
    } else {
        panic!("sprite missing");
    }
    let single_pixels = capture(&mut renderer, &items, "single-change");
    let single = renderer.scene.sprite_instances.work;
    assert_ne!(single_pixels, paired_pixels);
    assert_eq!(single.buffer_allocations, paired.buffer_allocations);
    assert_eq!(single.upload_batches, paired.upload_batches);
    assert_eq!(single.output_uploads, paired.output_uploads + 1);
    assert_eq!(single.output_bytes, paired.output_bytes + 64);
    let decoded = image::load_from_memory(&single_pixels).unwrap().to_rgba8();
    let (x, y) = center(1);
    let pixel = decoded.get_pixel(x, y).0;
    assert!(
        pixel[0] < 10 && pixel[1] < 10 && pixel[2] > 200,
        "single update: {pixel:?}"
    );

    let mut invalid = items.clone();
    if let RenderItem::Sprite(sprite) = &mut invalid[0] {
        sprite.gpu.tint = [0., 1., 0., 1.];
    }
    if let RenderItem::Sprite(sprite) = &mut invalid[63] {
        sprite.gpu.tint[0] = f32::NAN;
    }
    let prepare = |renderer: &mut Renderer, items: &[RenderItem], budget| {
        renderer.scene.sprite_instances.prepare(
            items,
            &renderer.scene.resources.gpu.texture_cache,
            &renderer.graphics.device,
            &renderer.graphics.queue,
            budget,
        )
    };
    assert_eq!(
        prepare(&mut renderer, &invalid, 5120),
        Err("NATIVE_SPRITE_INSTANCE_INVALID".into())
    );
    assert_eq!(renderer.scene.sprite_instances.work, single);
    assert_eq!(renderer.scene.sprite_instances.payload_bytes(), 5120);
    assert_eq!(
        capture(&mut renderer, &items, "after-invalid"),
        single_pixels
    );
    assert_eq!(renderer.scene.sprite_instances.work, single);

    let mut over_budget = items.clone();
    if let RenderItem::Sprite(sprite) = &mut over_budget[0] {
        sprite.gpu.tint = [0., 1., 0., 1.];
    }
    assert_eq!(
        prepare(&mut renderer, &over_budget, 5119),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    assert_eq!(renderer.scene.sprite_instances.work, single);
    assert_eq!(
        capture(&mut renderer, &items, "after-budget-rejection"),
        single_pixels
    );
    assert_eq!(renderer.scene.sprite_instances.work, single);
    assert!(prepare(&mut renderer, &items, 5120).is_ok());
    assert_eq!(renderer.scene.sprite_instances.work, single);

    renderer.scene.replace_native_scene_resources(&items[..16]);
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 16);
    assert_eq!(renderer.scene.sprite_instances.payload_bytes(), 1280);
    assert_eq!(renderer.scene.sprite_instances.work.buffer_releases, 96);
    assert_eq!(
        renderer.scene.sprite_instances.work.upload_batches,
        single.upload_batches
    );
    renderer.scene.replace_native_scene_resources(&[]);
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 0);
    assert_eq!(renderer.scene.sprite_instances.payload_bytes(), 0);
    assert_eq!(renderer.scene.sprite_instances.work.buffer_releases, 128);
    renderer.release_presentation_resources();
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        0
    );
    let retired = renderer.scene.sprite_instances.work;
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.sprite_instances.work, retired);
    assert_eq!(capture(&mut renderer, &items, "rebuilt"), single_pixels);
    let rebuilt = renderer.scene.sprite_instances.work;
    assert_eq!(rebuilt.buffer_allocations, retired.buffer_allocations + 128);
    assert_eq!(rebuilt.upload_batches, retired.upload_batches + 1);
    renderer.release_presentation_resources();
    assert_eq!(
        renderer.scene.sprite_instances.work.buffer_releases,
        rebuilt.buffer_allocations
    );
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        0
    );

    let partial_pixels = capture(&mut renderer, &items[..63], "partial-63");
    let partial = renderer.scene.sprite_instances.work;
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 63);
    assert_eq!(renderer.scene.sprite_instances.payload_bytes(), 5040);
    let mut grown_items = items.clone();
    if let RenderItem::Sprite(sprite) = &mut grown_items[0] {
        sprite.gpu.tint = [0., 1., 0., 1.];
    } else {
        panic!("sprite missing");
    }
    let growth_pixels = capture(&mut renderer, &grown_items, "mixed-growth-64");
    let growth = renderer.scene.sprite_instances.work;
    assert_ne!(growth_pixels, partial_pixels);
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 64);
    assert_eq!(renderer.scene.sprite_instances.payload_bytes(), 5120);
    assert_eq!(growth.buffer_allocations, partial.buffer_allocations + 2);
    assert_eq!(growth.buffer_releases, partial.buffer_releases);
    assert_eq!(growth.output_uploads, partial.output_uploads + 3);
    assert_eq!(growth.output_bytes, partial.output_bytes + 144);
    assert_eq!(growth.upload_batches, partial.upload_batches + 1);
    let decoded = image::load_from_memory(&growth_pixels).unwrap().to_rgba8();
    let (x, y) = center(0);
    let pixel = decoded.get_pixel(x, y).0;
    assert!(
        pixel[0] < 10 && pixel[1] > 200 && pixel[2] < 10,
        "growth existing update: {pixel:?}"
    );
    let (x, y) = center(63);
    let pixel = decoded.get_pixel(x, y).0;
    assert!(
        pixel[0] > 200 && pixel[1] > 200 && pixel[2] > 200,
        "growth new sprite: {pixel:?}"
    );
    assert_eq!(
        capture(&mut renderer, &grown_items, "growth-warm"),
        growth_pixels
    );
    assert_eq!(renderer.scene.sprite_instances.work, growth);
    renderer.release_presentation_resources();
    assert_eq!(
        renderer.scene.sprite_instances.work.buffer_releases,
        growth.buffer_allocations
    );
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        0
    );
    fs::write(output.join("result.json"), serde_json::to_vec_pretty(&json!({
        "status":"PASS","cold":cold,"paired":paired,"single":single,"retired":retired,"rebuilt":rebuilt,
        "partial":partial,"mixedGrowth":growth,"warmMultiFieldBatchSubmissions":0,
        "coldTargetBuffers":128,"coldTargetBytes":5120,"coldMappedStagingAndSubmissions":1,
        "lateInvalidNoWrite":true,"budgetRejectedNoWrite":true,"exactBudget":5120,
        "gpuPixels":"64 cold centers, changed centers, unchanged/rebuilt readbacks and mixed growth",
        "scope":"actual GPU data and lifecycle; not full-frame performance"
    })).unwrap()).unwrap();
}

#[test]
#[ignore = "requires local GPU; run explicitly for selected sprite instance cache"]
fn sixty_four_sprite_instances_reuse_changed_output_release_and_rebuild() {
    let output = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("artifacts/engine-functional/r15-sprite-instance-gpu")
        .join(format!(
            "run-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    fs::create_dir_all(&output).unwrap();
    image::RgbaImage::from_pixel(4, 4, image::Rgba([255, 255, 255, 255]))
        .save(output.join("white.png"))
        .unwrap();
    let snapshot = json!({"payload":{"cameras":[{"space":"2d","primary":true,"orthographicHeight":18,"transform2d":{"position":[0,0]}}],"drawables":(0..64).map(|i|json!({"id":format!("render:sprite-{i}"),"objectId":format!("fixture:sprite-{i}"),"space":"2d","primitive":"sprite2d","visible":true,"layer":i%3,"transform2d":{"position":[(i%8)as f64*2.-7.,(i/8)as f64*2.-7.],"rotation":0,"scale":[1,1]},"size":[1.5,1.5],"pivot":[0.5,0.5],"tint":[1,1,1,1],"filter":"nearest","atlasRegion":[0,0,1,1],"atlasRegionUnits":"pixels","asset":{"id":"image:white","kind":"image","projectPath":"white.png"}})).collect::<Vec<_>>(),"lights":[]}});
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let mut items = snapshot_render_items(&snapshot).unwrap();
    let camera = snapshot_camera(&snapshot, 128, 128);
    let scene = snapshot_scene3d(&snapshot, 128, 128).unwrap();
    let cold = output.join("cold.png");
    assert!(
        renderer
            .render(&items, camera, scene, &output, Some(&cold))
            .unwrap()
    );
    let initial = renderer.scene.sprite_instances.work;
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 64);
    assert_eq!(initial.buffer_allocations, 128);
    assert_eq!(initial.output_uploads, 128);
    assert_eq!(initial.output_bytes, 5120);
    let static_work = renderer.scene.resources.gpu.static_resource_work;
    let stable = output.join("stable.png");
    assert!(
        renderer
            .render(&items, camera, scene, &output, Some(&stable))
            .unwrap()
    );
    assert_eq!(renderer.scene.sprite_instances.work, initial);
    assert_eq!(fs::read(&cold).unwrap(), fs::read(&stable).unwrap());
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .read_attempts,
        static_work.read_attempts
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        static_work.gpu_uploads
    );
    let RenderItem::Sprite(sprite) = &mut items[0] else {
        panic!("sprite missing");
    };
    sprite.gpu.tint = [1., 0., 0., 0.5];
    sprite.affine_basis = Some([1., 0.25, 0., 1.]);
    let changed = output.join("changed.png");
    assert!(
        renderer
            .render(&items, camera, scene, &output, Some(&changed))
            .unwrap()
    );
    let changed_work = renderer.scene.sprite_instances.work;
    assert_eq!(changed_work.buffer_allocations, initial.buffer_allocations);
    assert_eq!(changed_work.output_uploads - initial.output_uploads, 2);
    assert_eq!(changed_work.output_bytes - initial.output_bytes, 80);
    assert_ne!(fs::read(&changed).unwrap(), fs::read(&stable).unwrap());
    assert!(renderer.render(&[], camera, scene, &output, None).unwrap());
    let released = renderer.scene.sprite_instances.work;
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 0);
    assert_eq!(released.buffer_releases, 128);
    assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
    drop(renderer);
    let mut rebuilt = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let rebuilt_path = output.join("rebuilt.png");
    assert!(
        rebuilt
            .render(&items, camera, scene, &output, Some(&rebuilt_path))
            .unwrap()
    );
    assert_eq!(rebuilt.scene.sprite_instances.work.buffer_allocations, 128);
    assert_eq!(
        fs::read(&changed).unwrap(),
        fs::read(&rebuilt_path).unwrap()
    );
    fs::write(output.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","sprites":64,"cold":initial,"stable":initial,"changed":changed_work,"released":released,"rebuilt":rebuilt.scene.sprite_instances.work,"unchangedTextureReadsAndUploads":0,"qualification":"PRIVATE_CACHE_NOT_FULL_FRAME_PERFORMANCE"})).unwrap()).unwrap();
    println!("R15_SPRITE_INSTANCE_GPU {}", output.display());
}

#[test]
#[ignore = "requires local GPU; run explicitly for selected sprite pixel/affine changes"]
fn explicit_pixel_atlas_and_affine_use_actual_ordinary_sprite_pipeline() {
    let output = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("artifacts/engine-functional/r15-sprite-private-gpu")
        .join(format!(
            "run-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    fs::create_dir_all(&output).unwrap();
    let image = image::RgbaImage::from_fn(4, 4, |x, y| {
        image::Rgba(if x == 0 && y == 0 {
            [255, 0, 0, 255]
        } else if x < 2 {
            [0, 255, 0, 255]
        } else {
            [0, 0, 255, 255]
        })
    });
    image.save(output.join("atlas.png")).unwrap();
    let mut snapshot = json!({"payload":{"cameras":[{"space":"2d","primary":true,"orthographicHeight":2,"transform2d":{"position":[0,0]}}],
        "drawables":[{"id":"render:sprite","objectId":"fixture:sprite","space":"2d","primitive":"sprite2d","visible":true,"layer":0,
        "transform2d":{"position":[0,0],"scale":[1,1],"rotation":0},"size":[1,1],"pivot":[0.5,0.5],"tint":[1,1,1,1],"filter":"nearest",
        "atlasRegion":[0,0,1,1],"atlasRegionUnits":"pixels","asset":{"id":"image:atlas","kind":"image","projectPath":"atlas.png"}}],"lights":[]}});
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let mut rows = vec![];
    for (name, pixels, affine) in [
        ("one-pixel", true, false),
        ("legacy-normalized", false, false),
        ("full-affine", true, true),
    ] {
        if pixels {
            snapshot["payload"]["drawables"][0]["atlasRegionUnits"] = json!("pixels");
        } else {
            snapshot["payload"]["drawables"][0]
                .as_object_mut()
                .unwrap()
                .remove("atlasRegionUnits");
        }
        if affine {
            snapshot["payload"]["drawables"][0]["transform2d"]["matrix"] =
                json!([-0.8, 0.25, 0.4, 0.9, 0, 0]);
        }
        let path = output.join(format!("{name}.png"));
        let items = snapshot_render_items(&snapshot).unwrap();
        assert!(
            renderer
                .render(
                    &items,
                    snapshot_camera(&snapshot, 128, 128),
                    snapshot_scene3d(&snapshot, 128, 128).unwrap(),
                    &output,
                    Some(&path)
                )
                .unwrap()
        );
        let captured = image::open(&path).unwrap().to_rgba8();
        let center = captured.get_pixel(64, 64).0;
        if pixels {
            assert!(
                center[0] > 240 && center[1] < 4 && center[2] < 4,
                "{name}: {center:?}"
            );
        } else {
            assert!(
                center[0] < 4 && center[2] > 240,
                "legacy normalization was unexpectedly changed: {center:?}"
            );
        }
        rows.push(json!({"name":name,"center":center,"capture":path,"actualGpu":true}));
    }
    snapshot["payload"]["drawables"][0]["atlasRegion"] = json!([3, 0, 2, 1]);
    let invalid = output.join("invalid-must-not-exist.png");
    assert!(
        renderer
            .render(
                &snapshot_render_items(&snapshot).unwrap(),
                snapshot_camera(&snapshot, 128, 128),
                snapshot_scene3d(&snapshot, 128, 128).unwrap(),
                &output,
                Some(&invalid)
            )
            .is_err()
    );
    assert!(!invalid.exists());
    fs::write(output.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","samples":rows,"invalidDecodedBounds":"REJECTED_NO_CAPTURE","sourceAdmission":"UNAVAILABLE","full64SpriteFixture":"NOT_RUN","performanceQualification":"NOT_RUN"})).unwrap()).unwrap();
    println!("R15_SPRITE_PRIVATE_GPU {}", output.display());
}
