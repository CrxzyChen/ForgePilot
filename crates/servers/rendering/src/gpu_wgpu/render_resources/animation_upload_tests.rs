use super::*;

#[test]
#[ignore = "requires actual GPU; bounded animated prototypes and version retirement"]
fn animated_prototype_slices_preserve_quota_budget_versions_and_retirement() {
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    let mut model = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
    model.images[0] = image::RgbaImage::from_pixel(2048, 2048, image::Rgba([71, 107, 139, 255]));
    for part in &mut model.parts {
        if let Some(texture) = &mut part.texture {
            texture.min_filter = Some(gltf::texture::MinFilter::LinearMipmapLinear);
        }
    }
    model.texture_mips =
        crate::content::mip::Prepared::for_model(&model.parts, &model.images, 64 * 1024 * 1024)
            .unwrap();
    let required = static_mesh_gpu::estimated_gpu_bytes(&model).unwrap();
    let hash = "1".repeat(64);
    let revised = "2".repeat(64);
    let key = animation_gpu_cache::GpuCache::key(&hash).unwrap();
    let next = animation_gpu_cache::GpuCache::key(&revised).unwrap();
    let state = &mut r.scene;
    let mut context = UploadContext {
        device: &r.graphics.device,
        queue: &r.graphics.queue,
        sprite_bind_group_layout: &r.sprite_bind_group_layout,
        material_data_layout: &r.material_data_layout,
        white_texture: &r.white_texture,
        observation: None,
        derived: DerivedUsage {
            meshes: &state.mesh_instances,
            sprites: &state.sprite_instances,
            primitives: &state.primitive_instances,
            materials: &state.material_images,
            controller_bytes: 0,
            skin_input_bytes: 0,
            probe_bytes: 0,
            reflection_bytes: 0,
            reflection_pending_bytes: 0,
            probe_pending_bytes: 0,
        },
    };
    let resources = &mut state.resources;
    resources.gpu.static_mesh_budget = required - 1;
    assert_eq!(
        resources
            .prepare_animation_static(&mut context, &model, &hash, "actor.glb", false)
            .unwrap_err(),
        "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED"
    );
    assert!(resources.gpu.animation_gpu.pending.is_empty());
    assert!(resources.gpu.animation_gpu.bindings.is_empty());
    resources.gpu.static_mesh_budget = required;
    assert!(
        !resources
            .prepare_animation_static(&mut context, &model, &hash, "actor.glb", false)
            .unwrap()
    );
    assert_eq!(resources.gpu.animation_gpu.pending.len(), 1);
    assert_eq!(
        resources.static_asset_gpu_payload_bytes(true).unwrap(),
        required
    );
    assert_eq!(
        resources.gpu.animation_gpu.ready(&hash).unwrap_err(),
        "ANIMATION_STATIC_GPU_NOT_READY"
    );
    // Retrying an exhausted frame neither replenishes its quota nor publishes a partial model.
    let quota = (
        resources.gpu.upload_budget.bytes,
        resources.gpu.upload_budget.work,
        resources.gpu.upload_budget.parts,
    );
    for _ in 0..100 {
        assert!(
            !resources
                .prepare_animation_static(&mut context, &model, &hash, "actor.glb", false)
                .unwrap()
        );
    }
    assert_eq!(
        quota,
        (
            resources.gpu.upload_budget.bytes,
            resources.gpu.upload_budget.work,
            resources.gpu.upload_budget.parts
        )
    );
    assert!(resources.gpu.animation_gpu.bindings.is_empty());
    // Revision/region departure cancels the partial old identity before replacement allocation.
    resources.gpu.animation_gpu.begin_frame();
    resources.gpu.animation_gpu.protect_existing(&revised);
    resources.gpu.animation_gpu.retire_unused_pending();
    assert!(resources.gpu.animation_gpu.pending.is_empty());
    assert_eq!(resources.static_asset_gpu_payload_bytes(true).unwrap(), 0);
    let mut finished = false;
    for _ in 0..16 {
        context.queue.submit([]);
        resources.finish_static_reads(&mut context).unwrap();
        finished = resources
            .prepare_animation_static(&mut context, &model, &revised, "actor.glb", false)
            .unwrap();
        assert!(resources.gpu.upload_work.peak_bytes <= 8 * 1024 * 1024);
        assert!(resources.gpu.upload_work.peak_work <= 16);
        assert!(!resources.gpu.animation_gpu.bindings.contains_key(&key));
        if finished {
            break;
        }
    }
    assert!(finished);
    assert!(resources.gpu.animation_gpu.pending.is_empty());
    assert_eq!(resources.gpu.animation_gpu.uploads, 1);
    assert_eq!(resources.gpu.animation_gpu.bindings.len(), 1);
    assert!(resources.gpu.animation_gpu.bindings.contains_key(&next));
    assert_eq!(
        resources.static_asset_gpu_payload_bytes(true).unwrap(),
        required
    );
    assert!(resources.gpu.animation_gpu.ready(&hash).is_err());
    let complete = resources.gpu.animation_gpu.ready(&revised).unwrap();
    assert_eq!(complete.parts.len(), model.parts.len());
    drop(complete);
    assert!(
        resources
            .prepare_animation_static(&mut context, &model, "bad", "actor.glb", false)
            .is_err()
    );
    resources.clear_animation();
    assert_eq!(resources.static_asset_gpu_payload_bytes(true).unwrap(), 0);
    // Session cancellation also retires a still-unpublished prototype.
    resources.finish_static_reads(&mut context).unwrap();
    assert!(
        !resources
            .prepare_animation_static(&mut context, &model, &hash, "actor.glb", false)
            .unwrap()
    );
    resources.cancel_reads();
    assert!(resources.gpu.animation_gpu.pending.is_empty());
    assert_eq!(resources.static_asset_gpu_payload_bytes(true).unwrap(), 0);
    context.queue.submit([]);
    context
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
}
