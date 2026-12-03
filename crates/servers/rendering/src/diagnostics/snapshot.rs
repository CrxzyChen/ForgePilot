//! Domain-owned implementation extracted from the former application root.
use crate::content::image::decode_sprite_image;
use crate::gpu_wgpu::drawing::CameraUniform;
use crate::gpu_wgpu::offscreen_scene::OffscreenScene;
use crate::visual::draw::{RenderItem, SpriteDraw};
use crate::visual::snapshot::{
    snapshot_camera, snapshot_color, snapshot_render_items, snapshot_vector2,
};
use crate::visual::validation::validate_snapshot_resource_references;
use image::ImageBuffer;
use image::Rgba;
use image::RgbaImage;
use serde_json::Value;
use std::fs;
use std::path::Path;
pub fn rgba8(color: [f32; 4]) -> [u8; 4] {
    color.map(|channel| (channel.clamp(0.0, 1.0) * 255.0).round() as u8)
}

pub fn blend_pixel(target: &mut RgbaImage, x: i32, y: i32, source: [u8; 4]) {
    let Ok(x) = u32::try_from(x) else { return };
    let Ok(y) = u32::try_from(y) else { return };
    if x >= target.width() || y >= target.height() {
        return;
    }
    let destination = target.get_pixel(x, y).0;
    let source_alpha = f32::from(source[3]) / 255.0;
    let destination_alpha = f32::from(destination[3]) / 255.0;
    let output_alpha = source_alpha + destination_alpha * (1.0 - source_alpha);
    if output_alpha <= f32::EPSILON {
        target.put_pixel(x, y, Rgba([0, 0, 0, 0]));
        return;
    }
    let mut output = [0_u8; 4];
    for channel in 0..3 {
        let value = (f32::from(source[channel]) * source_alpha
            + f32::from(destination[channel]) * destination_alpha * (1.0 - source_alpha))
            / output_alpha;
        output[channel] = value.clamp(0.0, 255.0).round() as u8;
    }
    output[3] = (output_alpha * 255.0).round() as u8;
    target.put_pixel(x, y, Rgba(output));
}

pub fn logical_rect_to_pixels(
    position: [f32; 2],
    size: [f32; 2],
    screen_space: bool,
    camera: CameraUniform,
    viewport: [u32; 2],
) -> [f32; 4] {
    let [logical_width, logical_height] = if screen_space {
        [1280.0, 720.0]
    } else {
        camera.extent
    };
    let origin = if screen_space {
        [0.0, 0.0]
    } else {
        camera.origin
    };
    let scale_x = viewport[0] as f32 / logical_width.max(0.001);
    let scale_y = viewport[1] as f32 / logical_height.max(0.001);
    let left = (position[0] - origin[0]) * scale_x;
    let top = viewport[1] as f32 - (position[1] + size[1] - origin[1]) * scale_y;
    [left, top, size[0] * scale_x, size[1] * scale_y]
}

pub fn draw_filled_rect(target: &mut RgbaImage, bounds: [f32; 4], color: [u8; 4]) {
    let left = bounds[0].floor() as i32;
    let top = bounds[1].floor() as i32;
    let right = (bounds[0] + bounds[2]).ceil() as i32;
    let bottom = (bounds[1] + bounds[3]).ceil() as i32;
    for y in top..bottom {
        for x in left..right {
            blend_pixel(target, x, y, color);
        }
    }
}

pub fn draw_fallback(target: &mut RgbaImage, bounds: [f32; 4]) {
    let left = bounds[0].floor() as i32;
    let top = bounds[1].floor() as i32;
    let right = (bounds[0] + bounds[2]).ceil() as i32;
    let bottom = (bounds[1] + bounds[3]).ceil() as i32;
    let color = [255, 79, 113, 255];
    for x in left..right {
        blend_pixel(target, x, top, color);
        blend_pixel(target, x, bottom - 1, color);
    }
    for y in top..bottom {
        blend_pixel(target, left, y, color);
        blend_pixel(target, right - 1, y, color);
    }
    let diagonal = (right - left).min(bottom - top).max(0);
    for offset in 0..diagonal {
        blend_pixel(target, left + offset, top + offset, color);
        blend_pixel(target, right - 1 - offset, top + offset, color);
    }
}

pub fn draw_snapshot_sprite(
    target: &mut RgbaImage,
    sprite: &SpriteDraw,
    asset_root: &Path,
    camera: CameraUniform,
    viewport: [u32; 2],
) {
    let logical_extent = if sprite.screen_space {
        [1280.0, 720.0]
    } else {
        camera.extent
    };
    let logical_origin = if sprite.screen_space {
        [0.0, 0.0]
    } else {
        camera.origin
    };
    let scale_x = viewport[0] as f32 / logical_extent[0].max(0.001);
    let scale_y = viewport[1] as f32 / logical_extent[1].max(0.001);
    let center = [
        (sprite.gpu.position[0] - logical_origin[0]) * scale_x,
        viewport[1] as f32 - (sprite.gpu.position[1] - logical_origin[1]) * scale_y,
    ];
    let size = [
        sprite.gpu.size[0].abs() * scale_x,
        sprite.gpu.size[1].abs() * scale_y,
    ];
    let radius = (size[0].hypot(size[1]) / 2.0).ceil();
    let fallback_bounds = [
        center[0] - size[0] * sprite.gpu.pivot[0],
        center[1] - size[1] * sprite.gpu.pivot[1],
        size[0],
        size[1],
    ];
    let path = asset_root.join(&sprite.project_path);
    let decoded = fs::read(&path)
        .ok()
        .and_then(|source| decode_sprite_image(&source, &path).ok());
    let Some((pixels, dimensions)) = decoded else {
        draw_fallback(target, fallback_bounds);
        return;
    };
    let [source_width, source_height] = dimensions;
    let region =
        sprite
            .atlas_region
            .unwrap_or([0.0, 0.0, source_width as f32, source_height as f32]);
    let normalized = !sprite.atlas_pixels && region.iter().all(|value| (0.0..=1.0).contains(value));
    let crop = if normalized {
        [
            region[0] * source_width as f32,
            region[1] * source_height as f32,
            region[2] * source_width as f32,
            region[3] * source_height as f32,
        ]
    } else {
        region
    };
    let cosine = sprite.gpu.rotation.cos();
    let rotation_sin = sprite.gpu.rotation.sin();
    let tint = sprite.gpu.tint;
    let left = (center[0] - radius).floor() as i32;
    let right = (center[0] + radius).ceil() as i32;
    let top = (center[1] - radius).floor() as i32;
    let bottom = (center[1] + radius).ceil() as i32;
    for y in top..bottom {
        for x in left..right {
            let dx = x as f32 + 0.5 - center[0];
            let dy = y as f32 + 0.5 - center[1];
            let local_x = cosine * dx - rotation_sin * dy;
            let local_y = rotation_sin * dx + cosine * dy;
            let u = (local_x + size[0] * sprite.gpu.pivot[0]) / size[0].max(0.001);
            let v = (local_y + size[1] * sprite.gpu.pivot[1]) / size[1].max(0.001);
            if !(0.0..1.0).contains(&u) || !(0.0..1.0).contains(&v) {
                continue;
            }
            let source_x = (crop[0] + u * crop[2])
                .floor()
                .clamp(0.0, source_width.saturating_sub(1) as f32)
                as u32;
            let source_y = (crop[1] + v * crop[3])
                .floor()
                .clamp(0.0, source_height.saturating_sub(1) as f32)
                as u32;
            let index = ((source_y * source_width + source_x) * 4) as usize;
            if index + 3 >= pixels.len() {
                continue;
            }
            let source = [
                (f32::from(pixels[index]) * tint[0]).round() as u8,
                (f32::from(pixels[index + 1]) * tint[1]).round() as u8,
                (f32::from(pixels[index + 2]) * tint[2]).round() as u8,
                (f32::from(pixels[index + 3]) * tint[3]).round() as u8,
            ];
            blend_pixel(target, x, y, source);
        }
    }
}

#[cfg(any(test, feature = "inspection"))]
pub fn render_snapshot_png(
    snapshot: &Value,
    asset_root: &Path,
    output: &Path,
    width: u32,
    height: u32,
) -> Result<(), String> {
    render_snapshot_at_quality(
        snapshot,
        asset_root,
        output,
        width,
        height,
        Default::default(),
    )
}

pub fn render_snapshot_at_quality(
    snapshot: &Value,
    asset_root: &Path,
    output: &Path,
    width: u32,
    height: u32,
    quality: crate::quality::Tier,
) -> Result<(), String> {
    if width == 0 || height == 0 || width > 4096 || height > 4096 {
        return Err("OBSERVATION_VIEWPORT_BUDGET: expected 1..4096 pixels per axis".to_owned());
    }
    validate_snapshot_resource_references(snapshot)?;
    crate::native_camera_imaging::snapshot(Some(snapshot))?;
    let items = snapshot_render_items(snapshot)?;
    if snapshot["payload"]["cameras"].as_array().is_some_and(|c| c.iter().any(|c| c.get("imaging").is_some()))
        || snapshot_camera(snapshot, width, height).basis != [1., 0., 0., 1.]
        || items.iter().any(|item| {
            matches!(item, RenderItem::Mesh3D(_))
                || matches!(item, RenderItem::Sprite(sprite) if sprite.atlas_pixels || sprite.affine_basis.is_some())
                || matches!(item, RenderItem::Primitive(p) if p.basis != [1.,0.,0.,1.])
        })
    {
        // Observation is a derived GPU operation, never part of headless stepping.
        // Share every pipeline, material/texture loader and draw call with Player.
        OffscreenScene::from_snapshot(snapshot,items,asset_root,width,height,quality)?.render(None,output)?;
        return Ok(());
    }
    let camera = snapshot_camera(snapshot, width, height);
    let clear = snapshot
        .pointer("/payload/cameras")
        .and_then(Value::as_array)
        .and_then(|items| {
            items
                .iter()
                .find(|item| item.get("primary").and_then(Value::as_bool) == Some(true))
                .or_else(|| items.first())
        })
        .map_or([0.03, 0.05, 0.075, 1.0], |value| {
            snapshot_color(value.get("clearColor"))
        });
    let mut target: RgbaImage = ImageBuffer::from_pixel(width, height, Rgba(rgba8(clear)));
    for item in snapshot_render_items(snapshot)? {
        match item {
            RenderItem::Primitive(primitive) => draw_filled_rect(
                &mut target,
                logical_rect_to_pixels(
                    primitive.position,
                    primitive.size,
                    false,
                    camera,
                    [width, height],
                ),
                rgba8(primitive.color),
            ),
            RenderItem::UiPrimitive(primitive) => draw_filled_rect(
                &mut target,
                logical_rect_to_pixels(
                    primitive.position,
                    primitive.size,
                    true,
                    camera,
                    [width, height],
                ),
                rgba8(primitive.color),
            ),
            RenderItem::Sprite(sprite) => {
                draw_snapshot_sprite(&mut target, &sprite, asset_root, camera, [width, height]);
            }
            RenderItem::Mesh3D(_) | RenderItem::MeshResource(_) => {}
        }
    }
    if let Some(drawables) = snapshot
        .pointer("/payload/drawables")
        .and_then(Value::as_array)
    {
        for drawable in drawables {
            if drawable.get("visible").and_then(Value::as_bool) == Some(false)
                || !matches!(
                    drawable.get("primitive").and_then(Value::as_str),
                    Some("sprite2d" | "ui-image")
                )
                || drawable.pointer("/asset/projectPath").is_some()
            {
                continue;
            }
            let position = snapshot_vector2(drawable.pointer("/transform2d/position"), [0.0, 0.0]);
            let scale = snapshot_vector2(drawable.pointer("/transform2d/scale"), [1.0, 1.0]);
            let size = snapshot_vector2(drawable.get("size"), [1.0, 1.0]);
            let pivot = snapshot_vector2(drawable.get("pivot"), [0.5, 0.5]);
            let screen_space = drawable.get("space").and_then(Value::as_str) == Some("ui");
            let logical_size = [size[0] * scale[0].abs(), size[1] * scale[1].abs()];
            let logical_position = [
                position[0] - logical_size[0] * pivot[0],
                position[1] - logical_size[1] * (1.0 - pivot[1]),
            ];
            draw_fallback(
                &mut target,
                logical_rect_to_pixels(
                    logical_position,
                    logical_size,
                    screen_space,
                    camera,
                    [width, height],
                ),
            );
        }
    }
    if let Some(parent) = output.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("failed to create frame directory: {error}"))?;
    }
    target
        .save(output)
        .map_err(|error| format!("failed to save runtime observation frame: {error}"))
}

/// Cold project-backed capture; never drops an explicit feature policy into software fallback.
pub fn render_snapshot_with_features(snapshot:&Value,asset_root:&Path,output:&Path,width:u32,height:u32,quality:crate::quality::Tier,features:Option<crate::features::Request>)->Result<Option<Value>,String>{
    render_project_snapshot(snapshot,asset_root,output,width,height,quality,features,None,None)
}
pub fn render_project_snapshot(snapshot:&Value, asset_root:&Path, output:&Path, width:u32, height:u32,
    quality:crate::quality::Tier, features:Option<crate::features::Request>, policy:Option<&crate::resource_budget::Policy>,
    shadow_focus:Option<crate::shadow::CameraFocus>) -> Result<Option<Value>,String> {
    render_project_snapshot_with_surface(snapshot,asset_root,output,width,height,quality,features,policy,shadow_focus,None)
}

pub fn render_project_snapshot_with_surface(snapshot:&Value, asset_root:&Path, output:&Path, width:u32, height:u32,
    quality:crate::quality::Tier, features:Option<crate::features::Request>, policy:Option<&crate::resource_budget::Policy>,
    shadow_focus:Option<crate::shadow::CameraFocus>, surface:Option<crate::camera_surface::CameraSurface>) -> Result<Option<Value>,String> {
    if features.is_none() && shadow_focus.is_none() && surface.is_none(){render_snapshot_at_quality(snapshot,asset_root,output,width,height,quality)?;return Ok(None);}
    validate_snapshot_resource_references(snapshot)?;
    crate::native_camera_imaging::snapshot(Some(snapshot))?;
    let items=snapshot_render_items(snapshot)?;
    let mut scene=OffscreenScene::from_snapshot_selected(snapshot,items,asset_root,width,height,quality,features)?;
    scene.shadow_focus = shadow_focus;
    scene.camera_surface = surface;
    if let Some(policy)=policy {scene.install_budget(policy)?;}
    scene.render(None,output)?;
    Ok(scene.feature_selection())
}
