use super::*;
#[test]
fn packing_is_bounded_disjoint_and_rejects_full_pages() {
    let mut packing = Packing::default();
    let mut rectangles = Vec::<Rect>::new();
    for i in 0..10000 {
        let w = 3 + (i * 17) % 51;
        let h = 3 + (i * 11) % 29;
        let Some(r) = packing.allocate(w, h, [256, 256]) else {
            break;
        };
        assert!(r.x + r.w <= 256 && r.y + r.h <= 256);
        assert!(
            rectangles.iter().all(|p| r.x + r.w <= p.x
                || p.x + p.w <= r.x
                || r.y + r.h <= p.y
                || p.y + p.h <= r.y)
        );
        rectangles.push(r);
    }
    assert!(rectangles.len() > 30);
    assert!(packing.allocate(257, 1, [256, 256]).is_none());
    assert!(packing.allocate(1, 257, [256, 256]).is_none());
    let mut exact = Packing::default();
    assert!(exact.allocate(256, 256, [256, 256]).is_some());
    assert!(exact.allocate(1, 1, [256, 256]).is_none());
}
#[test]
fn atlas_metadata_dimensions_and_generation_have_hard_bounds() {
    let mut atlas = Atlas::default();
    atlas.generation(4).unwrap();
    let plan = atlas.plan([8192, 4], 8192).unwrap();
    assert_eq!(plan.pad[0], 0);
    assert_eq!(plan.size[0], 8192);
    assert_eq!(plan.rect.w, 8192);
    assert!(atlas.plan([8193, 4], 8192).is_err());
    assert!(atlas.plan([0, 1], 8192).is_err());
    assert!(atlas.plan([8192, 8192], 8192).unwrap().new_bytes() == GPU_LIMIT + BOUNDS_BYTES);
    assert_eq!(
        atlas.generation(5).unwrap_err(),
        "NATIVE_UI_ATLAS_DEVICE_GENERATION"
    );
    assert_eq!(atlas.generation, Some(4));
    let slot = Slot {
        generation: 4,
        page: 1,
        index: 0,
        rect: Rect {
            x: 0,
            y: 0,
            w: 3,
            h: 3,
        },
        pad: [1, 1],
        dimensions: [1, 1],
    };
    for i in 0..ENTRY_LIMIT {
        atlas.slots.insert(i.to_string(), slot);
    }
    assert!(atlas.plan([1, 1], 8192).is_err());
    assert_eq!(
        atlas.uv("0", [0., 0.], [1., 1.]).unwrap_err(),
        "NATIVE_UI_ATLAS_PAGE_MISSING"
    );
    atlas.clear();
    assert!(atlas.slots.is_empty());
    assert_eq!(atlas.payload_bytes(), 0);
    assert!(atlas.generation(5).is_err());
    let mut next = Atlas::default();
    next.generation(5).unwrap();
    assert!(next.plan([1, 1], 8192).is_ok());
}
fn source(label: &str, side: u32) -> Arc<Glyph> {
    Arc::new(Glyph {
        texture_key: format!("ui2:glyph:atlas-{label}:{side}"),
        width: side,
        height: side,
        advance: side as f32,
        offset: [0., 0.],
        alpha: vec![191; (side * side) as usize].into_boxed_slice(),
    })
}
fn upload(renderer: &mut crate::Renderer, glyph: &Arc<Glyph>) -> Result<(), String> {
    let source = crate::ui_raster_v2::Source::glyph(glyph.clone());
    crate::ui_raster_v2::load(
        &mut renderer.preparation(),
        &source,
        source.key(),
        wgpu::FilterMode::Linear,
    )?;
    flush(&mut renderer.preparation())
}
#[test]
#[ignore = "actual GPU; N12-05 allocation/lease/device controls run explicitly"]
fn actual_pages_sharing_budget_eviction_and_device_retirement() {
    use ai_game_core::text::{Flow, FlowVersion, Measurement, MissingGlyph, Overflow, Wrap};
    let out = std::path::PathBuf::from(
        std::env::var_os("AIGAME_ATLAS_OWNER").expect("new explicit artifact directory"),
    );
    std::fs::create_dir(&out).unwrap();
    let mut renderer = pollster::block_on(crate::Renderer::offscreen(128, 128)).unwrap();
    let mut text = ai_game_text::TextServer::new(false).unwrap();
    let a = text.get('中', 24., 1., 1).unwrap();
    let b = text.get('文', 24., 1., 1).unwrap();
    let dpi = text.get('中', 24., 2., 1).unwrap();
    for glyph in [&a, &b, &dpi] {
        upload(&mut renderer, glyph).unwrap();
    }
    assert_ne!(a.texture_key, dpi.texture_key);
    let fonts = crate::glyph_atlas_pixel_tests::fonts();
    let mut project = ai_game_text::TextServer::with_fonts(fonts.clone(), false);
    let layout = fonts
        .layout(
            "office",
            Flow {
                version: FlowVersion::V1,
                wrap: Wrap::None,
                overflow: Overflow::Clip,
                max_lines: 1,
            },
            24.,
            400.,
            None,
            MissingGlyph::Reject,
        )
        .unwrap()
        .0;
    let run = ai_game_text::run::prepare_layout(
        &mut project,
        &layout,
        24.,
        1.,
        1,
        ai_game_text::run::Align::Left,
    )
    .unwrap();
    let other_font = run.glyphs[0].glyph.clone();
    upload(&mut renderer, &other_font).unwrap();
    assert_ne!(a.texture_key, other_font.texture_key);
    renderer
        .graphics
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    let atlas = &renderer.scene.resources.gpu.glyph_atlas;
    assert_eq!(atlas.pages.len(), 1);
    assert_eq!(atlas.work.pages_created, 1);
    assert_eq!(atlas.work.glyph_uploads, 4);
    assert_eq!(atlas.payload_bytes(), 4 * 1024 * 1024 + BOUNDS_BYTES);
    assert_eq!(renderer.scene.resources.gpu.texture_cache.len(), 4);
    assert_eq!(
        renderer
            .scene
            .resources
            .static_asset_gpu_payload_bytes(true)
            .unwrap(),
        atlas.payload_bytes()
    );
    let old_slot = atlas.slots[&a.texture_key];
    let copied = atlas.work.copied_bytes;
    let batches = atlas.work.upload_batches;
    upload(&mut renderer, &a).unwrap();
    assert_eq!(
        renderer.scene.resources.gpu.glyph_atlas.work.copied_bytes,
        copied
    );
    assert_eq!(
        renderer.scene.resources.gpu.glyph_atlas.work.upload_batches,
        batches
    );
    let limit = renderer.scene.resources.gpu.static_mesh_budget;
    renderer.scene.resources.gpu.static_mesh_budget = 4 * 1024 * 1024;
    let large = source("large", 1022);
    assert_eq!(
        upload(&mut renderer, &large).unwrap_err(),
        "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED"
    );
    assert_eq!(
        renderer.scene.resources.gpu.glyph_atlas.work.pages_created,
        1
    );
    renderer.scene.resources.gpu.static_mesh_budget = limit;
    upload(&mut renderer, &large).unwrap();
    renderer
        .graphics
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    let atlas = &mut renderer.scene.resources.gpu.glyph_atlas;
    assert_eq!(atlas.pages.len(), 2);
    atlas.select(&BTreeSet::from([large.texture_key.clone()]));
    let held = Lease::new(&atlas.pages[&old_slot.page].allocation);
    assert!(atlas.evict().is_none());
    drop(held);
    assert!(evict(&mut renderer.scene.resources));
    assert!(
        !renderer
            .scene
            .resources
            .gpu
            .texture_cache
            .contains_key(&a.texture_key)
    );
    upload(&mut renderer, &a).unwrap();
    let atlas = &mut renderer.scene.resources.gpu.glyph_atlas;
    let current = atlas.slots[&a.texture_key];
    assert!(current.page > old_slot.page);
    atlas.slots.insert(a.texture_key.clone(), old_slot);
    assert_eq!(
        atlas.uv(&a.texture_key, [0., 0.], [1., 1.]).unwrap_err(),
        "NATIVE_UI_ATLAS_PAGE_MISSING"
    );
    atlas.slots.insert(a.texture_key.clone(), current);
    assert_eq!(
        atlas
            .generation(renderer.graphics.device_generation + 1)
            .unwrap_err(),
        "NATIVE_UI_ATLAS_DEVICE_GENERATION"
    );
    let ledger = atlas.ledger.clone();
    let lease = Lease::new(&atlas.pages[&current.page].allocation);
    let before = atlas.observation();
    crate::ui_raster_v2::retire(&mut renderer.scene.resources);
    assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
    assert!(ledger.retiring.load(Ordering::Acquire) > 0);
    assert_eq!(
        renderer.scene.resources.gpu.glyph_atlas.owned_page_bytes(),
        0
    );
    assert_eq!(
        renderer
            .scene
            .observed_owned_resource_gpu_payload_bytes()
            .unwrap(),
        0
    );
    assert!(renderer.scene.owned_resource_gpu_payload_bytes().unwrap() > 0);
    renderer.scene.resources.gpu.static_mesh_budget = 0;
    assert_eq!(
        renderer
            .preparation()
            .reserve_static_gpu_payload(1)
            .unwrap_err(),
        "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED"
    );
    renderer.scene.resources.gpu.static_mesh_budget = limit;
    // An explicit held-lease control makes the completion boundary deterministic;
    // actual staging/submission callbacks are also drained on the real device.
    let mut next = pollster::block_on(crate::Renderer::offscreen(128, 128)).unwrap();
    next.graphics.device_generation = renderer.graphics.device_generation + 1;
    upload(&mut next, &a).unwrap();
    assert_eq!(
        next.scene.resources.gpu.glyph_atlas.generation,
        Some(next.graphics.device_generation)
    );
    assert!(!Arc::ptr_eq(
        &ledger,
        &next.scene.resources.gpu.glyph_atlas.ledger
    ));
    assert_eq!(text.residency().entries, 3);
    drop(lease);
    renderer
        .graphics
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    assert_eq!(ledger.bytes.load(Ordering::Acquire), 0);
    assert_eq!(ledger.staging.load(Ordering::Acquire), 0);
    assert_eq!(ledger.leases.load(Ordering::Acquire), 0);
    next.graphics
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    crate::ui_raster_v2::retire(&mut next.scene.resources);
    assert_eq!(next.scene.resources.gpu.glyph_atlas.payload_bytes(), 0);
    drop(a);
    drop(b);
    drop(dpi);
    drop(other_font);
    drop(run);
    project.close().unwrap();
    text.close().unwrap();
    std::fs::write(out.join("result.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","beforeRetirement":before,"retiredPageBytes":ledger.bytes.load(Ordering::Acquire),"newDevice":next.scene.resources.gpu.glyph_atlas.observation(),"sharing":true,"dpiAndFontIdentity":true,"capacityRejectedWithoutAllocation":true,"heldLeaseControl":true,"actualCompletionCallbacks":true,"evictionAndStaleSlotRejection":true,"performance":"NOT_QUALIFIED","devices":"NOT_QUALIFIED"})).unwrap()).unwrap();
}
