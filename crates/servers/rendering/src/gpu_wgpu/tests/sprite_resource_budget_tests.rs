//! Actual ordinary renderer resource admission and retirement, not VRAM timing.
use super::*;
use crate::visual::draw::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};

fn fixture(name: &str, count: usize) -> (PathBuf, Value, Vec<RenderItem>) {
    let root =
        PathBuf::from(std::env::var_os("AIGAME_SPRITE_BUDGET_ARTIFACTS").unwrap()).join(name);
    fs::create_dir_all(&root).unwrap();
    image::RgbaImage::from_pixel(4, 4, image::Rgba([255, 255, 255, 255]))
        .save(root.join("white.png"))
        .unwrap();
    let snapshot = json!({"payload":{"cameras":[{"space":"2d","primary":true,"orthographicHeight":4,"transform2d":{"position":[0,0]}}],
        "drawables":(0..count).map(|i|json!({"id":format!("render:sprite-{i}"),"objectId":format!("object:sprite-{i}"),
        "space":"2d","primitive":"sprite2d","visible":true,"layer":0,"transform2d":{"position":[i as f32,0],"scale":[1,1],"rotation":0},
        "size":[1,1],"pivot":[0.5,0.5],"tint":[1,1,1,1],"filter":"nearest", "asset":{"id":"image:white","kind":"image","projectPath":"white.png"}})).collect::<Vec<_>>()}});
    let items = snapshot_render_items(&snapshot).unwrap();
    (root, snapshot, items)
}
fn render(
    renderer: &mut Renderer,
    root: &Path,
    snapshot: &Value,
    items: &[RenderItem],
) -> Result<bool, String> {
    renderer.render(
        items,
        snapshot_camera(snapshot, 64, 64),
        snapshot_scene3d(snapshot, 64, 64).unwrap(),
        root,
        None,
    )
}
fn actual_sprite_bytes(renderer: &Renderer, count: usize) -> u64 {
    (0..count)
        .map(|slot| {
            let row = renderer.scene.sprite_instances.get(slot).unwrap();
            assert_eq!(row.instance.size(), 64);
            assert_eq!(row.affine.size(), 16);
            row.instance.size() + row.affine.size()
        })
        .sum()
}
fn record(root: &Path, value: Value) {
    fs::write(
        root.join("result.json"),
        serde_json::to_vec_pretty(&value).unwrap(),
    )
    .unwrap();
}

#[test]
#[ignore = "actual GPU; run explicitly with owned artifact directory"]
fn sprite_owned_payload_and_legacy_observation_are_distinct() {
    let (root, snapshot, items) = fixture("accounting", 2);
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert!(render(&mut renderer, &root, &snapshot, &items).unwrap());
    let actual = actual_sprite_bytes(&renderer, 2);
    assert_eq!(actual, 160);
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 64);
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        64 + actual
    );
    let legacy = renderer_diagnostics::snapshot(&renderer, &items, 1, 1, None).unwrap();
    assert_eq!(legacy["format"], "native-player-renderer-resources/1");
    assert_eq!(legacy["ownedResourcePayloadBytes"], 64);
    assert!(
        legacy["unaccountedCategories"]
            .as_array()
            .unwrap()
            .contains(&json!("sprite-instance-buffers"))
    );
    record(
        &root,
        json!({"status":"PASS","actualSpriteBytes":actual,"actualOwnedBytes":224,"legacy":legacy}),
    );
}

#[test]
#[ignore = "actual GPU; run explicitly with owned artifact directory"]
fn sprite_exact_budget_rejects_before_upload_and_recovers() {
    let (root, snapshot, items) = fixture("budget", 2);
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    renderer.scene.resources.gpu.static_mesh_budget = 143;
    assert_eq!(
        render(&mut renderer, &root, &snapshot, &items[..1]),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    assert_eq!(renderer.scene.sprite_instances.work.buffer_allocations, 0);
    assert_eq!(renderer.scene.sprite_instances.work.output_uploads, 0);
    renderer.scene.resources.gpu.static_mesh_budget = 144;
    assert!(render(&mut renderer, &root, &snapshot, &items[..1]).unwrap());
    let cold = renderer.scene.sprite_instances.work;
    assert_eq!(actual_sprite_bytes(&renderer, 1), 80);
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        144
    );
    assert!(render(&mut renderer, &root, &snapshot, &items[..1]).unwrap());
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert_eq!(
        render(&mut renderer, &root, &snapshot, &items),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 1);
    assert_eq!(
        renderer.preparation().reserve_static_gpu_payload(1),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    renderer.scene.resources.gpu.static_mesh_budget = 224;
    assert!(render(&mut renderer, &root, &snapshot, &items).unwrap());
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        224
    );
    assert_eq!(renderer.scene.sprite_instances.work.buffer_allocations, 4);
    record(
        &root,
        json!({"status":"PASS","rejectedBytes":143,"oneSpriteExact":144,"twoSpritesExact":224,"work":renderer.scene.sprite_instances.work}),
    );
}

#[test]
#[ignore = "actual GPU; run explicitly with owned artifact directory"]
fn sprite_explicit_retirement_is_immediate_idempotent_and_rebuildable() {
    let (root, snapshot, items) = fixture("retirement", 2);
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert!(render(&mut renderer, &root, &snapshot, &items).unwrap());
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 0);
    assert_eq!(renderer.scene.sprite_instances.work.buffer_releases, 4);
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        0
    );
    let retired = renderer.scene.sprite_instances.work;
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.sprite_instances.work, retired);
    assert!(render(&mut renderer, &root, &snapshot, &items).unwrap());
    assert_eq!(renderer.scene.sprite_instances.work.buffer_allocations, 8);
    record(
        &root,
        json!({"status":"PASS","retired":retired,"rebuilt":renderer.scene.sprite_instances.work}),
    );
}

#[test]
#[ignore = "actual GPU; run explicitly with owned artifact directory"]
fn sprite_scene_boundary_retires_before_next_frame_and_preserves_live_slots() {
    let (root, snapshot, items) = fixture("scene", 2);
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert!(render(&mut renderer, &root, &snapshot, &items).unwrap());
    let cold = renderer.scene.sprite_instances.work;
    renderer.scene.replace_native_scene_resources(&items);
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    renderer.scene.replace_native_scene_resources(&items[..1]);
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 1);
    assert_eq!(renderer.scene.sprite_instances.work.buffer_releases, 2);
    assert_eq!(
        renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
        144
    );
    renderer.scene.replace_native_scene_resources(&[]);
    assert_eq!(renderer.scene.sprite_instances.live_slots(), 0);
    assert_eq!(renderer.scene.sprite_instances.work.buffer_releases, 4);
    renderer.scene.resources.gpu.static_mesh_budget = 0;
    assert!(renderer.preparation().reserve_static_gpu_payload(0).is_ok());
    record(
        &root,
        json!({"status":"PASS","remainingSlots":0,"work":renderer.scene.sprite_instances.work}),
    );
}

#[test]
#[ignore = "actual GPU; run explicitly with owned artifact directory"]
fn sprite_pool_survives_unrelated_draw_slot_changes_and_rejects_late_invalid_data() {
    use bytemuck::Zeroable;
    let (root, snapshot, items) = fixture("slot-shift", 2);
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert!(render(&mut renderer, &root, &snapshot, &items).unwrap());
    let first = renderer
        .scene
        .sprite_instances
        .get(0)
        .unwrap()
        .instance
        .clone();
    let second = renderer
        .scene
        .sprite_instances
        .get(1)
        .unwrap()
        .instance
        .clone();
    let cold = renderer.scene.sprite_instances.work;
    let invisible = RenderItem::Primitive(crate::gpu_wgpu::drawing::GpuPrimitive::zeroed());
    let shifted = vec![
        invisible.clone(),
        items[0].clone(),
        invisible,
        items[1].clone(),
    ];
    assert!(render(&mut renderer, &root, &snapshot, &shifted).unwrap());
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert_eq!(
        renderer.scene.sprite_instances.get(1).unwrap().instance,
        first
    );
    assert_eq!(
        renderer.scene.sprite_instances.get(3).unwrap().instance,
        second
    );
    let mut invalid = shifted.clone();
    if let RenderItem::Sprite(sprite) = &mut invalid[3] {
        sprite.gpu.tint[0] = f32::NAN;
    }
    let state = &mut renderer.scene;
    assert_eq!(
        state.sprite_instances.prepare(
            &invalid,
            &state.resources.gpu.texture_cache,
            &renderer.graphics.device,
            &renderer.graphics.queue,
            u64::MAX
        ),
        Err("NATIVE_SPRITE_INSTANCE_INVALID".into())
    );
    assert_eq!(renderer.scene.sprite_instances.work, cold);
    assert!(render(&mut renderer, &root, &snapshot, &items).unwrap());
    assert_eq!(
        renderer.scene.sprite_instances.get(0).unwrap().instance,
        first
    );
    assert_eq!(
        renderer.scene.sprite_instances.get(1).unwrap().instance,
        second
    );
    renderer.release_presentation_resources();
    assert_eq!(
        renderer.scene.sprite_instances.work.buffer_releases,
        cold.buffer_allocations
    );
    record(
        &root,
        json!({"status":"PASS","unrelatedSlotShiftUploads":0,"lateInvalidUnchanged":true,"allBuffersReleased":true}),
    );
}
