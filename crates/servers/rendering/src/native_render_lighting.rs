//! R15 bounded detached point-light preparation. The private GPU arrays below
//! never enter authoring/SDK protocols; source lights retain semantic identities.
//! This module alone does not install the selected content/render backend.
use bytemuck::{Pod, Zeroable};
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeSet;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable)]
pub struct PointLightUniform {
    pub position_radius: [f32; 4],
    pub color_intensity: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable)]
pub struct PointLightingUniform {
    pub lights: [PointLightUniform; 4],
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    id: String,
    position: [f64; 3],
    radius: f64,
    color: [f64; 4],
    intensity: f64,
}

fn semantic(value: &str) -> bool {
    if value.len() > 256 {
        return false;
    }
    let Some((namespace, local)) = value.split_once(':') else {
        return false;
    };
    namespace
        .as_bytes()
        .first()
        .is_some_and(u8::is_ascii_lowercase)
        && namespace
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
        && local
            .as_bytes()
            .first()
            .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && local
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
}

/// At most four validated lights; zero entries mean no local contribution.
/// The public identity and admission are checked before conversion to a private
/// fixed GPU layout. Caller owns source-revision/device-generation invalidation.
pub fn prepare(points: &[Value]) -> Result<PointLightingUniform, String> {
    if points.len() > 4 {
        return Err("NATIVE_RENDER_LIGHT_BUDGET: at most four point lights".into());
    }
    let mut ids = BTreeSet::new();
    let mut result = PointLightingUniform::zeroed();
    for (index, value) in points.iter().enumerate() {
        let source: Source = serde_json::from_value(value.clone())
            .map_err(|error| format!("NATIVE_RENDER_LIGHT_INVALID: {error}"))?;
        if !semantic(&source.id) || !ids.insert(source.id.clone()) {
            return Err("NATIVE_RENDER_LIGHT_INVALID: semantic identity".into());
        }
        if source
            .position
            .iter()
            .any(|v| !v.is_finite() || !(*v as f32).is_finite())
            || !source.radius.is_finite()
            || source.radius <= 0.
            || source.radius > 100.
            || !(source.radius as f32).is_normal()
            || !source.intensity.is_finite()
            || !(0. ..=16.).contains(&source.intensity)
            || source
                .color
                .iter()
                .any(|v| !v.is_finite() || !(0. ..=1.).contains(v))
            || source.color[3] != 1.
        {
            return Err("NATIVE_RENDER_LIGHT_INVALID: finite selected GPU range".into());
        }
        result.lights[index] = PointLightUniform {
            position_radius: [
                source.position[0] as f32,
                source.position[1] as f32,
                source.position[2] as f32,
                source.radius as f32,
            ],
            color_intensity: [
                source.color[0] as f32,
                source.color[1] as f32,
                source.color[2] as f32,
                source.intensity as f32,
            ],
        };
    }
    Ok(result)
}

/// Only detached committed projection values are consumed. This does not admit
/// source components or install a new SDK/content version.
pub fn from_snapshot(snapshot: &Value) -> Result<PointLightingUniform, String> {
    let Some(rows) = snapshot
        .pointer("/payload/lights")
        .and_then(Value::as_array)
    else {
        return prepare(&[]);
    };
    let mut points = Vec::with_capacity(4);
    for row in rows {
        if row.get("kind").and_then(Value::as_str) != Some("point") {
            continue;
        }
        if rows.len() > 5 || points.len() == 4 {
            return Err(
                "NATIVE_RENDER_LIGHT_BUDGET: at most four point/one directional lights".into(),
            );
        }
        let object = row
            .as_object()
            .ok_or("NATIVE_RENDER_LIGHT_INVALID: light record")?;
        if object.keys().any(|key| {
            ![
                "id",
                "objectId",
                "kind",
                "position",
                "radius",
                "color",
                "intensity",
                "ambientIntensity",
                "burst",
            ]
            .contains(&key.as_str())
        }) || row.get("ambientIntensity").and_then(Value::as_f64) != Some(0.)
        {
            return Err("NATIVE_RENDER_LIGHT_INVALID: unsupported point fields or ambient".into());
        }
        let mut intensity = row["intensity"]
            .as_f64()
            .ok_or("NATIVE_RENDER_LIGHT_INVALID")?;
        let mut position = row["position"].clone();
        if let Some(value) = row.get("burst") {
            let burst = crate::visual::burst::Burst::parse(value)?;
            intensity *= burst
                .phase(snapshot["tick"].as_u64().ok_or("NATIVE_BURST3D_INVALID")?)
                .map_or(0., |(_, a)| a as f64);
            if value["worldSpace"] == true {
                position = serde_json::json!([
                    value["origin"]["x"],
                    value["origin"]["y"],
                    value["origin"]["z"]
                ]);
            }
        }
        points.push(serde_json::json!({"id":row["id"], "position":position,
            "radius":row["radius"], "color":row["color"], "intensity":intensity}));
    }
    if !points.is_empty() {
        let mut ids = BTreeSet::new();
        let mut directional = 0;
        for row in rows {
            match row.get("kind").and_then(Value::as_str) {
                Some("point") => (),
                Some("directional") => directional += 1,
                _ => {
                    return Err(
                        "NATIVE_RENDER_LIGHT_INVALID: explicit selected kind required".into(),
                    );
                }
            }
            let id = row
                .get("id")
                .and_then(Value::as_str)
                .ok_or("NATIVE_RENDER_LIGHT_INVALID: semantic identity")?;
            if !semantic(id)
                || !ids.insert(id)
                || row
                    .get("objectId")
                    .is_some_and(|value| !value.as_str().is_some_and(semantic))
            {
                return Err("NATIVE_RENDER_LIGHT_INVALID: semantic identity".into());
            }
        }
        if directional > 1 {
            return Err("NATIVE_RENDER_LIGHT_BUDGET: at most one directional light".into());
        }
    }
    prepare(&points)
}

/// Renderer/device-local value cache. Upload counts describe only the separate
/// dynamic lighting buffer, never static meshes, textures or world work.
#[derive(Debug, Default)]
pub struct LightingCache {
    pub value: Option<PointLightingUniform>,
    pub uploads: u64,
}
impl LightingCache {
    pub fn changed(&mut self, value: PointLightingUniform) -> bool {
        if self.value == Some(value) {
            return false;
        }
        self.value = Some(value);
        self.uploads = self.uploads.saturating_add(1);
        true
    }
}

/// Analytical reference for the bounded GPU falloff, not a headless render claim.
#[cfg(test)]
pub fn attenuation(distance: f32, radius: f32) -> f32 {
    if !distance.is_finite()
        || distance < 0.
        || !radius.is_normal()
        || radius <= 0.
        || distance >= radius
    {
        return 0.;
    }
    let relative = distance / radius;
    let window = 1. - relative.powi(4);
    window * window / (distance * distance).max(1.)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn point(index: usize) -> Value {
        json!({"id":format!("light:point-{index}"),"position":[12.,8.,-8.],"radius":20.,"color":[1.,0.5,0.25,1.],"intensity":4.})
    }
    #[test]
    fn four_semantic_lights_use_bounded_private_layout_and_zeros() {
        assert_eq!(std::mem::size_of::<PointLightUniform>(), 32);
        assert_eq!(std::mem::size_of::<PointLightingUniform>(), 128);
        assert_eq!(prepare(&[]).unwrap(), PointLightingUniform::zeroed());
        let sources: Vec<_> = (0..4).map(point).collect();
        let prepared = prepare(&sources).unwrap();
        assert_eq!(prepared.lights[3].position_radius, [12., 8., -8., 20.]);
        assert_eq!(prepared.lights[3].color_intensity, [1., 0.5, 0.25, 4.]);
        let one = prepare(&sources[..1]).unwrap();
        assert_eq!(one.lights[1], PointLightUniform::zeroed());
    }
    #[test]
    fn malformed_capacity_identity_shape_and_gpu_ranges_reject() {
        assert!(
            prepare(&(0..5).map(point).collect::<Vec<_>>())
                .unwrap_err()
                .contains("BUDGET")
        );
        assert!(prepare(&[point(0), point(0)]).is_err());
        for (key, invalid) in [
            ("id", json!("0x12345")),
            ("radius", json!(0)),
            ("radius", json!(101)),
            ("radius", json!(1e-40)),
            ("position", json!([1e300, 0, 0])),
            ("position", json!([0, 0])),
            ("color", json!([1, 1, 1, 0])),
            ("color", json!([2, 1, 1, 1])),
            ("intensity", json!(17)),
            ("handle", json!(1)),
        ] {
            let mut value = point(0);
            value[key] = invalid;
            assert!(prepare(&[value]).is_err(), "{key}");
        }
    }
    #[test]
    fn falloff_is_finite_and_zero_at_or_outside_radius() {
        assert_eq!(attenuation(0., 20.), 1.);
        assert!((attenuation(10., 20.) - 0.0087890625).abs() < 1e-8);
        assert_eq!(attenuation(20., 20.), 0.);
        assert_eq!(attenuation(21., 20.), 0.);
        assert_eq!(attenuation(0., 0.), 0.);
        assert_eq!(attenuation(f32::NAN, 20.), 0.);
        let values: Vec<_> = (0..200).map(|i| attenuation(i as f32 / 10., 20.)).collect();
        assert!(values.iter().all(|v| v.is_finite() && *v >= 0. && *v <= 1.));
        assert!(values.windows(2).all(|pair| pair[1] <= pair[0]));
    }
    #[test]
    fn committed_projection_and_device_local_cache_reject_invalid_before_update() {
        let mut source = point(0);
        source["kind"] = json!("point");
        source["ambientIntensity"] = json!(0);
        let snapshot = json!({"payload":{"lights":[source.clone()]}});
        let value = from_snapshot(&snapshot).unwrap();
        let mut cache = LightingCache::default();
        assert!(cache.changed(value));
        assert!(!cache.changed(from_snapshot(&snapshot).unwrap()));
        assert_eq!(cache.uploads, 1);
        for key in ["shadow", "direction", "gpuHandle"] {
            let mut invalid = snapshot.clone();
            invalid["payload"]["lights"][0][key] = json!(null);
            assert!(from_snapshot(&invalid).is_err());
            assert_eq!(cache.value, Some(value));
            assert_eq!(cache.uploads, 1);
        }
        assert!(cache.changed(from_snapshot(&json!({"payload":{"lights":[]}})).unwrap()));
        assert_eq!(cache.uploads, 2);
        let mut recreated = LightingCache::default();
        assert!(recreated.changed(value));
        assert_eq!(recreated.uploads, 1);
        assert!(from_snapshot(&json!({"payload":{"lights":vec![source;6]}})).is_err());
        let point = snapshot["payload"]["lights"][0].clone();
        assert!(from_snapshot(&json!({"payload":{"lights":[point.clone(), {"id":"light:a","kind":"directional"},{"id":"light:b","kind":"directional"}]}})).is_err());
        assert!(from_snapshot(&json!({"payload":{"lights":[point.clone(), {"id":point["id"],"kind":"directional"}]}})).is_err());
        let mut invalid = snapshot.clone();
        invalid["payload"]["lights"][0]["objectId"] = json!(17);
        assert!(from_snapshot(&invalid).is_err());
    }
}
