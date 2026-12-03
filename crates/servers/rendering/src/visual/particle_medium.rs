//! Appearance of committed particle output, independent of emission scheduling.
use ai_game_core::ComponentData;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
pub const TYPE: &str = "render:particle-medium";
#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Lighting {
    Unlit,
    Smoke,
}
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Medium {
    pub version: String,
    pub soft_distance: f32,
    pub density: f32,
    pub lighting: Lighting,
    pub scattering: f32,
}
impl Medium {
    pub fn parse(v: &Value, burst: &Value) -> Result<Self, String> {
        let _parse = crate::render_timeline::sum_scope("particles.medium-parse");
        let m = Self::deserialize(v).map_err(|_| "NATIVE_PARTICLE_MEDIUM_INVALID")?;
        if m.version != "native-particle-medium/1"
            || !m.soft_distance.is_finite()
            || !(0. ..=10.).contains(&m.soft_distance)
            || !m.density.is_finite()
            || !(0.01..=4.).contains(&m.density)
            || !m.scattering.is_finite()
            || !(-0.5..=0.6).contains(&m.scattering)
        {
            return Err("NATIVE_PARTICLE_MEDIUM_INVALID".into());
        }
        m.validate_burst(burst)?;
        Ok(m)
    }
    // Appearance is validated once per immutable snapshot. Every emission still
    // checks its own compatible surface/lighting, including expired captures.
    pub fn validate_burst(&self, burst: &Value) -> Result<(), String> {
        if burst["lighting"] != "unlit"
            || !matches!(burst["surface"].as_str(), Some("alpha" | "additive"))
            || (self.lighting == Lighting::Smoke && burst["surface"] != "alpha")
        {
            return Err("NATIVE_PARTICLE_MEDIUM_INVALID".into());
        }
        Ok(())
    }
    pub fn instance(&self) -> [f32; 4] {
        [
            self.soft_distance,
            self.density,
            self.scattering,
            if self.lighting == Lighting::Smoke {
                2.
            } else {
                1.
            },
        ]
    }
}
pub fn source(values: &BTreeMap<String, ComponentData>) -> Result<Option<Value>, String> {
    let rows: Vec<_> = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(TYPE))
        .collect();
    if rows.is_empty() {
        return Ok(None);
    }
    let bursts: Vec<_> = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(super::burst::TYPE))
        .collect();
    let meshes = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some("render:mesh3d"))
        .count();
    if rows.len() != 1 || bursts.len() != 1 || meshes != 1 {
        return Err("NATIVE_PARTICLE_MEDIUM_INVALID".into());
    }
    Medium::parse(&rows[0].value, &bursts[0].value)?;
    Ok(rows[0].enabled.then(|| rows[0].value.clone()))
}
pub fn validate_descriptor(d: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../../schemas/native-particle-medium-component.json"
    ))
    .unwrap();
    if d["fields"] != expected["fields"] {
        return Err("NATIVE_PARTICLE_MEDIUM_REGISTRY_INVALID".into());
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn bounded_versioned_appearance() {
        let v = json!({"version":"native-particle-medium/1","softDistance":0.2,"density":1,"lighting":"smoke","scattering":0.2});
        let b = json!({"surface":"alpha","lighting":"unlit"});
        assert!(Medium::parse(&v, &b).is_ok());
        for (key, value) in [
            ("version", json!("/2")),
            ("softDistance", json!(-1)),
            ("density", json!(0)),
            ("scattering", json!(1)),
            ("extra", json!(true)),
        ] {
            let mut bad = v.clone();
            bad[key] = value;
            assert!(Medium::parse(&bad, &b).is_err());
        }
        assert!(Medium::parse(&v, &json!({"surface":"additive","lighting":"unlit"})).is_err());
        assert!(Medium::parse(&v, &json!({"surface":"alpha","lighting":"scene"})).is_err());
    }
}
