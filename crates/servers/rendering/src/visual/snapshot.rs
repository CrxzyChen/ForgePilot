//! Domain-owned implementation extracted from the former application root.
use crate::gpu_wgpu::drawing::{CameraUniform, GpuMesh3D, GpuPrimitive, GpuSprite, Scene3DUniform};
use crate::visual::draw::{MeshDraw, RenderItem, SpriteDraw};
use crate::{
    affine_camera3d, animation_draw, animation_hierarchy,
    native_material_selected, native_mesh_lod, native_mesh_parse_cache, sprite_upload_events,
    static_mesh_gpu, static_texture_source, unicode_text,
};
use glam::Mat4;
use glam::Quat;
use glam::Vec3;
use serde_json::Value;
pub fn component<'a>(object: &'a Value, component_type: &str) -> Option<&'a Value> {
    object
        .get("components")?
        .as_array()?
        .iter()
        .find(|candidate| candidate.get("type").and_then(Value::as_str) == Some(component_type))
        .and_then(|candidate| candidate.get("data"))
}

#[allow(clippy::cast_possible_truncation)]
pub fn number(value: Option<&Value>, fallback: f32) -> f32 {
    value
        .and_then(Value::as_f64)
        .map_or(fallback, |value| value as f32)
}

pub fn vector2(value: Option<&Value>, fallback: [f32; 2]) -> [f32; 2] {
    let Some(value) = value else { return fallback };
    [
        number(value.get("x"), fallback[0]),
        number(value.get("y"), fallback[1]),
    ]
}

pub fn color(value: Option<&str>) -> [f32; 4] {
    let source = value.unwrap_or("#49cddd").trim_start_matches('#');
    if source.len() != 6 && source.len() != 8 {
        return [0.286, 0.804, 0.867, 1.0];
    }
    let byte = |index| u8::from_str_radix(&source[index..index + 2], 16).unwrap_or(128);
    [
        f32::from(byte(0)) / 255.0,
        f32::from(byte(2)) / 255.0,
        f32::from(byte(4)) / 255.0,
        if source.len() == 8 {
            f32::from(byte(6)) / 255.0
        } else {
            1.0
        },
    ]
}

pub fn glyph_rows(character: char) -> [u8; 7] {
    match character.to_ascii_uppercase() {
        'A' => [14, 17, 17, 31, 17, 17, 17],
        'B' => [30, 17, 17, 30, 17, 17, 30],
        'C' => [14, 17, 16, 16, 16, 17, 14],
        'D' => [30, 17, 17, 17, 17, 17, 30],
        'E' => [31, 16, 16, 30, 16, 16, 31],
        'F' => [31, 16, 16, 30, 16, 16, 16],
        'G' => [14, 17, 16, 23, 17, 17, 15],
        'H' => [17, 17, 17, 31, 17, 17, 17],
        'I' => [14, 4, 4, 4, 4, 4, 14],
        'J' => [7, 2, 2, 2, 18, 18, 12],
        'K' => [17, 18, 20, 24, 20, 18, 17],
        'L' => [16, 16, 16, 16, 16, 16, 31],
        'M' => [17, 27, 21, 21, 17, 17, 17],
        'N' => [17, 25, 21, 19, 17, 17, 17],
        'O' => [14, 17, 17, 17, 17, 17, 14],
        'P' => [30, 17, 17, 30, 16, 16, 16],
        'Q' => [14, 17, 17, 17, 21, 18, 13],
        'R' => [30, 17, 17, 30, 20, 18, 17],
        'S' => [15, 16, 16, 14, 1, 1, 30],
        'T' => [31, 4, 4, 4, 4, 4, 4],
        'U' => [17, 17, 17, 17, 17, 17, 14],
        'V' => [17, 17, 17, 17, 17, 10, 4],
        'W' => [17, 17, 17, 21, 21, 21, 10],
        'X' => [17, 17, 10, 4, 10, 17, 17],
        'Y' => [17, 17, 10, 4, 4, 4, 4],
        'Z' => [31, 1, 2, 4, 8, 16, 31],
        '0' => [14, 17, 19, 21, 25, 17, 14],
        '1' => [4, 12, 4, 4, 4, 4, 14],
        '2' => [14, 17, 1, 2, 4, 8, 31],
        '3' => [30, 1, 1, 14, 1, 1, 30],
        '4' => [2, 6, 10, 18, 31, 2, 2],
        '5' => [31, 16, 16, 30, 1, 1, 30],
        '6' => [14, 16, 16, 30, 17, 17, 14],
        '7' => [31, 1, 2, 4, 8, 8, 8],
        '8' => [14, 17, 17, 14, 17, 17, 14],
        '9' => [14, 17, 17, 15, 1, 1, 14],
        ':' => [0, 4, 4, 0, 4, 4, 0],
        '-' => [0, 0, 0, 31, 0, 0, 0],
        '.' => [0, 0, 0, 0, 0, 12, 12],
        '!' => [4, 4, 4, 4, 4, 0, 4],
        '/' => [1, 2, 2, 4, 8, 8, 16],
        '%' => [24, 25, 2, 4, 8, 19, 3],
        '[' => [14, 8, 8, 8, 8, 8, 14],
        ']' => [14, 2, 2, 2, 2, 2, 14],
        ' ' => [0; 7],
        _ => [14, 17, 1, 2, 4, 0, 4],
    }
}

pub fn push_bitmap_text(
    result: &mut Vec<GpuPrimitive>,
    text: &str,
    position: [f32; 2],
    font_size: f32,
    text_color: [f32; 4],
    align: &str,
    layer: f32,
) {
    if !text.is_ascii() {
        unicode_text::push_text(result, text, position, font_size, text_color, align, layer);
        return;
    }
    let cell = font_size.abs().max(0.1) / 7.0;
    for (line_index, line) in text.lines().enumerate() {
        let width = line.chars().count() as f32 * cell * 6.0 - cell;
        let origin_x = match align {
            "center" => position[0] - width / 2.0,
            "right" => position[0] - width,
            _ => position[0],
        };
        let origin_y = position[1] + font_size.abs() / 2.0 - cell - line_index as f32 * cell * 9.0;
        for (character_index, character) in line.chars().enumerate() {
            for (row, bits) in glyph_rows(character).iter().enumerate() {
                for column in 0..5_u8 {
                    if bits & (1 << (4 - column)) == 0 {
                        continue;
                    }
                    result.push(GpuPrimitive {
                        position: [
                            origin_x
                                + character_index as f32 * cell * 6.0
                                + f32::from(column) * cell,
                            origin_y - row as f32 * cell,
                        ],
                        size: [cell * 0.86, cell * 0.86],
                        layer,
                        color: text_color,
                        basis: [1., 0., 0., 1.],
                    });
                }
            }
        }
    }
}

pub fn snapshot_color(value: Option<&Value>) -> [f32; 4] {
    let Some(items) = value.and_then(Value::as_array) else {
        return [0.55, 0.65, 0.72, 1.0];
    };
    let mut output = [0.55, 0.65, 0.72, 1.0];
    for (index, channel) in items.iter().take(4).enumerate() {
        output[index] = channel.as_f64().unwrap_or(f64::from(output[index])) as f32;
    }
    output
}

pub fn snapshot_vector2(value: Option<&Value>, fallback: [f32; 2]) -> [f32; 2] {
    let Some(items) = value.and_then(Value::as_array) else {
        return fallback;
    };
    [
        items
            .first()
            .and_then(Value::as_f64)
            .map_or(fallback[0], |value| value as f32),
        items
            .get(1)
            .and_then(Value::as_f64)
            .map_or(fallback[1], |value| value as f32),
    ]
}

pub fn snapshot_vector3(value: Option<&Value>, fallback: [f32; 3]) -> [f32; 3] {
    let Some(items) = value.and_then(Value::as_array) else {
        return fallback;
    };
    [
        items
            .first()
            .and_then(Value::as_f64)
            .map_or(fallback[0], |value| value as f32),
        items
            .get(1)
            .and_then(Value::as_f64)
            .map_or(fallback[1], |value| value as f32),
        items
            .get(2)
            .and_then(Value::as_f64)
            .map_or(fallback[2], |value| value as f32),
    ]
}

pub fn snapshot_quaternion(value: Option<&Value>) -> Quat {
    let Some(items) = value.and_then(Value::as_array) else {
        return Quat::IDENTITY;
    };
    let quaternion = Quat::from_xyzw(
        items.first().and_then(Value::as_f64).unwrap_or(0.0) as f32,
        items.get(1).and_then(Value::as_f64).unwrap_or(0.0) as f32,
        items.get(2).and_then(Value::as_f64).unwrap_or(0.0) as f32,
        items.get(3).and_then(Value::as_f64).unwrap_or(1.0) as f32,
    );
    if quaternion.is_finite() && quaternion.length_squared() > f32::EPSILON {
        quaternion.normalize()
    } else {
        Quat::IDENTITY
    }
}

pub fn snapshot_camera(
    snapshot: &Value,
    viewport_width: u32,
    viewport_height: u32,
) -> CameraUniform {
    let cameras = snapshot
        .get("payload")
        .and_then(|value| value.get("cameras"))
        .and_then(Value::as_array);
    let camera = cameras.and_then(|items| {
        items
            .iter()
            .find(|item| {
                item.get("space").and_then(Value::as_str) == Some("2d")
                    && item.get("primary").and_then(Value::as_bool) == Some(true)
            })
            .or_else(|| {
                items
                    .iter()
                    .find(|item| item.get("space").and_then(Value::as_str) == Some("2d"))
            })
    });
    let center = snapshot_vector2(
        camera.and_then(|value| {
            value
                .get("transform2d")
                .and_then(|value| value.get("position"))
        }),
        [16.0, 9.0],
    );
    let height = camera
        .and_then(|value| value.get("orthographicHeight"))
        .and_then(Value::as_f64)
        .map_or(18.0, |value| value as f32)
        .abs()
        .max(0.01);
    let viewport_aspect = viewport_width.max(1) as f32 / viewport_height.max(1) as f32;
    let width = height * viewport_aspect;
    let basis = camera
        .and_then(|value| value.get("viewBasis2d"))
        .and_then(Value::as_array)
        .filter(|v| v.len() == 4)
        .map_or([1., 0., 0., 1.], |v| {
            std::array::from_fn(|i| v[i].as_f64().unwrap_or(0.) as f32)
        });
    CameraUniform {
        basis,
        origin: [center[0] - width / 2.0, center[1] - height / 2.0],
        extent: [width, height],
    }
}

// Camera colors use the same display-encoded values as Studio. The native
// sRGB render target requires linear clear values to avoid a second encoding.
pub fn snapshot_3d_clear(snapshot: &Value) -> wgpu::Color {
    let camera = snapshot
        .get("payload")
        .and_then(|value| value.get("cameras"))
        .and_then(Value::as_array)
        .and_then(|items| {
            items
                .iter()
                .find(|item| {
                    item.get("space").and_then(Value::as_str) == Some("3d")
                        && item.get("primary").and_then(Value::as_bool) == Some(true)
                })
                .or_else(|| {
                    items
                        .iter()
                        .find(|item| item.get("space").and_then(Value::as_str) == Some("3d"))
                })
                .or_else(|| {
                    items.iter().find(|item| {
                        item.get("space").and_then(Value::as_str) == Some("2d")
                            && item.get("primary").and_then(Value::as_bool) == Some(true)
                    })
                })
                .or_else(|| {
                    items
                        .iter()
                        .find(|item| item.get("space").and_then(Value::as_str) == Some("2d"))
                })
        });
    let color = camera
        .and_then(|camera| camera.get("clearColor"))
        .map_or([0.03, 0.05, 0.075, 1.0], |value| {
            snapshot_color(Some(value))
        });
    let linear = |x: f32| {
        let x = f64::from(x);
        if x <= 0.04045 {
            x / 12.92
        } else {
            ((x + 0.055) / 1.055).powf(2.4)
        }
    };
    wgpu::Color {
        r: linear(color[0]),
        g: linear(color[1]),
        b: linear(color[2]),
        a: f64::from(color[3]),
    }
}

pub fn snapshot_scene3d(
    snapshot: &Value,
    viewport_width: u32,
    viewport_height: u32,
) -> Result<Scene3DUniform, String> {
    snapshot_scene3d_with_surface(snapshot,viewport_width,viewport_height,None)
}

pub(crate) fn snapshot_scene3d_with_surface(
    snapshot: &Value,
    viewport_width: u32,
    viewport_height: u32,
    surface: Option<&crate::camera_surface::CameraSurface>,
) -> Result<Scene3DUniform, String> {
    let camera = snapshot
        .get("payload")
        .and_then(|value| value.get("cameras"))
        .and_then(Value::as_array)
        .and_then(|items| {
            items
                .iter()
                .find(|item| {
                    item.get("space").and_then(Value::as_str) == Some("3d")
                        && item.get("primary").and_then(Value::as_bool) == Some(true)
                })
                .or_else(|| {
                    items
                        .iter()
                        .find(|item| item.get("space").and_then(Value::as_str) == Some("3d"))
                })
        });
    let position = snapshot_vector3(
        camera.and_then(|value| {
            value
                .get("transform3d")
                .and_then(|value| value.get("position"))
        }),
        [0.0, 6.0, 12.0],
    );
    let rotation = snapshot_quaternion(camera.and_then(|value| {
        value
            .get("transform3d")
            .and_then(|value| value.get("rotation"))
    }));
    let eye = Vec3::from_array(position);
    let direction = rotation * Vec3::NEG_Z;
    let up = rotation * Vec3::Y;
    let view = glam::camera::rh::view::look_to_mat4(eye, direction, up);
    let (view, eye) = match camera.and_then(|value| value.get("worldMatrix")) {
        Some(value) => affine_camera3d::from_value(value)?,
        None => (view, eye),
    };
    let (view, eye) = if let Some(surface) = surface.filter(|_| camera.is_some() && camera.and_then(|c| c.get("orthographicHeight")).is_none()) {
        surface.view(snapshot["payload"]["activeSceneId"].as_str(), view, eye)
    } else {
        (view, eye)
    };
    let fov = camera
        .and_then(|value| value.get("verticalFovRadians"))
        .and_then(Value::as_f64)
        .unwrap_or(std::f64::consts::FRAC_PI_3) as f32;
    let near = camera
        .and_then(|value| value.get("near"))
        .and_then(Value::as_f64)
        .unwrap_or(0.1) as f32;
    let far = camera
        .and_then(|value| value.get("far"))
        .and_then(Value::as_f64)
        .unwrap_or(1_000.0) as f32;
    let aspect = viewport_width.max(1) as f32 / viewport_height.max(1) as f32;
    let projection = match camera.and_then(|value| value.get("orthographicHeight")) {
        Some(value) => {
            let height = value
                .as_f64()
                .ok_or("NATIVE_RENDER_CAMERA_INVALID: height")? as f32;
            if !height.is_finite()
                || height <= 0.
                || !near.is_finite()
                || near <= 0.
                || !far.is_finite()
                || far <= near
            {
                return Err("NATIVE_RENDER_CAMERA_INVALID: orthographic projection".into());
            }
            glam::camera::rh::proj::directx::orthographic(
                -height * aspect / 2.,
                height * aspect / 2.,
                -height / 2.,
                height / 2.,
                near,
                far,
            )
        }
        None => glam::camera::rh::proj::directx::perspective(fov, aspect, near, far),
    };
    if !projection.is_finite() {
        return Err("NATIVE_RENDER_CAMERA_INVALID: GPU projection".into());
    }
    let light = snapshot
        .get("payload")
        .and_then(|value| value.get("lights"))
        .and_then(Value::as_array)
        .and_then(|items| {
            items
                .iter()
                .find(|item| item.get("kind").and_then(Value::as_str) != Some("point"))
        });
    let points_without_directional = light.is_none()
        && snapshot
            .get("payload")
            .and_then(|value| value.get("lights"))
            .and_then(Value::as_array)
            .is_some_and(|items| {
                items
                    .iter()
                    .any(|item| item.get("kind").and_then(Value::as_str) == Some("point"))
            });
    let direction = Vec3::from_array(snapshot_vector3(
        light.and_then(|value| value.get("direction")),
        [0.35, -1.0, 0.25],
    ))
    .normalize_or(Vec3::new(0.35, -1.0, 0.25).normalize());
    let color = light
        .and_then(|value| value.get("color"))
        .filter(|value| value.is_array())
        .map_or([1.0; 4], |value| snapshot_color(Some(value)));
    let intensity = light
        .and_then(|value| value.get("intensity"))
        .and_then(Value::as_f64)
        .unwrap_or(if points_without_directional { 0.0 } else { 1.0 }) as f32;
    Ok(Scene3DUniform {
        view_projection: (projection * view).to_cols_array_2d(),
        light_direction: [direction.x, direction.y, direction.z, 0.0],
        light_color: color,
        ambient_and_intensity: [
            light
                .and_then(|value| value.get("ambientIntensity"))
                .and_then(Value::as_f64)
                .unwrap_or(if points_without_directional {
                    0.0
                } else {
                    0.22
                })
                .clamp(0.0, 1.0) as f32,
            intensity.max(0.0),
            crate::material::water::seconds(
                snapshot.get("tick").and_then(Value::as_u64).unwrap_or(0),
                ai_game_core::TICK_PERIOD_NS,
            ),
            0.0,
        ],
        camera_position: [eye.x, eye.y, eye.z, 1.0],
    })
}

pub fn snapshot_primitives(snapshot: &impl crate::draw_source::DrawSource) -> Vec<GpuPrimitive> {
    let mut result = Vec::new();
    let drawables = snapshot.draws();
    // Sort borrowed source records once, before expanding text primitives.
    // Equal layers follow the same semantic render-ID order as Studio.
    let mut drawables: Vec<_> = drawables
        .filter(|drawable| crate::draw_source::world_primitive(drawable))
        .collect();
    drawables.sort_by(|a, b| {
        a.get("layer")
            .and_then(Value::as_f64)
            .unwrap_or(0.)
            .total_cmp(&b.get("layer").and_then(Value::as_f64).unwrap_or(0.))
            .then_with(|| {
                a.get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .cmp(b.get("id").and_then(Value::as_str).unwrap_or(""))
            })
    });
    for drawable in drawables {
        if drawable.get("visible").and_then(Value::as_bool) == Some(false) {
            continue;
        }
        if drawable.get("space").and_then(Value::as_str) == Some("ui") {
            continue;
        }
        let layer = drawable.get("layer").and_then(Value::as_f64).unwrap_or(0.0) as f32;
        let tint = snapshot_color(drawable.get("tint"));
        if drawable.get("space").and_then(Value::as_str) == Some("3d") {
            continue;
        }
        let position = snapshot_vector2(
            drawable
                .get("transform2d")
                .and_then(|value| value.get("position")),
            [0.0, 0.0],
        );
        let scale = snapshot_vector2(
            drawable
                .get("transform2d")
                .and_then(|value| value.get("scale")),
            [1.0, 1.0],
        );
        let size = snapshot_vector2(drawable.get("size"), [1.0, 1.0]);
        let actual = [size[0] * scale[0].abs(), size[1] * scale[1].abs()];
        match drawable.get("primitive").and_then(Value::as_str) {
            Some("text2d" | "ui-text") => push_bitmap_text(
                &mut result,
                drawable.get("text").and_then(Value::as_str).unwrap_or(""),
                position,
                size[0].abs().max(0.1),
                tint,
                "center",
                layer,
            ),
            Some("sprite2d" | "ui-image") => {}
            _ => {
                let matrix = drawable
                    .get("transform2d")
                    .and_then(|value| value.get("matrix"))
                    .and_then(Value::as_array)
                    .filter(|v| v.len() == 6);
                let (position, size, basis) = if let Some(m) = matrix {
                    let m = m
                        .iter()
                        .map(|v| v.as_f64().unwrap_or(0.) as f32)
                        .collect::<Vec<_>>();
                    (
                        [
                            m[4] - m[0] * size[0] / 2. - m[2] * size[1] / 2.,
                            m[5] - m[1] * size[0] / 2. - m[3] * size[1] / 2.,
                        ],
                        size,
                        [m[0], m[1], m[2], m[3]],
                    )
                } else {
                    (
                        [position[0] - actual[0] / 2., position[1] - actual[1] / 2.],
                        actual,
                        [1., 0., 0., 1.],
                    )
                };
                result.push(GpuPrimitive {
                    position,
                    size,
                    basis,
                    layer,
                    color: tint,
                });
            }
        }
    }
    result
}

pub fn snapshot_render_items(
    snapshot: &impl crate::draw_source::DrawSource,
) -> Result<Vec<RenderItem>, String> {
    if snapshot
        .header()
        .get("payload")
        .and_then(|value| value.get("controller"))
        .is_some()
    {
        return Err("NATIVE_CONTROLLER_PLAYER_WINDOW_UNAVAILABLE".into());
    }
    snapshot_render_items_inner(snapshot)
}
pub fn snapshot_mesh_draw(drawable: &Value, tick: u64) -> Result<MeshDraw, String> {
    let transform = crate::render_timeline::sum_scope("demand.mesh-trs");
    let position = Vec3::from_array(snapshot_vector3(
        drawable
            .get("transform3d")
            .and_then(|value| value.get("position")),
        [0.0, 0.0, 0.0],
    ));
    let rotation = snapshot_quaternion(
        drawable
            .get("transform3d")
            .and_then(|value| value.get("rotation")),
    );
    let scale = Vec3::from_array(snapshot_vector3(
        drawable
            .get("transform3d")
            .and_then(|value| value.get("scale")),
        [1.0, 1.0, 1.0],
    ));
    drop(transform);
    let resources = crate::render_timeline::sum_scope("demand.mesh-resources");
    let project_path = drawable
        .get("asset")
        .and_then(|value| value.get("projectPath"))
        .and_then(Value::as_str)
        .map(str::to_owned);
    let expected_hash = static_mesh_gpu::artifact_hash(drawable.get("asset"))?;
    let cache_key = drawable
        .get("asset")
        .and_then(|value| value.get("derivedHash"))
        .or_else(|| {
            drawable
                .get("asset")
                .and_then(|value| value.get("sourceHash"))
        })
        .and_then(Value::as_str)
        .map_or_else(
            || {
                project_path
                    .clone()
                    .unwrap_or_else(|| "primitive:cube".to_owned())
            },
            str::to_owned,
        );
    let cache_key = if drawable.get("animation").is_none() {
        match (project_path.as_deref(), expected_hash.as_deref()) {
            (Some(path), Some(hash)) => static_mesh_gpu::versioned_key(path, hash)?,
            _ => cache_key,
        }
    } else {
        cache_key
    };
    let texture_project_path = drawable
        .get("texture")
        .and_then(|value| value.get("projectPath"))
        .and_then(Value::as_str)
        .map(str::to_owned);
    let texture_cache_key = drawable
        .get("texture")
        .and_then(|value| value.get("derivedHash"))
        .or_else(|| {
            drawable
                .get("texture")
                .and_then(|value| value.get("sourceHash"))
        })
        .and_then(Value::as_str)
        .map(str::to_owned)
        .or_else(|| texture_project_path.clone());
    let texture_expected_hash = static_mesh_gpu::artifact_hash(drawable.get("texture"))?;
    let texture_cache_key = match (
        texture_project_path.as_deref(),
        texture_expected_hash.as_deref(),
    ) {
        (Some(path), Some(hash)) => Some(static_texture_source::key(
            path,
            hash,
            wgpu::FilterMode::Linear,
        )?),
        _ => texture_cache_key,
    };
    let animation_mesh_hash = if matches!(
        drawable
            .get("animation")
            .and_then(|value| value.get("schemaVersion"))
            .and_then(Value::as_str),
        Some("1.8.0" | "1.9.0")
    ) {
        expected_hash.clone().ok_or("RESOURCE_HASH_INVALID")?
    } else {
        drawable
            .get("asset")
            .and_then(|value| value.get("derivedHash"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    drop(resources);
    let _output = crate::render_timeline::sum_scope("demand.mesh-output");
    let terrain = super::terrain::parse(drawable, &cache_key)?;
    let mut lod_mesh_keys = native_mesh_lod::retained_keys(drawable)?;
    if lod_mesh_keys.is_empty()
        && terrain.is_none()
        && let Some(keys) = crate::content::mesh_lod_delivery::handoff_keys(
            drawable["objectId"].as_str(),
            &cache_key,
        )
        && drawable["primitive"] == "mesh3d"
        && drawable["space"] == "3d"
        && ["animation", "burst", "meshVariants", "spriteSurface"]
            .iter()
            .all(|key| drawable.get(*key).is_none())
    {
        lod_mesh_keys = keys;
    }
    let cache_key = if let Some(t) = &terrain {
        lod_mesh_keys.push(t.base_key.clone());
        t.key.clone()
    } else {
        cache_key
    };
    Ok(MeshDraw {
        stream_cell: super::stream_cells::marker(drawable)?,
        terrain,
        sprite_surface: None,
        lod_coverage: 0,
        lod_mesh_keys,
        variant_meshes: super::mesh_variants::leases(drawable)?,
        semantic_id: drawable
            .get("id")
            .and_then(Value::as_str)
            .map(str::to_owned),
        material: drawable
            .get("materialBinding")
            .map(native_material_selected::parameters)
            .transpose()?,
        texture_expected_hash,
        expected_hash,
        gpu: GpuMesh3D {
            model: if let Some(value) = drawable.get("worldMatrix") {
                let _matrix = crate::render_timeline::sum_scope("demand.mesh-matrix");
                let values: [f64; 16] =
                    serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
                let affine = animation_hierarchy::affine(&values)?;
                let matrix = affine.as_mat4();
                if !matrix.is_finite() {
                    return Err("Derived world matrix exceeds GPU range".into());
                }
                matrix.to_cols_array_2d()
            } else {
                Mat4::from_scale_rotation_translation(scale, rotation, position).to_cols_array_2d()
            },
            color: snapshot_color(drawable.get("tint")),
            alpha_cutoff: -1.0,
            toon: [-1.0, 0.0, 2.0],
            toon_shadow: [1.0; 3],
            outline: [0.0; 4],
            emissive: [0.0; 3],
            material_factors: [
                0.0,
                if drawable.get("roughness").is_some() {
                    0.0
                } else {
                    -1.0
                },
                drawable
                    .get("roughness")
                    .and_then(Value::as_f64)
                    .unwrap_or(1.0) as f32,
            ],
        },
        project_path,
        cache_key: if drawable.get("animation").is_some() {
            format!("animation:{}:{}", drawable["id"], cache_key)
        } else {
            cache_key
        },
        animation: drawable
            .get("animation")
            .map(|binding| animation_draw::AnimationDraw {
                bone_lod: drawable.get("boneLod").cloned(),
                lod: drawable.get("animationLod").cloned(),
                morph: drawable.get("morph").cloned(),
                constraints: drawable.get("constraints").cloned(),
                root_motion: drawable.get("rootMotion").cloned(),
                binding: binding.clone().into(),
                mesh_hash: animation_mesh_hash.clone(),
                mesh_id: drawable
                    .get("asset")
                    .and_then(|value| value.get("id"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned(),
                tick,
            }),
        texture_project_path,
        texture_cache_key,
    })
}
pub fn snapshot_render_items_inner(
    snapshot: &impl crate::draw_source::DrawSource,
) -> Result<Vec<RenderItem>, String> {
    snapshot_render_items_parse(snapshot, None)
}
pub fn snapshot_render_items_cached(
    snapshot: &impl crate::draw_source::DrawSource,
    cache: &mut native_mesh_parse_cache::Cache,
) -> Result<Vec<RenderItem>, String> {
    cache.begin();
    let result = snapshot_render_items_parse(snapshot, Some(cache));
    cache.finish(result.is_ok());
    result
}
pub fn snapshot_render_items_parse(
    snapshot: &impl crate::draw_source::DrawSource,
    mut cache: Option<&mut native_mesh_parse_cache::Cache>,
) -> Result<Vec<RenderItem>, String> {
    let guard = crate::render_timeline::scope("demand.private-guard");
    let mut drawables = snapshot.draws();
    let flags = drawables.frame_flags();
    if flags.map_or_else(|| drawables.any(crate::draw_source::private_binding), |(private, _)| private) {
        return Err("NATIVE_CONTROLLER_PLAYER_PRIVATE_BINDING_REJECTED".into());
    }
    drop(guard);
    let primitives = crate::render_timeline::scope("demand.primitives");
    let mut result = if flags.is_some_and(|(_, world_primitives)| !world_primitives) {
        Vec::new()
    } else {
        snapshot_primitives(snapshot).into_iter().map(RenderItem::Primitive).collect()
    };
    drop(primitives);
    let mut burst_budget = super::burst::Budget::default();
    let mut burst_eye = None;
    let drawables = snapshot.draws();
    let tick = snapshot.header()["tick"].as_u64().unwrap_or(u64::MAX);
    for drawable in drawables {
        if drawable.get("visible").and_then(Value::as_bool) == Some(false) {
            continue;
        }
        if drawable.get("primitive").and_then(Value::as_str) == Some("mesh3d") {
            let draw = if let Some(cache) = cache.as_deref_mut() {
                cache.parse(drawable, tick)?
            } else {
                std::sync::Arc::new(snapshot_mesh_draw(drawable, tick)?)
            };
            let eye = if drawable.get("burst").is_some() {
                if burst_eye.is_none() {
                    let p = snapshot_scene3d(snapshot.header(), 1, 1)?.camera_position;
                    burst_eye = Some(Vec3::new(p[0], p[1], p[2]));
                }
                burst_eye.unwrap()
            } else {
                Vec3::ZERO
            };
            super::mesh_variants::dependencies(&draw, &mut result);
            super::burst::expand_snapshot(
                drawable,
                draw,
                tick,
                eye,
                &mut result,
                &mut burst_budget,
            )?;
            continue;
        }
        let screen_space = drawable.get("space").and_then(Value::as_str) == Some("ui");
        if screen_space
            && !matches!(
                drawable.get("primitive").and_then(Value::as_str),
                Some("sprite2d" | "ui-image")
            )
        {
            let position = snapshot_vector2(
                drawable
                    .get("transform2d")
                    .and_then(|value| value.get("position")),
                [640.0, 360.0],
            );
            let scale = snapshot_vector2(
                drawable
                    .get("transform2d")
                    .and_then(|value| value.get("scale")),
                [1.0, 1.0],
            );
            let size = snapshot_vector2(drawable.get("size"), [100.0, 40.0]);
            let tint = snapshot_color(drawable.get("tint"));
            let layer = drawable
                .get("layer")
                .and_then(Value::as_f64)
                .unwrap_or(10_000.0) as f32;
            if drawable.get("primitive").and_then(Value::as_str) == Some("ui-text") {
                let mut glyphs = Vec::new();
                push_bitmap_text(
                    &mut glyphs,
                    drawable.get("text").and_then(Value::as_str).unwrap_or(""),
                    position,
                    size[0].abs().max(8.0),
                    tint,
                    "center",
                    layer,
                );
                result.extend(glyphs.into_iter().map(RenderItem::UiPrimitive));
            } else {
                let actual = [size[0] * scale[0].abs(), size[1] * scale[1].abs()];
                result.push(RenderItem::UiPrimitive(GpuPrimitive {
                    position: [position[0] - actual[0] / 2.0, position[1] - actual[1] / 2.0],
                    size: actual,
                    layer,
                    color: tint,
                    basis: [1., 0., 0., 1.],
                }));
            }
            continue;
        }
        if !matches!(
            drawable.get("primitive").and_then(Value::as_str),
            Some("sprite2d" | "ui-image")
        ) {
            continue;
        }
        let Some(asset) = drawable.get("asset") else {
            continue;
        };
        let Some(project_path) = asset.get("projectPath").and_then(Value::as_str) else {
            continue;
        };
        let cache_identity = asset
            .get("derivedHash")
            .or_else(|| asset.get("sourceHash"))
            .and_then(Value::as_str)
            .unwrap_or(project_path);
        let filter = if drawable.get("filter").and_then(Value::as_str) == Some("nearest") {
            wgpu::FilterMode::Nearest
        } else {
            wgpu::FilterMode::Linear
        };
        let position = snapshot_vector2(
            drawable
                .get("transform2d")
                .and_then(|value| value.get("position")),
            [0.0, 0.0],
        );
        let scale = snapshot_vector2(
            drawable
                .get("transform2d")
                .and_then(|value| value.get("scale")),
            [1.0, 1.0],
        );
        let size = snapshot_vector2(drawable.get("size"), [1.0, 1.0]);
        let pivot = snapshot_vector2(drawable.get("pivot"), [0.5, 0.5]);
        let atlas_pixels = match drawable.get("atlasRegionUnits") {
            None => false,
            Some(Value::String(value)) if value == "pixels" => true,
            _ => return Err("RUNTIME_SPRITE_ATLAS_INVALID: units".into()),
        };
        if atlas_pixels
            && drawable.get("atlasRegion").is_some_and(|v| {
                v.as_array().is_none_or(|rows| {
                    rows.len() != 4
                        || rows.iter().any(|v| {
                            v.as_f64().is_none_or(|n| {
                                !n.is_finite() || n.fract() != 0. || !(0. ..=4096.).contains(&n)
                            })
                        })
                })
            })
        {
            return Err("RUNTIME_SPRITE_ATLAS_INVALID: pixel coordinates".into());
        }
        let atlas_region = drawable
            .get("atlasRegion")
            .and_then(Value::as_array)
            .filter(|values| values.len() == 4)
            .map(|values| {
                [
                    values[0].as_f64().unwrap_or(0.0) as f32,
                    values[1].as_f64().unwrap_or(0.0) as f32,
                    values[2].as_f64().unwrap_or(0.0) as f32,
                    values[3].as_f64().unwrap_or(0.0) as f32,
                ]
            });
        let affine = match drawable
            .get("transform2d")
            .and_then(|value| value.get("matrix"))
        {
            Some(value) => {
                let matrix: [f64; 6] = serde_json::from_value(value.clone())
                    .map_err(|_| "RUNTIME_SPRITE_AFFINE_INVALID")?;
                if matrix
                    .iter()
                    .any(|v| !v.is_finite() || !(*v as f32).is_finite())
                {
                    return Err("RUNTIME_SPRITE_AFFINE_INVALID: GPU range".into());
                }
                Some(matrix.map(|v| v as f32))
            }
            None => None,
        };
        let expected_hash = static_mesh_gpu::artifact_hash(Some(asset))?;
        let texture_key = match expected_hash.as_deref() {
            Some(hash) => static_texture_source::key(project_path, hash, filter)?,
            None => format!("{cache_identity}:{filter:?}"),
        };
        result.push(RenderItem::Sprite(SpriteDraw {
            upload_identity: sprite_upload_events::identity(
                drawable,
                snapshot.header().get("uploadProvenance").is_some(),
            ),
            ui_raster: None,
            expected_hash,
            gpu: GpuSprite {
                position: affine.map_or(position, |m| [m[4], m[5]]),
                size: if affine.is_some() {
                    size
                } else {
                    [size[0] * scale[0].abs(), size[1] * scale[1].abs()]
                },
                layer: drawable.get("layer").and_then(Value::as_f64).unwrap_or(0.0) as f32,
                rotation: if affine.is_some() {
                    0.
                } else {
                    drawable
                        .get("transform2d")
                        .and_then(|value| value.get("rotation"))
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0) as f32
                        * std::f32::consts::PI
                        / 180.0
                },
                tint: snapshot_color(drawable.get("tint")),
                pivot,
                uv_origin: [0.0, 0.0],
                uv_size: [1.0, 1.0],
            },
            project_path: project_path.to_owned(),
            cache_key: texture_key,
            filter,
            atlas_region,
            atlas_pixels,
            affine_basis: affine.map(|m| [m[0], m[1], m[2], m[3]]),
            screen_space,
        }));
    }
    result.sort_by(|left, right| left.layer().total_cmp(&right.layer()));
    Ok(result)
}
