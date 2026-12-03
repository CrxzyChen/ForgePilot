//! Versioned camera metering and spatial policy. History belongs only to the renderer.
use ai_game_core::{Affine3D, ComponentData};
use glam::{Mat4, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
pub const TYPE: &str = "render:camera-exposure";
pub const ZONE: &str = "render:exposure-zone";
pub const VERSION: &str = "native-camera-exposure/1";

pub const INVALID: &str = "NATIVE_CAMERA_EXPOSURE_INVALID";
pub fn descriptor(d: &Value) -> Result<(), String> {
    let text = match d["type"].as_str() {
        Some(ZONE) => include_str!("../../../../schemas/native-exposure-zone-component.json"),
        _ => include_str!("../../../../schemas/native-camera-exposure-component.json"),
    };
    let expected: Value = serde_json::from_str(text).expect("built-in exposure schema");
    if d["fields"] != expected["fields"] {
        return Err("NATIVE_CAMERA_EXPOSURE_REGISTRY_INVALID".into());
    }
    Ok(())
}
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Auto {
    pub version: String,
    #[serde(rename = "minEV")]
    pub min_ev: f32,
    #[serde(rename = "maxEV")]
    pub max_ev: f32,
    #[serde(rename = "compensationEV")]
    pub compensation_ev: f32,
    pub key_value: f32,
    pub brighten_half_life_seconds: f32,
    pub darken_half_life_seconds: f32,
    pub low_percentile: f32,
    pub high_percentile: f32,
}
fn bounded(n: f32, lo: f32, hi: f32) -> bool {
    n.is_finite() && (lo..=hi).contains(&n)
}
fn ev(min: f32, max: f32, compensation: f32) -> bool {
    bounded(min, -8., 8.) && bounded(max, -8., 8.) && min <= max && bounded(compensation, -8., 8.)
}
impl Auto {
    fn validate(&self) -> Result<(), String> {
        if self.version != VERSION
            || !ev(self.min_ev, self.max_ev, self.compensation_ev)
            || !bounded(self.key_value, 0.001, 1.)
            || !bounded(self.brighten_half_life_seconds, 0.01, 10.)
            || !bounded(self.darken_half_life_seconds, 0.01, 10.)
            || !bounded(self.low_percentile, 0., 1.)
            || !bounded(self.high_percentile, 0., 1.)
            || self.low_percentile >= self.high_percentile
        {
            return Err(INVALID.into());
        }
        Ok(())
    }
}
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Zone {
    pub id: String,
    pub world_to_local: [f32; 16],
    pub half_extents: [f32; 3],
    pub blend_distance: f32,
    #[serde(deserialize_with = "priority")]
    pub priority: i32,
    #[serde(rename = "minEV")]
    pub min_ev: f32,
    #[serde(rename = "maxEV")]
    pub max_ev: f32,
    #[serde(rename = "compensationEV")]
    pub compensation_ev: f32,
}
fn priority<'de, D: serde::Deserializer<'de>>(d: D) -> Result<i32, D::Error> {
    let v = f64::deserialize(d)?;
    if !v.is_finite() || v.fract() != 0. || !(-128. ..=127.).contains(&v) {
        return Err(serde::de::Error::custom("exposure priority"));
    }
    Ok(v as i32)
}
impl Zone {
    fn validate(&self) -> Result<(), String> {
        let m = Mat4::from_cols_array(&self.world_to_local);
        if self.id.is_empty()
            || self.id.len() > 512
            || !m.is_finite()
            || !m.determinant().is_finite()
            || m.determinant().abs() <= f32::MIN_POSITIVE
            || self.world_to_local[3] != 0.
            || self.world_to_local[7] != 0.
            || self.world_to_local[11] != 0.
            || self.world_to_local[15] != 1.
            || self
                .half_extents
                .iter()
                .any(|n| !bounded(*n, f32::MIN_POSITIVE, 100000.))
            || !bounded(
                self.blend_distance,
                f32::MIN_POSITIVE,
                self.half_extents.into_iter().fold(f32::INFINITY, f32::min),
            )
            || !(-128..=127).contains(&self.priority)
            || !ev(self.min_ev, self.max_ev, self.compensation_ev)
        {
            return Err("NATIVE_EXPOSURE_ZONE_INVALID".into());
        }
        Ok(())
    }
    fn weight(&self, eye: [f32; 3]) -> f32 {
        let m = Mat4::from_cols_array(&self.world_to_local);
        let p = m.transform_point3(Vec3::from_array(eye)).abs();
        let d = Vec3::from_array(self.half_extents) - p;
        let rows = m.transpose();
        let signed = (d.x / rows.x_axis.truncate().length())
            .min(d.y / rows.y_axis.truncate().length())
            .min(d.z / rows.z_axis.truncate().length());
        let t = (signed / self.blend_distance).clamp(0., 1.);
        t * t * (3. - 2. * t)
    }
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Imaging {
    pub version: String,
    pub tone_mapping: String,
    pub auto_exposure: Auto,
    pub zones: Vec<Zone>,
}
impl Imaging {
    pub fn parse(value: &Value) -> Result<Self, String> {
        if value["zones"].as_array().is_none_or(|a| a.len() > 64) {
            return Err(INVALID.into());
        }
        let result: Self = serde_json::from_value(value.clone()).map_err(|_| INVALID)?;
        if result.version != "native-camera-imaging/2"
            || !matches!(result.tone_mapping.as_str(), "linear" | "reinhard")
        {
            return Err(INVALID.into());
        }
        result.auto_exposure.validate()?;
        let mut ids = BTreeSet::new();
        for zone in &result.zones {
            zone.validate()?;
            if !ids.insert(&zone.id) {
                return Err("NATIVE_EXPOSURE_ZONE_DUPLICATE".into());
            }
        }
        Ok(result)
    }
    pub fn at(&self, eye: [f32; 3]) -> Auto {
        let mut a = self.auto_exposure.clone();
        let mut zones: Vec<_> = self.zones.iter().collect();
        zones.sort_by_key(|z| z.priority);
        let mut start = 0;
        while start < zones.len() {
            let priority = zones[start].priority;
            let mut end = start;
            let mut sum = 0.;
            let mut policy = [0.; 3];
            while end < zones.len() && zones[end].priority == priority {
                let z = zones[end];
                let w = z.weight(eye);
                sum += w;
                for (p, v) in policy
                    .iter_mut()
                    .zip([z.min_ev, z.max_ev, z.compensation_ev])
                {
                    *p += w * v;
                }
                end += 1;
            }
            if sum > 0. {
                let alpha = sum.min(1.);
                for (p, v) in [&mut a.min_ev, &mut a.max_ev, &mut a.compensation_ev]
                    .into_iter()
                    .zip(policy)
                {
                    *p = *p * (1. - alpha) + (v / sum) * alpha;
                }
            }
            start = end;
        }
        a
    }
}
pub fn admit_source(source: &Value) -> Result<(), String> {
    let selected = source.pointer("/rendering/cameraExposure");
    let zone_count = source["program"]["components"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r[1]["component_type"] == ZONE)
        .count();
    if zone_count > 64 {
        return Err("NATIVE_EXPOSURE_ZONE_BUDGET".into());
    }
    if selected.is_some_and(|v| v != VERSION)
        || (selected.is_some() && source["version"] != "native-player/15")
    {
        return Err("NATIVE_CAMERA_EXPOSURE_SELECTION_INVALID".into());
    }
    if selected.is_none()
        && source["program"]["components"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|r| matches!(r[1]["component_type"].as_str(), Some(TYPE | ZONE)))
    {
        return Err("NATIVE_CAMERA_EXPOSURE_SELECTION_REQUIRED".into());
    }
    Ok(())
}
pub fn apply(
    values: &BTreeMap<String, ComponentData>,
    cameras: &mut [Value],
) -> Result<(), String> {
    let rows: Vec<_> = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(TYPE))
        .collect();
    if rows.is_empty() {
        return Ok(());
    }
    if rows.len() != 1 {
        return Err("NATIVE_CAMERA_EXPOSURE_DUPLICATE".into());
    }
    if values
        .values()
        .any(|c| c.component_type.as_deref() == Some(crate::native_camera_imaging::TYPE))
    {
        return Err("NATIVE_CAMERA_EXPOSURE_CONFLICT".into());
    }
    if values
        .values()
        .filter(|c| c.component_type.as_deref() == Some("render:camera3d"))
        .count()
        != 1
    {
        return Err("NATIVE_CAMERA_EXPOSURE_CAMERA_REQUIRED".into());
    }
    let row = rows[0];
    let mut a = row.value.clone();
    let mode = a
        .as_object_mut()
        .ok_or(INVALID)?
        .remove("toneMapping")
        .ok_or(INVALID)?;
    let v =
        json!({"version":"native-camera-imaging/2","toneMapping":mode,"autoExposure":a,"zones":[]});
    Imaging::parse(&v)?;
    if row.enabled {
        if cameras.len() != 1 {
            return Err("NATIVE_CAMERA_EXPOSURE_CAMERA_REQUIRED".into());
        }
        cameras[0]["imaging"] = v;
    }
    Ok(())
}
pub fn zone(
    id: &str,
    values: &BTreeMap<String, ComponentData>,
    matrix: Option<&Affine3D>,
) -> Result<Option<Value>, String> {
    let rows: Vec<_> = values
        .iter()
        .filter(|(_, c)| c.component_type.as_deref() == Some(ZONE))
        .collect();
    if rows.is_empty() {
        return Ok(None);
    }
    if rows.len() != 1 {
        return Err("NATIVE_EXPOSURE_ZONE_DUPLICATE".into());
    }
    let (_, c) = rows[0];
    let v = &c.value;
    if v.as_object().is_none_or(|o| o.len() != 7)
        || v["version"] != "native-exposure-zone/1"
        || v["halfExtents"].as_object().is_none_or(|o| o.len() != 3)
    {
        return Err("NATIVE_EXPOSURE_ZONE_INVALID".into());
    }
    if values
        .values()
        .filter(|c| c.component_type.as_deref() == Some("core:transform3d"))
        .count()
        != 1
    {
        return Err("NATIVE_EXPOSURE_ZONE_TRANSFORM_REQUIRED".into());
    }
    let m = matrix.ok_or("NATIVE_EXPOSURE_ZONE_TRANSFORM_REQUIRED")?;
    let world = [
        m[0], m[1], m[2], 0., m[3], m[4], m[5], 0., m[6], m[7], m[8], 0., m[9], m[10], m[11], 1.,
    ];
    let (inverse, _) = crate::affine_camera3d::from_matrix(world)?;
    let projected = json!({"id":id,"worldToLocal":inverse.to_cols_array(),"halfExtents":[v["halfExtents"]["x"],v["halfExtents"]["y"],v["halfExtents"]["z"]],"blendDistance":v["blendDistance"],"priority":v["priority"],"minEV":v["minEV"],"maxEV":v["maxEV"],"compensationEV":v["compensationEV"]});
    let z: Zone =
        serde_json::from_value(projected.clone()).map_err(|_| "NATIVE_EXPOSURE_ZONE_INVALID")?;
    z.validate()?;
    Ok(c.enabled.then_some(projected))
}
pub fn snapshot(snapshot: Option<&Value>) -> Result<Option<(String, Imaging)>, String> {
    let Some(s) = snapshot else { return Ok(None) };
    let Some(cameras) = s["payload"]["cameras"].as_array() else {
        return Ok(None);
    };
    for c in cameras {
        if let Some(v) = c.get("imaging") {
            if v["version"] == "native-camera-imaging/2" {
                if c["space"] != "3d" {
                    return Err("NATIVE_CAMERA_EXPOSURE_CAMERA_REQUIRED".into());
                }
                Imaging::parse(v)?;
            } else {
                crate::native_camera_imaging::settings(v)?;
            }
        }
    }
    let c = cameras
        .iter()
        .find(|c| c["space"] == "3d" && c["primary"] == true)
        .or_else(|| cameras.iter().find(|c| c["space"] == "3d"));
    let Some(c) = c.filter(|c| c["imaging"]["version"] == "native-camera-imaging/2") else {
        return Ok(None);
    };
    let id = c["id"]
        .as_str()
        .ok_or("NATIVE_CAMERA_EXPOSURE_CAMERA_REQUIRED")?;
    let identity = format!("{}:{}:{id}", s["sessionId"], s["generation"]);
    Ok(Some((identity, Imaging::parse(&c["imaging"])?)))
}
