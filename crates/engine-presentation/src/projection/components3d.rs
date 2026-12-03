//! Incremental conversion of native 3D components, independent of gameplay execution.
use crate::projection::snapshot::component;
use crate::projection::{color, render_id};
use ai_game_core::{Affine3D, ComponentData};
use serde_json::{Value, json};
use std::collections::BTreeMap;
pub const TYPES: [&str; 3] = ["render:camera3d", "render:mesh3d", "render:material"];
fn number(value: Option<&Value>, default: f64) -> Result<f64, String> {
    match value {
        None => Ok(default),
        Some(v) => v
            .as_f64()
            .filter(|n| n.is_finite())
            .ok_or("NATIVE_PLAYER_RENDER_INVALID: numeric field".into()),
    }
}
fn checked_color(value: Option<&Value>, default: [f64; 4]) -> Result<Value, String> {
    if let Some(v) = value {
        let s = v.as_str().ok_or("NATIVE_PLAYER_RENDER_INVALID: color")?;
        if !s.starts_with('#')
            || ![7, 9].contains(&s.len())
            || !s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        {
            return Err("NATIVE_PLAYER_RENDER_INVALID: color".into());
        }
    }
    Ok(color(value, default))
}
pub fn affine_fields(matrix: Option<&Affine3D>) -> Result<(Value, Value), String> {
    let m = matrix.ok_or("NATIVE_PLAYER_TRANSFORM_MISSING")?;
    // The former JSON round-trip mapped non-finite values to null before
    // deserialization. Preserve that rejection class without allocating JSON.
    if m.iter().any(|value| !value.is_finite()) {
        return Err("Invalid 3D camera world matrix".into());
    }
    let matrix = [
        m[0], m[1], m[2], 0., m[3], m[4], m[5], 0., m[6], m[7], m[8], 0., m[9], m[10], m[11], 1.,
    ];
    ai_game_rendering::affine_camera3d::from_matrix(matrix)?;
    let world = json!(matrix);
    let transform = json!({"position":[m[9],m[10],m[11]],"rotation":[0,0,0,1],"scale":[1,1,1]});
    Ok((world, transform))
}
pub fn convert<'a>(
    id: &str,
    metadata: &Value,
    values: impl IntoIterator<Item = (&'a String, &'a ComponentData)>,
    matrix: Option<&Affine3D>,
    resources: &BTreeMap<String, Value>,
) -> Result<(Vec<Value>, Vec<Value>), String> {
    let (mut camera, mut mesh, mut material) = (None, None, None);
    for (key, c) in values {
        let kind = c
            .component_type
            .as_deref()
            .ok_or("NATIVE_PLAYER_COMPONENT_TYPE_MISSING")?;
        let slot = match kind {
            "render:camera3d" => &mut camera,
            "render:mesh3d" => &mut mesh,
            "render:material" => &mut material,
            _ => {
                if kind.starts_with("render:") && kind != "render:animation" {
                    return Err(format!("NATIVE_PLAYER_RENDER_UNSUPPORTED: {kind}"));
                }
                continue;
            }
        };
        if c.enabled && slot.replace((key, &c.value)).is_some() {
            return Err(format!(
                "NATIVE_PLAYER_RENDER_UNSUPPORTED: duplicate {kind}"
            ));
        }
    }
    let material = material.map(|v| v.1);
    if let Some((_, m)) = mesh {
        if m.get("primitive").and_then(Value::as_str).unwrap_or("cube") != "cube"
            || m.get("material").is_some_and(|v| v != "")
        {
            return Err(
                "NATIVE_PLAYER_RENDER_UNSUPPORTED: mesh resources or non-cube primitive".into(),
            );
        }
    }
    let mesh_id = mesh.and_then(|(_, m)| m.get("mesh"));
    let asset = match mesh_id {
        None => None,
        Some(Value::String(id)) if id.is_empty() => None,
        Some(Value::String(id)) => Some(
            resources
                .get(id)
                .filter(|r| r["kind"] == "mesh")
                .ok_or("NATIVE_PLAYER_RENDER_UNSUPPORTED: undeclared mesh resource")?,
        ),
        _ => return Err("NATIVE_PLAYER_RENDER_INVALID: mesh id".into()),
    };
    let texture = match material.and_then(|m| m.get("texture")) {
        None => None,
        Some(Value::String(id)) if id.is_empty() => None,
        Some(Value::String(id)) => Some(
            resources
                .get(id)
                .filter(|r| r["kind"] == "image")
                .ok_or("NATIVE_PLAYER_RENDER_UNSUPPORTED: undeclared image resource")?,
        ),
        _ => return Err("NATIVE_PLAYER_RENDER_INVALID: texture id".into()),
    };
    let roughness = number(material.and_then(|m| m.get("roughness")), 0.7)?;
    if !(0.0..=1.0).contains(&roughness) {
        return Err("NATIVE_PLAYER_RENDER_INVALID: roughness".into());
    }
    let tint = checked_color(
        material.and_then(|m| m.get("color")),
        // Embedded resource materials own their colors. A missing/disabled
        // override must not apply the unmaterialed primitive's placeholder tint.
        if asset.is_some() && material.is_none() {
            [1., 1., 1., 1.]
        } else {
            [0.55, 0.65, 0.72, 1.]
        },
    )?;
    if tint[3].as_f64() != Some(1.) {
        return Err("NATIVE_PLAYER_RENDER_UNSUPPORTED: transparent primitive material".into());
    }
    if camera.is_none() && mesh.is_none() {
        return Ok((vec![], vec![]));
    }
    let (world, transform) = affine_fields(matrix)?;
    let mut cameras = Vec::new();
    let mut drawables = Vec::new();
    if let Some((key, c)) = camera {
        let fov = number(c.get("fieldOfView"), 60.)?;
        let near = number(c.get("near"), 0.1)?;
        let far = number(c.get("far"), 1000.)?;
        if fov <= 0.
            || fov >= 180.
            || near <= 0.
            || near as f32 <= 0.
            || (fov.to_radians() as f32) <= 0.
            || (fov.to_radians() as f32) >= std::f32::consts::PI
            || far <= near
            || !(near as f32).is_finite()
            || !(far as f32).is_finite()
            || far as f32 <= near as f32
        {
            return Err("NATIVE_PLAYER_RENDER_INVALID: camera projection".into());
        }
        let radians = (fov * std::f64::consts::PI / 180. * 1e12).round() / 1e12;
        let mut row = json!({"space":"3d","primary":c.get("primary")!=Some(&Value::Bool(false)),
            "verticalFovRadians":radians,"near":near,"far":far});
        let fields = row.as_object_mut().expect("camera output object");
        fields.insert("id".into(), Value::String(render_id(id, key)));
        fields.insert(
            "clearColor".into(),
            checked_color(c.get("clearColor"), [0.03, 0.05, 0.075, 1.])?,
        );
        cameras.push(row);
    }
    if let Some((key, _)) = mesh {
        let mut drawable = json!({"objectId":id,"space":"3d","primitive":"mesh3d",
            "visible":metadata.get("visible")!=Some(&Value::Bool(false)),"layer":metadata.get("order").and_then(Value::as_f64).unwrap_or(0.),
            "roughness":roughness});
        let fields = drawable.as_object_mut().expect("mesh output object");
        fields.insert("id".into(), Value::String(render_id(id, key)));
        fields.insert("tint".into(), tint);
        if let Some(asset) = asset {
            drawable["asset"] = asset.clone();
        }
        if let Some(texture) = texture {
            drawable["texture"] = texture.clone();
        }
        drawables.push(drawable);
    }
    // Each row owns its fields. Only simultaneous camera/mesh output needs a
    // second affine copy; a single output consumes the prepared values directly.
    match (cameras.first_mut(), drawables.first_mut()) {
        (Some(camera), Some(mesh)) => {
            camera["worldMatrix"] = world.clone();
            camera["transform3d"] = transform.clone();
            mesh["worldMatrix"] = world;
            mesh["transform3d"] = transform;
        }
        (Some(row), None) | (None, Some(row)) => {
            row["worldMatrix"] = world;
            row["transform3d"] = transform;
        }
        (None, None) => unreachable!("nonempty selected 3D output"),
    }
    Ok((cameras, drawables))
}

#[cfg(test)]
#[path = "components3d_tests.rs"]
mod preparation_tests;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_render3d_preserves_embedded_material_color_without_override() {
        let identity = [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.];
        let mut values = BTreeMap::from([(
            "instance:mesh".into(),
            ComponentData {
                enabled: true,
                component_type: Some("render:mesh3d".into()),
                value: json!({"primitive":"cube","mesh":"fixture:mesh","material":""}),
            },
        )]);
        let resources = BTreeMap::from([(
            "fixture:mesh".into(),
            json!({
                "id":"fixture:mesh","kind":"mesh","projectPath":"assets/model.glb","sourceHash":"a".repeat(64)
            }),
        )]);
        let tint = |values: &BTreeMap<String, ComponentData>| {
            convert(
                "fixture:model",
                &json!({"visible":true}),
                values,
                Some(&identity),
                &resources,
            )
            .unwrap()
            .1[0]["tint"]
                .clone()
        };
        assert_eq!(tint(&values), json!([1., 1., 1., 1.]));
        values.insert(
            "instance:material".into(),
            ComponentData {
                enabled: true,
                component_type: Some("render:material".into()),
                value: json!({"color":"#ff0000"}),
            },
        );
        assert_eq!(tint(&values), json!([1., 0., 0., 1.]));
        values.get_mut("instance:material").unwrap().enabled = false;
        assert_eq!(tint(&values), json!([1., 1., 1., 1.]));
        values.get_mut("instance:mesh").unwrap().value["mesh"] = json!("");
        assert_eq!(tint(&values), json!([0.55, 0.65, 0.72, 1.]));
    }
    #[test]
    fn native_material_image_uses_admitted_semantic_kind_and_detached_metadata() {
        let identity = [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.];
        let component = |kind: &str, value: Value| ComponentData {
            enabled: true,
            component_type: Some(kind.into()),
            value,
        };
        let values = BTreeMap::from([
            (
                "instance:mesh".into(),
                component(
                    "render:mesh3d",
                    json!({"primitive":"cube","mesh":"fixture:mesh","material":""}),
                ),
            ),
            (
                "instance:material".into(),
                component(
                    "render:material",
                    json!({"texture":"fixture:image","roughness":0.7,"color":"#ffffff"}),
                ),
            ),
        ]);
        let mesh = json!({"id":"fixture:mesh","kind":"mesh","projectPath":"assets/mesh.obj","sourceHash":"a".repeat(64)});
        let image = json!({"id":"fixture:image","kind":"image","projectPath":"assets/image.png","sourceHash":"b".repeat(64)});
        let mut resources = BTreeMap::from([
            ("fixture:mesh".into(), mesh.clone()),
            ("fixture:image".into(), image.clone()),
        ]);
        let metadata = json!({"visible":true,"order":0});
        let (_, drawables) = convert(
            "fixture:actor",
            &metadata,
            &values,
            Some(&identity),
            &resources,
        )
        .unwrap();
        assert_eq!(drawables[0]["asset"], mesh);
        assert_eq!(drawables[0]["texture"], image);
        resources.get_mut("fixture:image").unwrap()["kind"] = json!("mesh");
        assert!(
            convert(
                "fixture:actor",
                &metadata,
                &values,
                Some(&identity),
                &resources
            )
            .is_err()
        );
        resources.insert("fixture:image".into(), image);
        resources.get_mut("fixture:mesh").unwrap()["kind"] = json!("image");
        assert!(
            convert(
                "fixture:actor",
                &metadata,
                &values,
                Some(&identity),
                &resources
            )
            .is_err()
        );
        assert!(
            convert(
                "fixture:actor",
                &metadata,
                &values,
                Some(&identity),
                &BTreeMap::new()
            )
            .is_err()
        );
    }
    #[test]
    fn native_render3d_rejects_unsupported_resources_and_invalid_camera_material() {
        let identity = [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.];
        let data = |kind: &str, value: Value| ComponentData {
            enabled: true,
            component_type: Some(kind.into()),
            value,
        };
        let mesh = data(
            "render:mesh3d",
            json!({"primitive":"cube","mesh":"","material":""}),
        );
        let mut values = BTreeMap::from([("instance:mesh".into(), mesh)]);
        let metadata = json!({"order":0,"visible":true});
        assert_eq!(
            convert(
                "fixture:cube",
                &metadata,
                &values,
                Some(&identity),
                &BTreeMap::new()
            )
            .unwrap()
            .1
            .len(),
            1
        );
        for field in ["primitive", "mesh", "material"] {
            let mut invalid = values.clone();
            invalid.get_mut("instance:mesh").unwrap().value[field] = json!("unsupported");
            assert!(
                convert(
                    "fixture:cube",
                    &metadata,
                    &invalid,
                    Some(&identity),
                    &BTreeMap::new()
                )
                .is_err()
            );
        }
        for value in [
            json!({"texture":"asset:image"}),
            json!({"roughness":2}),
            json!({"color":"bad"}),
            json!({"color":"#ffffff80"}),
        ] {
            let mut invalid = values.clone();
            invalid.insert("instance:color".into(), data("render:material", value));
            assert!(
                convert(
                    "fixture:cube",
                    &metadata,
                    &invalid,
                    Some(&identity),
                    &BTreeMap::new()
                )
                .is_err()
            );
        }
        for value in [
            json!({"fieldOfView":180}),
            json!({"near":1,"far":0.1}),
            json!({"near":0}),
            json!({"near":1e-100}),
            json!({"fieldOfView":1e-100}),
        ] {
            let mut invalid = values.clone();
            invalid.insert("instance:camera".into(), data("render:camera3d", value));
            assert!(
                convert(
                    "fixture:cube",
                    &metadata,
                    &invalid,
                    Some(&identity),
                    &BTreeMap::new()
                )
                .is_err()
            );
        }
        values.get_mut("instance:mesh").unwrap().enabled = false;
        assert!(
            convert(
                "fixture:cube",
                &metadata,
                &values,
                Some(&identity),
                &BTreeMap::new()
            )
            .unwrap()
            .1
            .is_empty()
        );
    }
}
