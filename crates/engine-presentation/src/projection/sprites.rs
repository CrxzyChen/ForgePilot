//! Selected sprite source adapter; detached DTOs, never ECS or renderer handles.
use serde_json::{Value, json};
use std::collections::BTreeMap;
pub const TYPE: &str = "render:sprite2d";
pub fn validate_descriptor(
    registry: &Value,
    resources: &BTreeMap<String, Value>,
) -> Result<(), String> {
    let descriptors = registry["components"]
        .as_array()
        .ok_or("NATIVE_RENDER_REGISTRY_INVALID")?;
    for descriptor in descriptors.iter().filter(|d| d["type"] == TYPE) {
        let ids = resources
            .iter()
            .filter(|(_, r)| r["kind"] == "image")
            .map(|(id, _)| id.clone())
            .collect::<Vec<_>>();
        if ids.is_empty() || ids.len() > 64 {
            return Err("NATIVE_RENDER_SPRITE_INVALID: image catalog size".into());
        }
        let mut expected: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-sprite2d-component.json"
        ))
        .map_err(|e| e.to_string())?;
        expected["fields"][0]["default"] = json!(ids[0]);
        expected["fields"][0]["constraints"] = json!({"enum":ids});
        let fields = descriptor["fields"]
            .as_array()
            .ok_or("NATIVE_RENDER_REGISTRY_INVALID: sprite")?;
        let expected = expected["fields"].as_array().unwrap();
        if fields.len() != 7
            || expected
                .iter()
                .any(|e| fields.iter().filter(|f| *f == e).count() != 1)
        {
            return Err("NATIVE_RENDER_REGISTRY_INVALID: selected sprite schema".into());
        }
    }
    Ok(())
}
fn invalid() -> String {
    "NATIVE_RENDER_SPRITE_INVALID".into()
}
pub use crate::projection::camera2d::validate as validate_camera2d;

fn valid_color(s: &str, opaque: bool) -> bool {
    matches!(s.len(), 7 | 9)
        && s.starts_with('#')
        && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        && (!opaque || s.len() == 7 || s.as_bytes()[7..].iter().all(|c| *c == b'f' || *c == b'F'))
}
pub fn convert(
    id: &str,
    key: &str,
    v: &Value,
    metadata: &Value,
    transform: &Value,
    resources: &BTreeMap<String, Value>,
) -> Result<Value, String> {
    let object = v.as_object().ok_or_else(invalid)?;
    if object.len() != 7
        || object.keys().any(|k| {
            ![
                "texture",
                "size",
                "pivot",
                "tint",
                "filter",
                "layer",
                "atlasRegion",
            ]
            .contains(&k.as_str())
        })
    {
        return Err(invalid());
    }
    let vec2 = |field: &str, min: f64, max: f64| -> Result<[f64; 2], String> {
        let value = v[field].as_object().ok_or_else(invalid)?;
        if value.len() != 2 || value.keys().any(|k| k != "x" && k != "y") {
            return Err(invalid());
        }
        let x = value["x"].as_f64().ok_or_else(invalid)?;
        let y = value["y"].as_f64().ok_or_else(invalid)?;
        if [x, y]
            .iter()
            .any(|n| !n.is_finite() || !(*n as f32).is_finite() || *n < min || *n > max)
        {
            return Err(invalid());
        }
        Ok([x, y])
    };
    let size = vec2("size", 0.001, 100000.)?;
    let pivot = vec2("pivot", 0., 1.)?;
    let layer = v["layer"].as_f64().ok_or_else(invalid)?;
    if !layer.is_finite()
        || layer.abs() > 1000000.
        || !matches!(v["filter"].as_str(), Some("nearest" | "linear"))
        || !v["tint"].as_str().is_some_and(|s| valid_color(s, false))
    {
        return Err(invalid());
    }
    let asset = resources
        .get(v["texture"].as_str().ok_or_else(invalid)?)
        .filter(|r| r["kind"] == "image")
        .ok_or_else(invalid)?;
    let region = v["atlasRegion"].as_str().ok_or_else(invalid)?;
    if region.len() > 64 {
        return Err(invalid());
    }
    let mut result = json!({"id":crate::projection::render_id(id,key),"objectId":id,"space":"2d","primitive":"sprite2d","visible":metadata["visible"]!=false,"layer":layer,"transform2d":transform,"asset":asset,"tint":crate::projection::color(Some(&v["tint"]),[1.;4]),"size":size,"pivot":pivot,"filter":v["filter"],"atlasRegionUnits":"pixels"});
    if !region.is_empty() {
        let r = region
            .split(',')
            .map(|s| {
                if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) {
                    s.parse::<u32>().map_err(|_| invalid())
                } else {
                    Err(invalid())
                }
            })
            .collect::<Result<Vec<_>, _>>()?;
        if r.len() != 4
            || r.iter().any(|n| *n > 4096)
            || r[2] == 0
            || r[3] == 0
            || r[0] + r[2] > 4096
            || r[1] + r[3] > 4096
        {
            return Err(invalid());
        }
        result["atlasRegion"] = json!(r);
    }
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_sprite_image_enum_is_bound_to_resource_kind_and_exact_fields() {
        let resources = BTreeMap::from([
            (
                "image:atlas".into(),
                json!({"id":"image:atlas","kind":"image"}),
            ),
            ("mesh:cube".into(), json!({"id":"mesh:cube","kind":"mesh"})),
        ]);
        let mut descriptor: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-sprite2d-component.json"
        ))
        .unwrap();
        descriptor["fields"][0]["default"] = json!("image:atlas");
        descriptor["fields"][0]["constraints"] = json!({"enum":["image:atlas"]});
        let registry = json!({"components":[descriptor]});
        validate_descriptor(&registry, &resources).unwrap();
        for value in [
            json!({"enum":["mesh:cube"]}),
            json!({"enum":["image:atlas","image:missing"]}),
            json!({"enum":[]}),
        ] {
            let mut bad = registry.clone();
            bad["components"][0]["fields"][0]["constraints"] = value;
            assert!(validate_descriptor(&bad, &resources).is_err());
        }
        let mut bad = registry.clone();
        bad["components"][0]["fields"][1]
            .as_object_mut()
            .unwrap()
            .remove("constraints");
        assert!(validate_descriptor(&bad, &resources).is_err());
        assert!(validate_descriptor(&registry, &BTreeMap::new()).is_err());
    }
    #[test]
    fn selected_sprite_explicit_pixel_region_color_and_full_affine_dto_are_checked() {
        let resource = json!({"id":"image:atlas","kind":"image","projectPath":"assets/atlas.png","sourceHash":"a".repeat(64)});
        let resources = BTreeMap::from([("image:atlas".into(), resource.clone())]);
        let value = json!({"texture":"image:atlas","size":{"x":2,"y":3},"pivot":{"x":0.25,"y":0.75},"tint":"#80808080","filter":"nearest","layer":2,"atlasRegion":"0,0,1,1"});
        let transform =
            json!({"position":[3,4],"rotation":0,"scale":[1,1],"matrix":[-1,0.25,0.5,2,3,4]});
        let row = convert(
            "fixture:sprite",
            "instance:sprite2d",
            &value,
            &json!({"visible":true}),
            &transform,
            &resources,
        )
        .unwrap();
        assert_eq!(row["atlasRegionUnits"], "pixels");
        assert_eq!(row["atlasRegion"], json!([0, 0, 1, 1]));
        assert_eq!(row["transform2d"], transform);
        assert_eq!(row["asset"], resource);
        assert_eq!(
            row["tint"],
            json!([
                0.501960784314,
                0.501960784314,
                0.501960784314,
                0.501960784314
            ])
        );
        for (field, bad_value) in [
            ("atlasRegion", json!("0,0,0,1")),
            ("atlasRegion", json!("0,0,0.5,1")),
            ("atlasRegion", json!("4096,0,1,1")),
            ("texture", json!("image:missing")),
            ("filter", json!("trilinear")),
            ("size", json!({"x":0,"y":1})),
            ("pivot", json!({"x":2,"y":0})),
            ("tint", json!("white")),
            ("layer", json!(1000001)),
        ] {
            let mut bad = value.clone();
            bad[field] = bad_value;
            assert!(
                convert(
                    "fixture:sprite",
                    "instance:sprite2d",
                    &bad,
                    &json!({}),
                    &transform,
                    &resources
                )
                .is_err(),
                "{field}"
            );
        }
        validate_camera2d(&json!({"zoom":1,"primary":true,"clearColor":"#000000"})).unwrap();
        assert!(
            validate_camera2d(&json!({"zoom":0,"primary":true,"clearColor":"#000000"})).is_err()
        );
    }
}
