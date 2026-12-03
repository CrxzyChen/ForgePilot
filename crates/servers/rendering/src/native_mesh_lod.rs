//! Explicit two-resource static LOD. Detached presentation only.
use crate::draw_source::Part;
use ai_game_core::ComponentData;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
pub const TYPE: &str = "render:mesh-lod";
const INVALID: &str = "NATIVE_MESH_LOD_INVALID";
#[derive(Clone)]
struct Binding {
    near: Value,
    far: Value,
    distance: f64,
    enabled: bool,
}
#[derive(Default)]
pub struct Projection {
    bindings: BTreeMap<String, Binding>,
    dirty: BTreeSet<String>,
    camera: Option<[f64; 3]>,
    bytes: usize,
}
pub fn validate_descriptor(
    registry: &Value,
    resources: &BTreeMap<String, Value>,
) -> Result<(), String> {
    let rows = registry["components"].as_array().ok_or(INVALID)?;
    let mut expected: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-mesh-lod-component.json"
    ))
    .map_err(|_| INVALID)?;
    let ids: Vec<_> = resources
        .iter()
        .filter(|(_, r)| r["kind"] == "mesh")
        .map(|(id, _)| id)
        .collect();
    expected["fields"][1]["constraints"] = json!({"resourceCatalog":ids});
    for row in rows.iter().filter(|r| r["type"] == TYPE) {
        let fields = row["fields"].as_array().ok_or(INVALID)?;
        let wanted = expected["fields"].as_array().unwrap();
        if fields.len() != wanted.len()
            || wanted
                .iter()
                .any(|f| fields.iter().filter(|v| *v == f).count() != 1)
        {
            return Err(format!("{INVALID}: descriptor"));
        }
    }
    Ok(())
}
/** Bounded independent admission before private cache leases are constructed. */
pub fn retained_keys(draw: &Value) -> Result<Vec<String>, String> {
    let Some(binding) = draw.get("resourceLod") else {
        return Ok(Vec::new());
    };
    let fields = binding.as_object().ok_or(INVALID)?;
    if fields.len() != 2
        || binding["version"] != "native-static-mesh-lod/1"
        || draw.get("animation").is_some()
        || draw["primitive"] != "mesh3d"
        || draw["space"] != "3d"
    {
        return Err(INVALID.into());
    }
    let refs = binding["resources"]
        .as_array()
        .filter(|r| r.len() == 2)
        .ok_or(INVALID)?;
    let catalog = crate::native_resources::catalog_admitted(refs, false, false)?;
    if catalog.len() != 2 || !refs.iter().any(|r| draw.get("asset") == Some(r)) {
        return Err(INVALID.into());
    }
    catalog
        .values()
        .map(|r| {
            if r["kind"] != "mesh" {
                return Err(INVALID.into());
            }
            crate::static_mesh_gpu::versioned_key(
                r["projectPath"].as_str().ok_or(INVALID)?,
                crate::static_mesh_gpu::artifact_hash(Some(r))?
                    .as_deref()
                    .ok_or(INVALID)?,
            )
        })
        .collect()
}
impl Projection {
    pub fn retained_bytes(&self) -> usize {
        self.bytes
    }
    fn binding_bytes(id: &str, b: &Binding) -> Result<usize, String> {
        Ok(2 * id.len()
            + 384
            + crate::input_charge::value_bytes(&b.near, crate::input_charge::OUTPUT_BYTES)?
            + crate::input_charge::value_bytes(&b.far, crate::input_charge::OUTPUT_BYTES)?)
    }
    pub fn remove(&mut self, id: &str) {
        if let Some(b) = self.bindings.remove(id) {
            self.bytes -= Self::binding_bytes(id, &b).expect("admitted LOD bytes");
        }
        self.dirty.remove(id);
    }
    pub fn admit(
        &mut self,
        id: &str,
        values: &BTreeMap<String, ComponentData>,
        resources: &BTreeMap<String, Value>,
    ) -> Result<(), String> {
        let lods: Vec<_> = values
            .values()
            .filter(|c| c.component_type.as_deref() == Some(TYPE))
            .collect();
        if lods.is_empty() {
            self.remove(id);
            return Ok(());
        }
        if lods.len() != 1 {
            return Err(INVALID.into());
        }
        let c = lods[0];
        let data = c.value.as_object().ok_or(INVALID)?;
        let distance = data
            .get("distance")
            .and_then(Value::as_f64)
            .filter(|n| n.is_finite() && *n >= 0.1 && *n <= 100000.)
            .ok_or(INVALID)?;
        if data.len() != 3 || data.get("version") != Some(&json!("native-static-mesh-lod/1")) {
            return Err(INVALID.into());
        }
        let meshes: Vec<_> = values
            .values()
            .filter(|c| c.enabled && c.component_type.as_deref() == Some("render:mesh3d"))
            .collect();
        if meshes.len() != 1
            || values.values().any(|c| {
                c.component_type
                    .as_deref()
                    .is_some_and(|t| t == "render:animation" || t.starts_with("animation:"))
            })
        {
            return Err(format!("{INVALID}: static mesh required"));
        }
        let mesh = &meshes[0].value;
        if [
            "animation",
            "morph",
            "boneLod",
            "animationLod",
            "constraints",
            "rootMotion",
        ]
        .iter()
        .any(|k| mesh.get(*k).is_some())
        {
            return Err(INVALID.into());
        }
        let resource = |id: Option<&str>| -> Result<Value, String> {
            let r = id.and_then(|id| resources.get(id)).ok_or(INVALID)?;
            let path = r["projectPath"]
                .as_str()
                .ok_or(INVALID)?
                .to_ascii_lowercase();
            if r["kind"] != "mesh" || !(path.ends_with(".obj") || path.ends_with(".glb")) {
                return Err(INVALID.into());
            }
            Ok(r.clone())
        };
        let near = resource(mesh["mesh"].as_str())?;
        let far = resource(data.get("farMesh").and_then(Value::as_str))?;
        if near["id"] == far["id"] {
            return Err(INVALID.into());
        }
        if let Some(m) = values
            .values()
            .find(|c| c.enabled && c.component_type.as_deref() == Some("render:material"))
        {
            if (m.value["alpha"] == "mask"
                || ["normalTexture", "metallicRoughnessTexture"]
                    .iter()
                    .any(|k| m.value[*k].as_str().is_some_and(|s| !s.is_empty())))
                && [&near, &far].iter().any(|r| {
                    !r["projectPath"]
                        .as_str()
                        .unwrap()
                        .to_ascii_lowercase()
                        .ends_with(".glb")
                })
            {
                return Err(INVALID.into());
            }
        }
        self.remove(id);
        let binding = Binding {
            near,
            far,
            distance,
            enabled: c.enabled,
        };
        self.bytes += Self::binding_bytes(id, &binding)?;
        self.bindings.insert(id.into(), binding);
        self.dirty.insert(id.into());
        Ok(())
    }
    pub fn refresh(
        &mut self,
        parts: &mut BTreeMap<String, Arc<Part>>,
        camera_ids: &BTreeSet<String>,
    ) -> Result<(), String> {
        self.refresh_changed(parts, camera_ids).map(|_| ())
    }
    pub fn refresh_changed(
        &mut self,
        parts: &mut BTreeMap<String, Arc<Part>>,
        camera_ids: &BTreeSet<String>,
    ) -> Result<Vec<String>, String> {
        if self.bindings.is_empty() {
            return Ok(vec![]);
        }
        let position = |row: &Value| -> Result<[f64; 3], String> {
            let m = row["worldMatrix"]
                .as_array()
                .filter(|m| m.len() == 16)
                .ok_or(INVALID)?;
            Ok([
                m[12].as_f64().filter(|v| v.is_finite()).ok_or(INVALID)?,
                m[13].as_f64().filter(|v| v.is_finite()).ok_or(INVALID)?,
                m[14].as_f64().filter(|v| v.is_finite()).ok_or(INVALID)?,
            ])
        };
        let camera = camera_ids
            .iter()
            .filter_map(|id| parts.get(id))
            .flat_map(|p| p.0.iter())
            .find(|c| c["space"] == "3d" && c["primary"] == true)
            .ok_or(INVALID)?;
        let camera = position(camera)?;
        if self.camera == Some(camera) && self.dirty.is_empty() {
            return Ok(vec![]);
        }
        let mut updates = Vec::new();
        for (id, binding) in &self.bindings {
            if self.camera == Some(camera) && !self.dirty.contains(id) {
                continue;
            }
            let Some(part) = parts.get(id) else {
                continue;
            };
            let draws: Vec<_> = part
                .1
                .iter()
                .enumerate()
                .filter(|(_, d)| d["space"] == "3d" && d["primitive"] == "mesh3d")
                .collect();
            if draws.len() != 1 || draws[0].1.get("animation").is_some() {
                return Err(INVALID.into());
            }
            let (index, draw) = draws[0];
            let world = position(draw)?;
            let x = camera[0] - world[0];
            let y = camera[1] - world[1];
            let z = camera[2] - world[2];
            let asset = if binding.enabled
                && x * x + y * y + z * z >= binding.distance * binding.distance
            {
                &binding.far
            } else {
                &binding.near
            };
            let retained = json!({"version":"native-static-mesh-lod/1","resources":[binding.near,binding.far]});
            if draw.get("asset") != Some(asset) || draw.get("resourceLod") != Some(&retained) {
                let mut rows = (part.0.clone(), part.1.clone());
                rows.1[index]["asset"] = asset.clone();
                rows.1[index]["resourceLod"] = retained;
                updates.push((id.clone(), Part::new(rows)));
            }
        }
        let changed = updates.iter().map(|(id, _)| id.clone()).collect();
        for (id, part) in updates {
            parts.insert(id, part);
        }
        self.camera = Some(camera);
        self.dirty.clear();
        Ok(changed)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn draw() -> Value {
        let a = json!({"id":"mesh:near","kind":"mesh","projectPath":"assets/near.obj","sourceHash":"a".repeat(64)});
        let b = json!({"id":"mesh:far","kind":"mesh","projectPath":"assets/far.obj","sourceHash":"b".repeat(64)});
        json!({"space":"3d","primitive":"mesh3d","asset":a,"resourceLod":{"version":"native-static-mesh-lod/1","resources":[a,b]}})
    }
    #[test]
    fn static_resource_lod_two_version_leases_survive_active_level_changes() {
        let mut d = draw();
        let keys = retained_keys(&d).unwrap();
        assert_eq!(keys.len(), 2);
        d["asset"] = d["resourceLod"]["resources"][1].clone();
        assert_eq!(retained_keys(&d).unwrap(), keys);
        d.as_object_mut().unwrap().remove("resourceLod");
        assert!(retained_keys(&d).unwrap().is_empty());
    }
    #[test]
    fn static_resource_lod_detached_unknown_version_paths_hashes_active_resource_and_animation_reject()
     {
        for pointer in [
            "/resourceLod/version",
            "/resourceLod/resources/0/projectPath",
            "/resourceLod/resources/0/sourceHash",
            "/asset/id",
        ] {
            let mut d = draw();
            *d.pointer_mut(pointer).unwrap() = json!("invalid");
            assert!(retained_keys(&d).is_err(), "{pointer}");
        }
        let mut d = draw();
        d["resourceLod"]["extra"] = json!(0);
        assert!(retained_keys(&d).is_err());
        let mut d = draw();
        d["animation"] = Value::Null;
        assert!(retained_keys(&d).is_err());
        let mut d = draw();
        d["resourceLod"]["resources"][1] = d["resourceLod"]["resources"][0].clone();
        assert!(retained_keys(&d).is_err());
    }
}
