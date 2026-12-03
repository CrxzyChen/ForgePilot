//! Explicit real-GPU diagnostic; it does not register ordinary UI2 delivery or
//! substitute offscreen output for the frozen live-window qualification.
use crate::{
    Renderer, ai_game_rendering::draw_types::GpuSprite, ui_raster_v2::Source,
    projection::draw::RenderItem, projection::draw::SpriteDraw,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::Path;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    bundle: Value,
    actions: ai_game_runtime::native_input_schema::InputDeclarations,
    registry: Value,
    resources: Vec<Value>,
}
fn draw(source: Source, rect: [f32; 4]) -> RenderItem {
    RenderItem::Sprite(SpriteDraw {
        upload_identity: None,
        cache_key: source.key().to_owned(),
        ui_raster: Some(source),
        expected_hash: None,
        project_path: String::new(),
        filter: wgpu::FilterMode::Linear,
        atlas_region: None,
        atlas_pixels: false,
        affine_basis: None,
        screen_space: true,
        gpu: GpuSprite {
            // Sprite pivots are authored from the top; pivot [0,0] is already
            // the top-left anchor even though the render plane uses Y-up.
            position: [rect[0], 720. - rect[1]],
            size: [rect[2], rect[3]],
            layer: 20_000.,
            rotation: 0.,
            tint: [1.; 4],
            pivot: [0., 0.],
            uv_origin: [0., 0.],
            uv_size: [1., 1.],
        },
    })
}
pub fn inspect(bytes: &[u8], root: &Path, output: &Path) -> Result<Value, String> {
    let request: Request = serde_json::from_slice(bytes).map_err(|_| "NATIVE_UI_RASTER_REQUEST")?;
    let admitted = crate::ui_bundle_v3::admit(
        &request.bundle,
        &request.actions,
        &request.registry,
        &request.resources,
    )?;
    let image_id = &admitted
        .bundle()
        .images
        .first()
        .ok_or("NATIVE_UI_RASTER_IMAGE_REQUIRED")?
        .id;
    std::fs::create_dir_all(output).map_err(|e| e.to_string())?;
    let mut modes = Vec::new();
    for dpi in [1., 1.5, 2.] {
        let width = (1280. * dpi) as u32;
        let height = (720. * dpi) as u32;
        let mut renderer = pollster::block_on(Renderer::offscreen(width, height))?;
        let mut cache = ai_game_text::TextServer::new(true)?;
        let run = ai_game_text::run::prepare(
            &mut cache,
            "Game UI 中文 0123",
            32.,
            dpi,
            1,
            ai_game_text::run::Align::Left,
        )?;
        let images = crate::ui_bundle_v3::load_images::<crate::ui_files::UiFiles>(&admitted, root)?;
        let mut items = Vec::new();
        for glyph in &run.glyphs {
            if glyph.glyph.width == 0 || glyph.glyph.height == 0 {
                continue;
            }
            items.push(draw(
                Source::glyph(glyph.glyph.clone()),
                [
                    40. + glyph.left,
                    60. + glyph.top,
                    glyph.glyph.width as f32 / dpi,
                    glyph.glyph.height as f32 / dpi,
                ],
            ));
        }
        items.push(draw(
            crate::ui_bundle_v3::raster_source(&admitted, &images, image_id)?,
            [40., 140., 128., 128.],
        ));
        let snapshot = json!({"payload":{}});
        let camera = crate::projection::snapshot::snapshot_camera(&snapshot, width, height);
        let scene = crate::projection::snapshot::snapshot_scene3d(&snapshot, width, height)?;
        let cold = output.join(format!("dpi-{dpi}-cold.png"));
        if !renderer.render(&items, camera, scene, root, Some(&cold))? {
            return Err("NATIVE_UI_RASTER_PENDING".into());
        }
        let initial = renderer.ui_texture_work();
        let instance_work = renderer.sprite_work();
        let warm = output.join(format!("dpi-{dpi}-warm.png"));
        for frame in 0..120 {
            if !renderer.render(
                &items,
                camera,
                scene,
                root,
                (frame == 119).then_some(warm.as_path()),
            )? {
                return Err("NATIVE_UI_RASTER_PENDING".into());
            }
        }
        if renderer.ui_texture_work().uploads != initial.uploads
            || renderer.ui_texture_work().uploaded_bytes != initial.uploaded_bytes
            || renderer.sprite_work() != instance_work
            || renderer.texture_work().read_attempts != 0
            || renderer.texture_work().decoded_images != 0
            || renderer.texture_work().gpu_uploads != 0
        {
            return Err("NATIVE_UI_RASTER_WARM_WORK".into());
        }
        let identical = std::fs::read(&cold).map_err(|e| e.to_string())?
            == std::fs::read(&warm).map_err(|e| e.to_string())?;
        let pixels = image::open(&cold).map_err(|e| e.to_string())?.into_rgba8();
        let background = *pixels.get_pixel(0, 0);
        // Independent fixture oracle: the decoded source has four colored
        // quadrants, authored at logical [40,140] with size [128,128]. This
        // catches a top-origin pivot being shifted by an extra image height.
        for (point, rgb) in [
            ([72., 172.], [255u8, 0, 0]),
            ([136., 172.], [0, 255, 0]),
            ([72., 236.], [0, 0, 255]),
            ([136., 236.], [255, 255, 255]),
        ] {
            let actual = pixels.get_pixel((point[0] * dpi) as u32, (point[1] * dpi) as u32);
            if actual.0[..3] != rgb {
                return Err("NATIVE_UI_RASTER_SCREEN_POSITION".into());
            }
        }
        for point in [[100., 138.], [100., 270.], [38., 204.], [170., 204.]] {
            if pixels.get_pixel((point[0] * dpi) as u32, (point[1] * dpi) as u32) != &background {
                return Err("NATIVE_UI_RASTER_SCREEN_EXTENT".into());
            }
        }
        let non_background = pixels.pixels().filter(|p| **p != background).count();
        if !identical || non_background <= 100 {
            return Err("NATIVE_UI_RASTER_PIXELS".into());
        }
        let glyph_work = cache.work();
        let image_work = images.report;
        drop(items);
        drop(run);
        drop(images.pixels);
        cache.close()?;
        if !renderer.render(&[], camera, scene, root, None)?
            || !renderer.texture_count().eq(&0)
            || !renderer.ui_source_count().eq(&0)
        {
            return Err("NATIVE_UI_RASTER_RELEASE".into());
        }
        modes.push(json!({"dpi":dpi,"adapter":format!("{:?}",renderer.adapter_info()),"cold":cold,"warm":warm,
            "warmFrames":120,"initialUploads":initial,"warmUploads":0,"fileReads":renderer.texture_work().read_attempts,
            "images":image_work,"glyphs":glyph_work,"postCloseTextures":renderer.texture_count(),
            "identicalWarmPng":identical,"nonBackgroundPixels":non_background,"quadrantPositionChecks":4,"extentChecks":4}));
    }
    Ok(json!({"modes":modes,"scope":"ACTUAL_OFFSCREEN_GPU_NOT_WINDOW_QUALIFICATION"}))
}
