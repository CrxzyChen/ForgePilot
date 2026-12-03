//! Cold source conversion, before object/spatial caches or a guest VM exist.
use super::{
    BTreeSet, ComponentKey, ComponentValidator, MAX_WORLD_BYTES, PhysicsTransform,
    ResidentComponents, StorageError, error, physics_write::pose_fields, value_charge,
};
#[cfg(test)]
#[path="physics_initial_tests.rs"]
mod admission_tests;

// These fields are small numeric pose values. Value equality alone treats
// floating -0.0 and +0.0 as equal, although canonical source bytes differ.
fn same_pose_value(a:&serde_json::Value,b:&serde_json::Value)->bool {
    use serde_json::Value;
    match (a,b) {
        (Value::Number(a),Value::Number(b))=>a==b && a.is_f64()==b.is_f64()
            && (!a.is_f64() || a.as_f64().map(f64::to_bits)==b.as_f64().map(f64::to_bits)),
        (Value::Object(a),Value::Object(b))=>a.len()==b.len() && a.iter().all(|(key,value)|b.get(key).is_some_and(|other|same_pose_value(value,other))),
        _=>a==b,
    }
}

impl<V: ComponentValidator> ResidentComponents<V> {
    pub fn with_initial_physics_poses(
        mut self,
        updates: Vec<PhysicsTransform>,
        engine_owned: &BTreeSet<ComponentKey>,
    ) -> Result<Self, StorageError> {
        if self.closed
            || self.tick != 0
            || self.scope_generation != 0
            || self.scope.is_some()
            || self.undo.is_some()
            || self.object_graph.is_some()
            || self.transforms2d.is_some()
            || self.transforms3d.is_some()
            || self.spatial2d.is_some()
            || self.spatial3d.is_some()
            || !self.engine_owned.is_empty()
            || !self.engine_owned_types.is_empty()
        {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if updates.len() > ai_game_core::physics::MAX_BODIES {
            return Err(error("SDK_PHYSICS_BINDING_INVALID"));
        }
        let mut seen = BTreeSet::new();
        for update in updates {
            let (key, kind, position, rotation) = pose_fields(update)?;
            if !seen.insert(key.clone()) {
                return Err(error("SDK_PHYSICS_DUPLICATE"));
            }
            if !engine_owned.contains(&key) {
                return Err(error("SDK_ENGINE_WRITE_DENIED"));
            }
            let record = self
                .records
                .get_mut(&key)
                .ok_or_else(|| error("SDK_COMPONENT_MISSING"))?;
            if !record.enabled || record.component_type.as_deref() != Some(kind) {
                return Err(error("SDK_PHYSICS_TARGET_UNSUPPORTED"));
            }
            let object = record.value
                .as_object_mut()
                .ok_or_else(|| error("SDK_PHYSICS_POSE_INVALID"))?;
            if object.get("position").is_some_and(|v|same_pose_value(v,&position))
                && object.get("rotation").is_some_and(|v|same_pose_value(v,&rotation)) {
                // This exact record was already admitted by this same validator.
                // Its charged bytes, version and source representation stay exact.
                continue;
            }
            // self is an owned cold candidate; an error consumes it. No active
            // caller can observe an unvalidated or partially replaced record.
            object.insert("position".into(), position);
            object.insert("rotation".into(), rotation);
            self.validator
                .validate_typed(&key, Some(kind), &record.value)
                .map_err(|detail| StorageError {
                    key: Some(key.clone()),
                    detail,
                    ..error("SDK_SCHEMA_INVALID")
                })?;
            let charge = value_charge(&record.value)?;
            let bytes = self.bytes - record.bytes + charge;
            if bytes > MAX_WORLD_BYTES {
                return Err(error("SDK_WORLD_LIMIT"));
            }
            record.bytes = charge;
            self.bytes = bytes;
        }
        // No Tick, version, scope or journal is created by source compilation.
        Ok(self)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::native_schema::ComponentSchemas;
    use ai_game_core::physics::{BodyState, Orientation};
    use serde_json::Value;
    use sha2::{Digest, Sha256};

    #[test]
    fn physics_initial_conversion_preserves_versions_and_rejects_late_use() {
        let cold = || {
            // Frozen valid admission fixture; this unit targets private world invariants,
            // while registry/policy admission stays covered in runtime tests.
            let source: Value = serde_json::from_str(include_str!(
                "../../../../fixtures/engine/runtime/physics-source.json"
            ))
            .unwrap();
            let input_revision = format!(
                "{:x}",
                Sha256::digest(
                    serde_json::to_vec(&("native-input-declarations-v1", &source["input_actions"]))
                        .unwrap()
                )
            );
            let schema =
                ComponentSchemas::from_json(&serde_json::to_vec(&source["registry"]).unwrap())
                    .unwrap()
                    .for_project(source["project_revision"].as_str().unwrap())
                    .unwrap()
                    .for_project(&input_revision)
                    .unwrap();
            let owned: BTreeSet<ComponentKey> =
                serde_json::from_value(source["engine_write_policy"]["components"].clone())
                    .unwrap();
            let world = ResidentComponents::open_typed(
                serde_json::from_value(source["objects"].clone()).unwrap(),
                serde_json::from_value(source["components"].clone()).unwrap(),
                schema,
            )
            .unwrap();
            (world, owned)
        };
        let key = ComponentKey {
            object: "fixture:body".into(),
            component: "fixture:transform".into(),
        };
        let update = || {
            vec![PhysicsTransform::Two(
                key.clone(),
                BodyState {
                    position: [0.1, 2.2],
                    velocity: [0.; 2],
                    orientation: Orientation::Angle(0.3),
                },
            )]
        };
        let (world, owned) = cold();
        let scale = world.records[&key].value["scale"].clone();
        let world = world.with_initial_physics_poses(update(), &owned).unwrap();
        assert_eq!(world.tick, 0);
        assert_eq!(world.scope_generation, 0);
        assert_eq!(world.records[&key].version, 0);
        assert_eq!(world.records[&key].value["scale"], scale);
        assert!(world.undo.is_none() && world.scope.is_none());
        assert_eq!(
            world.bytes,
            world.records.values().map(|r| r.bytes).sum::<usize>()
        );
        let (world, _) = cold();
        assert_eq!(
            world
                .with_initial_physics_poses(update(), &BTreeSet::new())
                .unwrap_err()
                .code,
            "SDK_ENGINE_WRITE_DENIED"
        );
        let (mut world, owned) = cold();
        world.begin_tick(0).unwrap();
        world.begin_system(BTreeSet::new()).unwrap();
        world.end_system().unwrap();
        world.rollback_tick().unwrap();
        assert_eq!(
            world
                .with_initial_physics_poses(update(), &owned)
                .unwrap_err()
                .code,
            "SDK_LIFECYCLE_INVALID"
        );
        let (world, owned) = cold();
        let world = world.with_engine_owned(owned.clone()).unwrap();
        assert_eq!(
            world
                .with_initial_physics_poses(update(), &owned)
                .unwrap_err()
                .code,
            "SDK_LIFECYCLE_INVALID"
        );
    }
}
