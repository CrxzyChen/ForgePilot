//! Cold semantic follower admission and cached detached affine projection.
//! No Runtime world mutation, clip sampling, solver or GPU ownership.
use ai_game_core::execution::AnimationPoseSnapshot;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    instance: String,
    object: String,
    component: String,
    socket_id: String,
    local_matrix: [f64; 16],
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Document {
    version: String,
    bindings: Vec<Binding>,
}
#[derive(Clone)]
pub struct Plan {
    bindings: Vec<Binding>,
    matrices: BTreeMap<String, [f64; 16]>,
}
fn invalid(context: impl std::fmt::Display) -> String {
    format!("NATIVE_CONTROLLER_ATTACHMENT_INVALID: {context}")
}
fn matrix(m: &[f64; 16]) -> Result<(), String> {
    if m.iter().any(|n| !n.is_finite() || !(*n as f32).is_finite()) {
        return Err(invalid("nonfinite GPU matrix"));
    }
    crate::animation_hierarchy::affine(m).map_err(invalid)?;
    Ok(())
}
impl Plan {
    pub fn affects(&self, row: &Value) -> bool {
        row["objectId"]
            .as_str()
            .is_some_and(|id| self.matrices.contains_key(id))
    }
    pub fn binding_count(&self) -> usize {
        self.bindings.len()
    }
    pub fn validate_drawables<'a>(
        &self,
        drawables: impl Iterator<Item = &'a Value>,
    ) -> Result<(), String> {
        let mut seen = BTreeSet::new();
        for d in drawables {
            if let Some(id) = d["objectId"]
                .as_str()
                .filter(|id| self.matrices.contains_key(*id))
            {
                if d["space"] != "3d" || d["primitive"] != "mesh3d" || !seen.insert(id) {
                    return Err(invalid(id));
                }
            }
        }
        if seen.len() != self.bindings.len() {
            return Err(invalid("missing follower drawable"));
        }
        Ok(())
    }
    pub fn new(value: &Value) -> Result<Self, String> {
        let d: Document = serde_json::from_value(value.clone()).map_err(invalid)?;
        if d.version != "native-controller-attachments/1"
            || d.bindings.is_empty()
            || d.bindings.len() > 32
        {
            return Err(invalid("version/budget"));
        }
        let mut actors = BTreeSet::new();
        let mut objects = BTreeSet::new();
        for b in &d.bindings {
            if [&b.instance, &b.object, &b.component, &b.socket_id]
                .iter()
                .any(|id| id.len() > 160 || !ai_game_core::canonical_semantic_id(id))
                || !b.instance.starts_with("animation-instance:")
                || !b.socket_id.starts_with("socket:")
                || !actors.insert(&b.instance)
                || !objects.insert(&b.object)
            {
                return Err(invalid("semantic identity or duplicate"));
            }
            matrix(&b.local_matrix)?;
        }
        Ok(Self {
            bindings: d.bindings,
            matrices: BTreeMap::new(),
        })
    }
    /// Validate actual compiled source, even for an independently authored package.
    pub fn validate_program(&self, bundle: &Value) -> Result<(), String> {
        let p = &bundle["program"];
        let states = p["object_states"]
            .as_object()
            .ok_or_else(|| invalid("missing object metadata"))?;
        let components = p["components"]
            .as_array()
            .ok_or_else(|| invalid("missing components"))?;
        let clocks = p["animation"]["bindings"]
            .as_array()
            .ok_or_else(|| invalid("missing actors"))?;
        let systems = p["systems"]
            .as_array()
            .ok_or_else(|| invalid("missing systems"))?;
        let policy = &p["engine_write_policy"];
        if policy["version"] != "native-engine-write-policy/2" {
            return Err(invalid("missing engine policy"));
        }
        let owned = policy["components"]
            .as_array()
            .ok_or_else(|| invalid("missing owned keys"))?;
        for b in &self.bindings {
            let context = format!("{}/{}/{}", b.instance, b.object, b.component);
            if clocks.iter().filter(|c| c["id"] == b.instance).count() != 1
                || clocks.iter().any(|c| c["key"]["object"] == b.object)
                || p["animation"]["roots"]["definition"]["socket"]["id"] != b.socket_id
            {
                return Err(invalid(&context));
            }
            let o = states.get(&b.object).ok_or_else(|| invalid(&context))?;
            if o["enabled"] != true
                || !o.get("parent").is_some_and(Value::is_null)
                || states.values().any(|o| o["parent"] == b.object)
            {
                return Err(invalid(format!(
                    "{context}: disabled/hierarchical follower"
                )));
            }
            let rows = components
                .iter()
                .filter(|row| row[0]["object"] == b.object)
                .collect::<Vec<_>>();
            let transforms = rows
                .iter()
                .filter(|r| r[1]["component_type"] == "core:transform3d")
                .collect::<Vec<_>>();
            let meshes = rows
                .iter()
                .filter(|r| r[1]["component_type"] == "render:mesh3d")
                .collect::<Vec<_>>();
            let materials = rows
                .iter()
                .filter(|r| r[1]["component_type"] == "render:material")
                .count();
            if transforms.len() != 1
                || meshes.len() != 1
                || materials > 1
                || rows.len() != 2 + materials
                || meshes[0][0]["component"] != b.component
                || transforms[0][1]["enabled"] == false
                || meshes[0][1]["enabled"] == false
                || meshes[0][1]["value"].get("socketBinding").is_some()
            {
                return Err(invalid(format!(
                    "{context}: unsupported follower components"
                )));
            }
            for row in [transforms[0], meshes[0]] {
                let key = &row[0];
                if owned.iter().filter(|k| *k == key).count() != 1 {
                    return Err(invalid(format!("{context}: unowned follower")));
                }
                if systems.iter().any(|s| {
                    s["writable"].as_array().is_some_and(|w| w.contains(key))
                        || s["object_namespace"].as_str() == b.object.split_once(':').map(|p| p.0)
                }) {
                    return Err(invalid(format!("{context}: conflicting writer")));
                }
            }
        }
        Ok(())
    }
    pub fn prepare(
        &self,
        poses: &[AnimationPoseSnapshot],
    ) -> Result<BTreeMap<String, [f64; 16]>, String> {
        let actors = poses
            .iter()
            .map(|p| (&p.instance, p))
            .collect::<BTreeMap<_, _>>();
        let mut result = BTreeMap::new();
        for b in &self.bindings {
            let p = actors
                .get(&b.instance)
                .ok_or_else(|| invalid(&b.instance))?;
            if p.socket_id != b.socket_id {
                return Err(invalid(&b.instance));
            }
            matrix(&p.socket_world)?;
            let m = (glam::DMat4::from_cols_array(&p.socket_world)
                * glam::DMat4::from_cols_array(&b.local_matrix))
            .to_cols_array();
            matrix(&m)?;
            result.insert(b.object.clone(), m);
        }
        Ok(result)
    }
    pub fn accept(&mut self, matrices: BTreeMap<String, [f64; 16]>) {
        self.matrices = matrices;
    }
    pub fn project(&self, drawables: &mut [Value]) -> Result<(), String> {
        // Validate all targets before altering even the detached snapshot candidate.
        let mut rows = Vec::with_capacity(self.bindings.len());
        let mut seen = BTreeSet::new();
        for (i, d) in drawables.iter().enumerate() {
            if let Some(id) = d["objectId"]
                .as_str()
                .filter(|id| self.matrices.contains_key(*id))
            {
                if d["space"] != "3d" || d["primitive"] != "mesh3d" || !seen.insert(id) {
                    return Err(invalid(id));
                }
                rows.push(i);
            }
        }
        if rows.len() != self.bindings.len() {
            return Err(invalid("missing follower drawable"));
        }
        for i in rows {
            self.project_validated(&mut drawables[i]);
        }
        Ok(())
    }
    /// Called only after validate_drawables has checked the entire candidate.
    pub fn project_validated(&self, d: &mut Value) {
        if let Some(m) = d["objectId"].as_str().and_then(|id| self.matrices.get(id)) {
            d["worldMatrix"] = json!(m);
            d["transform3d"] =
                json!({"position":[m[12],m[13],m[14]],"rotation":[0,0,0,1],"scale":[1,1,1]});
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn binding(actor: usize) -> Value {
        json!({"instance":format!("animation-instance:actor{actor}"),"object":format!("attachment:mesh{actor}"),"component":"instance:mesh","socketId":"socket:hand","localMatrix":[0.5,0.,0.,0.,0.25,0.75,0.,0.,0.,0.,1.,0.,1.,2.,3.,1.]})
    }
    fn pose(actor: usize) -> AnimationPoseSnapshot {
        AnimationPoseSnapshot {
            version: "native-animation-pose-snapshot/2".into(),
            instance: format!("animation-instance:actor{actor}"),
            source_hash: "a".repeat(64),
            committed_tick: 1,
            poses: BTreeMap::new(),
            bone_worlds: BTreeMap::new(),
            node_worlds: BTreeMap::new(),
            socket_id: "socket:hand".into(),
            socket_world: [
                2., 0., 0., 0., 1., 3., 0., 0., 0., 0.5, 4., 0., 10., 20., 30., 1.,
            ],
            deformation: None,
        }
    }
    #[test]
    fn sheared_nonuniform_affine_follower_and_late_candidate_failure_preserve_previous_matrix() {
        let mut p=Plan::new(&json!({"version":"native-controller-attachments/1","bindings":[binding(0),binding(1)]})).unwrap();
        let poses = vec![pose(0), pose(1)];
        p.accept(p.prepare(&poses).unwrap());
        assert_eq!(
            p.matrices["attachment:mesh0"],
            [
                1., 0., 0., 0., 1.25, 2.25, 0., 0., 0., 0.5, 4., 0., 14., 27.5, 42., 1.
            ]
        );
        let before = p.matrices.clone();
        let mut failed = poses.clone();
        failed[0].socket_world[12] = 100.;
        failed[1].socket_world[0] = 0.;
        assert!(p.prepare(&failed).is_err());
        assert_eq!(p.matrices, before);
        let mut drawables=(0..2).map(|i|json!({"objectId":format!("attachment:mesh{i}"),"space":"3d","primitive":"mesh3d","worldMatrix":vec![0.;16]})).collect::<Vec<_>>();
        p.project(&mut drawables).unwrap();
        let before = drawables.clone();
        drawables[1]["space"] = json!("2d");
        let invalid = drawables.clone();
        assert!(p.project(&mut drawables).is_err());
        assert_eq!(drawables, invalid);
        drawables = before.clone();
        p.project(&mut drawables).unwrap();
        assert_eq!(drawables, before);
    }
    #[test]
    fn exact_binding_schema_and_last_affine_identity_errors_reject() {
        let source =
            json!({"version":"native-controller-attachments/1","bindings":[binding(0),binding(1)]});
        Plan::new(&source).unwrap();
        for mode in 0..10 {
            let mut v = source.clone();
            match mode {
                0 => v["version"] = json!("unknown"),
                1 => v["extra"] = json!(true),
                2 => v["bindings"][1]["extra"] = json!(true),
                3 => v["bindings"][1]["instance"] = v["bindings"][0]["instance"].clone(),
                4 => v["bindings"][1]["object"] = v["bindings"][0]["object"].clone(),
                5 => v["bindings"][1]["localMatrix"][3] = json!(1.),
                6 => v["bindings"][1]["localMatrix"][0] = json!(0.),
                7 => v["bindings"][1]["localMatrix"][0] = json!(1e100),
                8 => v["bindings"] = json!([]),
                _ => v["bindings"][1]["socketId"] = json!("bone:incorrect"),
            };
            assert!(Plan::new(&v).is_err(), "mode {mode}");
        }
    }
}
