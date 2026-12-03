//! Historical source-scene assertions only. Ordinary rendering requires a committed snapshot.
use crate::projection::snapshot::{color, component, number, push_bitmap_text, vector2};
use crate::*;
use ai_game_rendering::inspection::backend::drawing::{CameraUniform, GpuPrimitive};
pub(crate) fn scene_camera(
    scene: &Value,
    viewport_width: u32,
    viewport_height: u32,
) -> CameraUniform {
    let mut center = [0.0, 0.0];
    let mut zoom = 1.0;
    if let Some(objects) = scene.get("objects").and_then(Value::as_array)
        && let Some(camera_object) = objects.iter().find(|object| {
            component(object, "render:camera2d")
                .and_then(|camera| camera.get("primary"))
                .and_then(Value::as_bool)
                .unwrap_or(false)
        })
    {
        let transform = component(camera_object, "core:transform2d");
        center = vector2(transform.and_then(|value| value.get("position")), center);
        zoom = number(
            component(camera_object, "render:camera2d").and_then(|value| value.get("zoom")),
            zoom,
        )
        .abs()
        .max(0.01);
    }
    let viewport_aspect = viewport_width.max(1) as f32 / viewport_height.max(1) as f32;
    let design_aspect = 32.0 / 18.0;
    let mut extent = [32.0 / zoom, 18.0 / zoom];
    if viewport_aspect > design_aspect {
        extent[0] = extent[1] * viewport_aspect;
    } else {
        extent[1] = extent[0] / viewport_aspect;
    }
    CameraUniform {
        basis: [1., 0., 0., 1.],
        origin: [center[0] - extent[0] / 2.0, center[1] - extent[1] / 2.0],
        extent,
    }
}

pub(crate) fn scene_primitives(scene: &Value) -> Vec<GpuPrimitive> {
    let mut result = Vec::new();
    let space = scene.get("space").and_then(Value::as_str).unwrap_or("2d");
    let Some(objects) = scene.get("objects").and_then(Value::as_array) else {
        return result;
    };
    for (index, object) in objects.iter().enumerate() {
        if object.get("enabled").and_then(Value::as_bool) == Some(false)
            || object.get("visible").and_then(Value::as_bool) == Some(false)
        {
            continue;
        }
        if space == "3d" {
            // The production 3D path is the versioned RenderSnapshot consumed by
            // the perspective/depth mesh pipeline. Never draw the old isometric
            // rectangle approximation while the first runtime snapshot is pending.
            continue;
        }
        {
            let transform = component(object, "core:transform2d");
            let position = vector2(
                transform.and_then(|value| value.get("position")),
                [0.0, 0.0],
            );
            let scale = vector2(transform.and_then(|value| value.get("scale")), [1.0, 1.0]);
            let stable_layer = f32::from(u16::try_from(index).unwrap_or(u16::MAX)) * 0.01;
            if let Some(shape) = component(object, "render:shape2d") {
                let size = vector2(shape.get("size"), [1.0, 1.0]);
                let actual = [size[0] * scale[0].abs(), size[1] * scale[1].abs()];
                result.push(GpuPrimitive {
                    position: [position[0] - actual[0] / 2.0, position[1] - actual[1] / 2.0],
                    size: actual,
                    layer: stable_layer,
                    color: color(shape.get("color").and_then(Value::as_str)),
                    basis: [1., 0., 0., 1.],
                });
            }
            if let Some(text) = component(object, "render:text2d") {
                push_bitmap_text(
                    &mut result,
                    text.get("text").and_then(Value::as_str).unwrap_or("TEXT"),
                    position,
                    number(text.get("fontSize"), 1.0) * scale[1].abs(),
                    color(text.get("color").and_then(Value::as_str)),
                    text.get("align").and_then(Value::as_str).unwrap_or("left"),
                    stable_layer + 0.001,
                );
            }
            if let Some(text) = component(object, "ui:text") {
                let ui_transform = component(object, "core:ui-transform");
                let anchor = vector2(
                    ui_transform.and_then(|value| value.get("anchor")),
                    [0.5, 0.5],
                );
                push_bitmap_text(
                    &mut result,
                    text.get("text").and_then(Value::as_str).unwrap_or("TEXT"),
                    [anchor[0] * 32.0 - 16.0, (1.0 - anchor[1]) * 18.0 - 9.0],
                    number(text.get("fontSize"), 24.0) / 40.0,
                    color(text.get("color").and_then(Value::as_str)),
                    text.get("align").and_then(Value::as_str).unwrap_or("left"),
                    stable_layer + 50.0,
                );
            }
        }
    }
    result.sort_by(|left, right| left.layer.total_cmp(&right.layer));
    result
}
