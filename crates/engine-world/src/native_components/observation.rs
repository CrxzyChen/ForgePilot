use super::{
    ComponentData, ComponentKey, ComponentValidator, ResidentComponents, StorageError, error,
    semantic_id,
};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ObservedComponent {
    pub key: ComponentKey,
    #[serde(rename = "objectExists")]
    pub object_exists: bool,
    pub component: Option<ComponentData>,
}

/// Immediate engine-only observation. Never serialized or exposed to the guest.
/// Its lifetime keeps committed storage immutable for the duration of inspection.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CommittedComponent<'a> {
    pub enabled: bool,
    pub component_type: Option<&'a str>,
    pub value: &'a serde_json::Value,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    #[derive(Debug)]
    struct Allow;
    impl ComponentValidator for Allow {
        fn schema_revision(&self) -> &str {
            "fixture:allow"
        }
        fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
            Ok(())
        }
    }
    #[test]
    fn committed_borrow_matches_owned_observation_without_copy_and_tracks_lifecycle() {
        use std::collections::BTreeSet;
        use super::super::FieldWrite;
        #[derive(Debug)]
        struct Typed;
        impl ComponentValidator for Typed {
            fn schema_revision(&self) -> &str { "fixture:typed-observation" }
            fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> { Ok(()) }
            fn validate_typed(&self, _: &ComponentKey, kind: Option<&str>, _: &Value) -> Result<(), String> {
                if kind == Some("fixture:type") { Ok(()) } else { Err("Unexpected fixture type".into()) }
            }
        }
        let key = ComponentKey { object: "fixture:object".into(), component: "instance:data".into() };
        let missing = ComponentKey { component: "instance:missing".into(), ..key.clone() };
        let invalid = ComponentKey { object: "invalid object".into(), ..key.clone() };
        let initial = json!({"nested":{"array":[1,-0.0,"text"]},"n":0});
        let mut world = ResidentComponents::open_typed(vec![key.object.clone()], vec![(key.clone(), ComponentData {
            enabled: false, component_type: Some("fixture:type".into()), value: initial.clone(),
        })], Typed).unwrap();
        for k in [&key, &missing] {
            let borrowed = world.inspect_committed_component(k).unwrap();
            let owned = world.observe_components(std::slice::from_ref(k)).unwrap();
            assert_eq!(borrowed.is_some(), owned[0].component.is_some());
            if let Some(b) = borrowed {
                let o = owned[0].component.as_ref().unwrap();
                assert_eq!(b.enabled, o.enabled);
                assert_eq!(b.component_type, o.component_type.as_deref());
                assert_eq!(b.value, &o.value);
                assert!(std::ptr::eq(b.value, &world.records[k].value));
                assert!(!std::ptr::eq(b.value, &o.value));
                assert_eq!(b.value["nested"]["array"][1].as_f64().unwrap().to_bits(), (-0.0f64).to_bits());
            }
        }
        let mut owned = world.observe_components(std::slice::from_ref(&key)).unwrap();
        owned[0].component.as_mut().unwrap().value["nested"]["array"][0] = json!(99);
        assert_eq!(world.inspect_committed_component(&key).unwrap().unwrap().value, &initial);
        assert_eq!(world.inspect_committed_component(&invalid).unwrap_err().code, "SDK_OBSERVATION_KEY");
        world.begin_tick(0).unwrap();
        for k in [&key, &missing, &invalid] {
            assert_eq!(world.inspect_committed_component(k).unwrap_err().code, "SDK_OBSERVATION_STATE");
        }
        world.begin_system(BTreeSet::from([key.clone()])).unwrap();
        assert_eq!(world.inspect_committed_component(&key).unwrap_err().code, "SDK_OBSERVATION_STATE");
        world.set_component_enabled(&key, true).unwrap();
        world.write_batch(vec![FieldWrite { key: key.clone(), pointer: "/n".into(), value: json!(1) }]).unwrap();
        world.end_system().unwrap();
        world.commit_tick().unwrap();
        assert!(world.inspect_committed_component(&key).unwrap().unwrap().enabled);
        assert_eq!(world.inspect_committed_component(&key).unwrap().unwrap().value["n"], json!(1));
        world.begin_tick(1).unwrap();
        world.begin_system(BTreeSet::from([key.clone()])).unwrap();
        world.write_batch(vec![FieldWrite { key: key.clone(), pointer: "/n".into(), value: json!(2) }]).unwrap();
        world.rollback_tick().unwrap();
        assert_eq!(world.inspect_committed_component(&key).unwrap().unwrap().value["n"], json!(1));
        // Corrupt only the private cached charge to exercise the original observation cap.
        let bytes = world.records[&key].bytes;
        world.records.get_mut(&key).unwrap().bytes = 1024 * 1024 + 1;
        assert_eq!(world.inspect_committed_component(&key).unwrap_err().code, "SDK_OBSERVATION_LIMIT");
        assert_eq!(world.observe_components(std::slice::from_ref(&key)).unwrap_err().code, "SDK_OBSERVATION_LIMIT");
        world.records.get_mut(&key).unwrap().bytes = bytes;
        world.close();
        for k in [&key, &missing, &invalid] {
            assert_eq!(world.inspect_committed_component(k).unwrap_err().code, "SDK_OBSERVATION_STATE");
        }
    }
    #[test]
    fn component_observation_checks_bytes_and_transaction_before_copy() {
        let key = ComponentKey {
            object: "fixture:object".into(),
            component: "instance:data".into(),
        };
        let mut world = ResidentComponents::open_typed(
            vec![key.object.clone()],
            vec![(
                key.clone(),
                ComponentData {
                    enabled: false,
                    component_type: None,
                    value: json!({"text":"x".repeat(8000)}),
                },
            )],
            Allow,
        )
        .unwrap();
        assert!(
            !world
                .observe_components(std::slice::from_ref(&key))
                .unwrap()[0]
                .component
                .as_ref()
                .unwrap()
                .enabled
        );
        assert_eq!(
            world
                .observe_components(std::slice::from_ref(&key))
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            world
                .observe_components(&vec![key.clone(); 256])
                .unwrap_err()
                .code,
            "SDK_OBSERVATION_LIMIT"
        );
        world.begin_tick(0).unwrap();
        assert_eq!(
            world
                .observe_components(std::slice::from_ref(&key))
                .unwrap_err()
                .code,
            "SDK_OBSERVATION_STATE"
        );
        world.rollback_tick().unwrap();
        assert_eq!(world.observe_components(&[key]).unwrap().len(), 1);
    }
}

impl<V: ComponentValidator> ResidentComponents<V> {
    /// Cold runtime admission observation, bounded by the world's existing capacity.
    /// The borrow excludes mutation and copies no values. This is not a guest API.
    pub fn committed_components(&self) -> Result<impl Iterator<Item=(&ComponentKey,CommittedComponent<'_>)>,StorageError> {
        if self.closed || self.undo.is_some() || self.scope.is_some() {
            return Err(error("SDK_OBSERVATION_STATE"));
        }
        Ok(self.records.iter().map(|(key,record)| (key,CommittedComponent {
            enabled:record.enabled,component_type:record.component_type.as_deref(),value:&record.value,
        })))
    }
    /// One addressed O(log N) committed read without cloning component data.
    /// Preserves the lifecycle, key and byte checks of a single owned observation.
    pub fn inspect_committed_component(
        &self,
        key: &ComponentKey,
    ) -> Result<Option<CommittedComponent<'_>>, StorageError> {
        if self.closed || self.undo.is_some() || self.scope.is_some() {
            return Err(error("SDK_OBSERVATION_STATE"));
        }
        if !semantic_id(&key.object) || !semantic_id(&key.component) {
            return Err(error("SDK_OBSERVATION_KEY"));
        }
        let Some(record) = self.records.get(key) else { return Ok(None); };
        if record.bytes > 1024 * 1024 {
            return Err(error("SDK_OBSERVATION_LIMIT"));
        }
        Ok(Some(CommittedComponent {
            enabled: record.enabled,
            component_type: record.component_type.as_deref(),
            value: &record.value,
        }))
    }

    /// Bounded host observation of committed records; never enumerates the world.
    /// # Errors
    /// Rejects active transactions, closed storage, invalid IDs or request budgets.
    pub fn observe_components(
        &self,
        keys: &[ComponentKey],
    ) -> Result<Vec<ObservedComponent>, StorageError> {
        if self.closed || self.undo.is_some() || self.scope.is_some() {
            return Err(error("SDK_OBSERVATION_STATE"));
        }
        if keys.len() > 256 {
            return Err(error("SDK_OBSERVATION_LIMIT"));
        }
        let mut bytes = 0usize;
        for key in keys {
            if !semantic_id(&key.object) || !semantic_id(&key.component) {
                return Err(error("SDK_OBSERVATION_KEY"));
            }
            if let Some(record) = self.records.get(key) {
                bytes += record.bytes;
                if bytes > 1024 * 1024 {
                    return Err(error("SDK_OBSERVATION_LIMIT"));
                }
            }
        }
        Ok(keys
            .iter()
            .map(|key| ObservedComponent {
                key: key.clone(),
                object_exists: self.objects.contains(&key.object),
                component: self.records.get(key).map(|record| ComponentData {
                    enabled: record.enabled,
                    component_type: record.component_type.clone(),
                    value: record.value.clone(),
                }),
            })
            .collect())
    }
}
