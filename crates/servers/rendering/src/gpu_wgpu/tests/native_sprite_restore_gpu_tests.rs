//! Actual GPU storage handoff; identity admission stays with the RenderOwner.
use super::*;
use crate::visual::draw::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use winit::dpi::PhysicalSize;

fn fixture(name: &str) -> (PathBuf, Value, Vec<RenderItem>) {
    let root =
        PathBuf::from(std::env::var_os("AIGAME_UI_SPRITE_RESTORE_ARTIFACTS").unwrap()).join(name);
    fs::create_dir_all(&root).unwrap();
    for file in ["scene-white.png", "ui-white.png"] {
        image::RgbaImage::from_pixel(4, 4, image::Rgba([255, 255, 255, 255]))
            .save(root.join(file))
            .unwrap();
    }
    let snapshot = json!({"payload":{"cameras":[{"space":"2d","primary":true,
        "orthographicHeight":18,"transform2d":{"position":[0,0]}}],
        "drawables":(0..20).map(|i|json!({"id":format!("render:restore-{i}"),
            "objectId":format!("object:restore-{i}"),"space":"2d","primitive":"sprite2d",
            "visible":true,"layer":0,"transform2d":{"position":[(i%8)as f64*2.-7.,(i/8)as f64*2.-7.],
            "rotation":0,"scale":[1,1]},"size":[1.5,1.5],"pivot":[0.5,0.5],
            "tint":[1,1,1,1],"filter":"nearest",
            "asset":{"id":"image:scene-white","kind":"image","projectPath":"scene-white.png"}}))
            .collect::<Vec<_>>()}});
    let mut items = snapshot_render_items(&snapshot).unwrap();
    for item in &mut items[4..] {
        let RenderItem::Sprite(sprite) = item else {
            unreachable!()
        };
        sprite.screen_space = true;
        sprite.project_path = "ui-white.png".into();
        sprite.cache_key = "fixture:ui-white".into();
        sprite.gpu.position = [
            (sprite.gpu.position[0] / 18. + 0.5) * 1280.,
            (sprite.gpu.position[1] / 18. + 0.5) * 720.,
        ];
        sprite.gpu.size = [1.5 * 1280. / 18., 1.5 * 720. / 18.];
    }
    (root, snapshot, items)
}

fn capture(
    renderer: &mut Renderer,
    root: &Path,
    snapshot: &Value,
    items: &[RenderItem],
    name: &str,
) -> Vec<u8> {
    let path = root.join(format!("{name}.png"));
    let width = renderer.graphics.config.width;
    let height = renderer.graphics.config.height;
    assert!(
        renderer
            .render(
                items,
                snapshot_camera(snapshot, width, height),
                snapshot_scene3d(snapshot, width, height).unwrap(),
                root,
                Some(&path)
            )
            .unwrap()
    );
    fs::read(path).unwrap()
}

fn prepare(renderer: &mut Renderer, items: &[RenderItem], budget: u64) -> Result<(), String> {
    renderer.scene.sprite_instances.prepare(
        items,
        &renderer.scene.resources.gpu.texture_cache,
        &renderer.graphics.device,
        &renderer.graphics.queue,
        budget,
    )
}

fn assert_detached(renderer: &Renderer, count: usize) {
    assert_eq!(renderer.scene.sprite_instances.live_slots(), count);
    assert_eq!(
        renderer.scene.sprite_instances.payload_bytes(),
        count as u64 * 80
    );
    for slot in 0..count {
        assert_eq!(
            renderer.scene.sprite_instances.get(slot).unwrap_err(),
            "NATIVE_SPRITE_INSTANCE_MISSING"
        );
    }
}

fn assert_center(png: &[u8], index: usize, rgb: [u8; 3]) {
    let image = image::load_from_memory(png).unwrap().to_rgba8();
    let x = (index % 8) as f64 * 2. - 7.;
    let y = (index / 8) as f64 * 2. - 7.;
    let pixel = image
        .get_pixel(
            (64. + x * 128. / 18.).round() as u32,
            (64. - y * 128. / 18.).round() as u32,
        )
        .0;
    for channel in 0..3 {
        assert!(
            (i16::from(pixel[channel]) - i16::from(rgb[channel])).abs() < 10,
            "sprite {index}, expected {rgb:?}, actual {pixel:?}"
        );
    }
}

#[test]
#[ignore = "actual GPU; restore handoff, mixed scene/UI pixels, budgets and lifetime"]
fn sprite_pending_ui_restore_reuses_charged_targets_after_validated_frame() {
    let (root, snapshot, all) = fixture("reuse");
    let mut items = all[..16].to_vec();
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let original = capture(&mut renderer, &root, &snapshot, &items, "before");
    for index in 0..16 {
        assert_center(&original, index, [255, 255, 255]);
    }
    let cold = renderer.scene.sprite_instances.work;
    assert_eq!((cold.buffer_allocations, cold.output_bytes), (32, 1280));
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        1280 + 128
    );
    let first = renderer
        .scene
        .sprite_instances
        .get(0)
        .unwrap()
        .instance
        .clone();
    let ui = renderer
        .scene
        .sprite_instances
        .get(4)
        .unwrap()
        .instance
        .clone();
    let generation = renderer.graphics.device_generation;

    renderer.scene.begin_native_scene_restore(&items[..4]);
    assert_detached(&renderer, 16);
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert!(
        !renderer
            .scene
            .resources
            .gpu
            .texture_cache
            .contains_key("fixture:ui-white")
    );
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        1280 + 64
    );
    // Repeated barriers and resizing do not attach stale slots or duplicate storage.
    renderer.scene.begin_native_scene_restore(&items[..4]);
    renderer.resize(PhysicalSize::new(160, 96));
    assert_detached(&renderer, 16);
    assert_eq!(renderer.graphics.device_generation, generation);
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    renderer.resize(PhysicalSize::new(128, 128));

    if let RenderItem::Sprite(sprite) = &mut items[0] {
        sprite.gpu.tint = [1., 0., 0., 1.];
    }
    if let RenderItem::Sprite(sprite) = &mut items[4] {
        sprite.gpu.tint = [0., 1., 0., 1.];
    }
    let restored = capture(&mut renderer, &root, &snapshot, &items, "restored");
    let reused = renderer.scene.sprite_instances.work;
    assert_eq!(reused.buffer_allocations, cold.buffer_allocations);
    assert_eq!(reused.buffer_releases, 0);
    assert_eq!(reused.output_uploads, cold.output_uploads + 2);
    assert_eq!(reused.output_bytes, cold.output_bytes + 128);
    assert_eq!(reused.upload_batches, cold.upload_batches);
    assert_eq!(
        renderer.scene.sprite_instances.get(0).unwrap().instance,
        first
    );
    assert_eq!(renderer.scene.sprite_instances.get(4).unwrap().instance, ui);
    assert_center(&restored, 0, [255, 0, 0]);
    assert_center(&restored, 4, [0, 255, 0]);
    let mut fresh = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    assert_eq!(
        capture(&mut fresh, &root, &snapshot, &items, "fresh-reference"),
        restored
    );
    fresh.release_presentation_resources();
    assert_eq!(fresh.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    drop(fresh);

    items.extend_from_slice(&all[16..18]);
    renderer.scene.begin_native_scene_restore(&items[..4]);
    let grown = capture(&mut renderer, &root, &snapshot, &items, "grown");
    let growth = renderer.scene.sprite_instances.work;
    assert_eq!(growth.buffer_allocations, reused.buffer_allocations + 4);
    assert_eq!(growth.output_uploads, reused.output_uploads + 4);
    assert_eq!(growth.output_bytes, reused.output_bytes + 160);
    assert_eq!(growth.upload_batches, reused.upload_batches + 1);
    assert_center(&grown, 16, [255, 255, 255]);
    assert_center(&grown, 17, [255, 255, 255]);
    renderer.scene.begin_native_scene_restore(&items[..4]);
    capture(&mut renderer, &root, &snapshot, &items[..8], "shrunk");
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 8);
    assert_eq!(renderer.scene.sprite_instances.work.buffer_releases, 20);
    assert_eq!(
        renderer.scene.sprite_instances.get(0).unwrap().instance,
        first
    );

    renderer.scene.begin_native_scene_restore(&[]);
    assert_detached(&renderer, 8);
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        640
    );
    capture(&mut renderer, &root, &snapshot, &[], "explicit-empty");
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 0);
    assert_eq!(
        renderer.scene.sprite_instances.work.buffer_releases,
        growth.buffer_allocations
    );
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        0
    );
    drop((first, ui));
    renderer.release_presentation_resources();
    let retired = renderer.scene.sprite_instances.work;
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.sprite_instances.work, retired);
    fs::write(
        root.join("result.json"),
        serde_json::to_vec_pretty(&json!({
        "status":"PASS","cold":cold,"reused":reused,"growth":growth,"retired":retired,
        "mixedSceneSprites":4,"initialUiSprites":12,"sameDeviceGeneration":generation,
        "gpuPixels":"mixed world/UI centers and fresh-renderer byte-identical PNG",
        "scope":"tracked target storage and real GPU output, not timing or physical VRAM"}))
        .unwrap(),
    )
    .unwrap();
}

#[test]
#[ignore = "actual GPU; rejected restored candidates never attach or write held targets"]
fn sprite_pending_ui_restore_rejects_invalid_candidates_and_retires_without_commit() {
    let (root, snapshot, all) = fixture("failure");
    let items = &all[..16];
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let original = capture(&mut renderer, &root, &snapshot, items, "before");
    let cold = renderer.scene.sprite_instances.work;
    let old_target = renderer
        .scene
        .sprite_instances
        .get(4)
        .unwrap()
        .instance
        .clone();
    renderer.scene.begin_native_scene_restore(&items[..4]);
    assert_detached(&renderer, 16);
    let ordinary_budget = renderer.scene.resources.gpu.static_mesh_budget;
    renderer.scene.resources.gpu.static_mesh_budget = 1280 + 64;
    assert_eq!(
        renderer.preparation().reserve_static_gpu_payload(1),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    assert_detached(&renderer, 16);
    renderer.scene.resources.gpu.static_mesh_budget = ordinary_budget;
    assert_eq!(
        prepare(&mut renderer, items, 1280),
        Err("NATIVE_SPRITE_TEXTURE_MISSING".into())
    );
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert_detached(&renderer, 16);
    assert!(
        renderer
            .preparation()
            .load_texture(
                "fixture:ui-white",
                "ui-white.png",
                wgpu::FilterMode::Nearest,
                &root,
                None
            )
            .unwrap()
    );
    assert_detached(&renderer, 16);

    let mut changed = items.to_vec();
    if let RenderItem::Sprite(sprite) = &mut changed[0] {
        sprite.gpu.tint = [0., 1., 0., 1.];
    }
    assert_eq!(
        prepare(&mut renderer, &changed, 1279),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert_detached(&renderer, 16);
    let mut invalid = changed.clone();
    if let RenderItem::Sprite(sprite) = &mut invalid[15] {
        sprite.gpu.tint[0] = f32::NAN;
    }
    assert_eq!(
        prepare(&mut renderer, &invalid, 1280),
        Err("NATIVE_SPRITE_INSTANCE_INVALID".into())
    );
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert_detached(&renderer, 16);
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        1280 + 128
    );
    assert_eq!(
        capture(&mut renderer, &root, &snapshot, items, "after-rejection"),
        original
    );
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert_eq!(
        renderer.scene.sprite_instances.get(4).unwrap().instance,
        old_target
    );

    renderer.scene.begin_native_scene_restore(&[]);
    renderer.scene.begin_native_scene_restore(&[]);
    assert_detached(&renderer, 16);
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        1280
    );
    // A separate renderer/device starts empty while the old held targets still exist.
    let mut replacement = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    assert_eq!(replacement.scene.sprite_instances.live_slots(), 0);
    assert_eq!(replacement.scene.sprite_instances.payload_bytes(), 0);
    assert_eq!(
        replacement.scene.sprite_instances.work.buffer_allocations,
        0
    );
    assert_eq!(
        capture(&mut replacement, &root, &snapshot, items, "new-device"),
        original
    );
    assert_eq!(
        replacement.scene.sprite_instances.work.buffer_allocations,
        32
    );
    // Native wgpu Buffer equality delegates to context-local BufferId. Compare
    // observable data isolation rather than handles from independent contexts.
    let RenderItem::Sprite(old_draw) = &items[4] else {
        unreachable!()
    };
    let mut poisoned = old_draw.gpu;
    poisoned.tint = [1., 0., 1., 1.];
    renderer
        .graphics
        .queue
        .write_buffer(&old_target, 0, bytemuck::bytes_of(&poisoned));
    renderer.graphics.queue.submit([]);
    renderer
        .graphics
        .device
        .poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(std::time::Duration::from_secs(10)),
        })
        .unwrap();
    let replacement_work = replacement.scene.sprite_instances.work;
    assert_eq!(
        capture(
            &mut replacement,
            &root,
            &snapshot,
            items,
            "new-device-after-old-write"
        ),
        original
    );
    assert_eq!(replacement.scene.sprite_instances.work, replacement_work);
    drop(old_target);
    renderer.release_presentation_resources();
    assert_detached(&renderer, 0);
    assert_eq!(
        renderer.scene.sprite_instances.work.buffer_releases,
        cold.buffer_allocations
    );
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        0
    );
    let retired = renderer.scene.sprite_instances.work;
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.sprite_instances.work, retired);
    replacement.release_presentation_resources();
    assert_eq!(replacement.scene.sprite_instances.work.buffer_releases, 32);
    assert_eq!(
        replacement
            .scene
            .owned_resource_gpu_payload_bytes()
            .unwrap(),
        0
    );
    fs::write(root.join("result.json"), serde_json::to_vec_pretty(&json!({
        "status":"PASS","cold":cold,"retired":retired,"retainedTargetBytes":1280,
        "missingTextureRejected":true,"lateInvalidRejected":true,"exactBudget":1280,
        "pendingTargetsCharged":true,"rejectedCandidatesWriteNothing":true,
        "newDeviceAllocations":32,"scope":"GPU pixel equality and tracked resources; identity gates covered by RenderOwner tests"})).unwrap()).unwrap();
}
