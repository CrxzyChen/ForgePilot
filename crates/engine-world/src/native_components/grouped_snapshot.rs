//! Owned cold output observation. The live record map never leaves World.
use super::{ComponentData, ComponentValidator, ResidentComponents, work};
use std::collections::BTreeMap;

impl<V: ComponentValidator> ResidentComponents<V> {
    /// Copy the same complete data as `typed_snapshot`, grouped by object for
    /// detached output consumers. Empty objects remain in the separate object
    /// snapshot. This explicit export retains the flat export's lifecycle rules.
    pub fn grouped_typed_snapshot(&self) -> BTreeMap<String, BTreeMap<String, ComponentData>> {
        self.work.note(work::Metric::FullSnapshots, 1);
        self.work.note(work::Metric::FullSnapshotCharge, self.bytes);
        let mut records = self.records.iter().peekable();
        std::iter::from_fn(|| {
            let first = records.next()?;
            let object = &first.0.object;
            // ComponentKey orders object first, so each object occupies one
            // contiguous range. Bulk collection avoids searching the outer map
            // and cloning its object ID again for every component.
            let components = std::iter::once(first)
                .chain(std::iter::from_fn(|| {
                    if records.peek().is_some_and(|(key, _)| key.object == *object) {
                        records.next()
                    } else {
                        None
                    }
                }))
                .map(|(key, record)| {
                    (
                        key.component.clone(),
                        ComponentData {
                            enabled: record.enabled,
                            component_type: record.component_type.clone(),
                            value: record.value.clone(),
                        },
                    )
                })
                .collect();
            Some((object.clone(), components))
        })
        .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_components::{ComponentKey, FieldWrite};
    use serde_json::{Value, json};

    #[derive(Debug)]
    struct Allow;
    impl ComponentValidator for Allow {
        fn schema_revision(&self) -> &str {
            "fixture:grouped-output"
        }
        fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
            Ok(())
        }
        fn validate_typed(
            &self,
            _: &ComponentKey,
            _: Option<&str>,
            _: &Value,
        ) -> Result<(), String> {
            Ok(())
        }
    }
    fn key(object: &str, component: &str) -> ComponentKey {
        ComponentKey {
            object: object.into(),
            component: component.into(),
        }
    }
    fn world() -> ResidentComponents<Allow> {
        ResidentComponents::open_typed(
            vec![
                "fixture:b".into(),
                "fixture:empty".into(),
                "fixture:a".into(),
            ],
            vec![
                (
                    key("fixture:b", "instance:unknown"),
                    ComponentData {
                        enabled: false,
                        component_type: Some("custom:unknown".into()),
                        value: json!({"n":3,"payload":[null,true,-0.0,{"text":"Detached data"}]}),
                    },
                ),
                (
                    key("fixture:a", "instance:z"),
                    ComponentData {
                        enabled: true,
                        component_type: Some("audio:arbitrary".into()),
                        value: json!({"n":2}),
                    },
                ),
                (
                    key("fixture:a", "instance:a"),
                    ComponentData {
                        enabled: false,
                        component_type: None,
                        value: json!({"n":1}),
                    },
                ),
            ],
            Allow,
        )
        .unwrap()
    }
    fn flatten(
        grouped: BTreeMap<String, BTreeMap<String, ComponentData>>,
    ) -> Vec<(ComponentKey, ComponentData)> {
        grouped
            .into_iter()
            .flat_map(|(object, components)| {
                components.into_iter().map(move |(component, data)| {
                    (
                        ComponentKey {
                            object: object.clone(),
                            component,
                        },
                        data,
                    )
                })
            })
            .collect()
    }

    #[test]
    fn grouped_snapshot_preserves_all_records_order_independence_and_exact_charge() {
        let world = world();
        let before = world.world_work();
        let mut grouped = world.grouped_typed_snapshot();
        let after = world.world_work();
        assert_eq!(after.full_world_snapshots, before.full_world_snapshots + 1);
        assert_eq!(
            after.full_world_snapshot_charge_bytes,
            before.full_world_snapshot_charge_bytes + world.bytes as u64
        );
        let flat = world.typed_snapshot();
        assert_eq!(flatten(grouped.clone()), flat);
        assert_eq!(
            world.world_work().full_world_snapshot_charge_bytes
                - after.full_world_snapshot_charge_bytes,
            world.bytes as u64
        );
        assert_eq!(world.objects(), ["fixture:a", "fixture:b", "fixture:empty"]);
        assert_eq!(
            grouped.keys().map(String::as_str).collect::<Vec<_>>(),
            ["fixture:a", "fixture:b"]
        );
        assert_eq!(
            grouped["fixture:a"]
                .keys()
                .map(String::as_str)
                .collect::<Vec<_>>(),
            ["instance:a", "instance:z"]
        );
        assert_eq!(grouped["fixture:a"]["instance:a"].component_type, None);
        let detached = &grouped["fixture:b"]["instance:unknown"];
        assert!(!detached.enabled);
        assert_eq!(detached.component_type.as_deref(), Some("custom:unknown"));
        assert_eq!(
            detached.value["payload"][2].as_f64().unwrap().to_bits(),
            (-0.0f64).to_bits()
        );
        assert_ne!(
            detached.value["payload"][3]["text"]
                .as_str()
                .unwrap()
                .as_ptr(),
            world.records[&key("fixture:b", "instance:unknown")].value["payload"][3]["text"]
                .as_str()
                .unwrap()
                .as_ptr()
        );
        grouped
            .get_mut("fixture:b")
            .unwrap()
            .get_mut("instance:unknown")
            .unwrap()
            .value["n"] = json!(99);
        assert_eq!(world.typed_snapshot(), flat);
        drop(world);
        assert_eq!(grouped["fixture:b"]["instance:unknown"].value["n"], 99);
    }

    #[test]
    fn grouped_snapshot_keeps_export_behavior_across_rejected_write_rollback_commit_and_close() {
        let mut world = world();
        let detached = world.grouped_typed_snapshot();
        let target = key("fixture:a", "instance:a");
        world.begin_tick(0).unwrap();
        world.begin_system([target.clone()].into()).unwrap();
        assert_eq!(
            world
                .write_batch(vec![FieldWrite {
                    key: target.clone(),
                    pointer: "/n".into(),
                    value: json!("x".repeat(65_537))
                }])
                .unwrap_err()
                .code,
            "SDK_VALUE_LIMIT"
        );
        assert_eq!(world.grouped_typed_snapshot(), detached);
        world
            .write_batch(vec![FieldWrite {
                key: target.clone(),
                pointer: "/n".into(),
                value: json!(5),
            }])
            .unwrap();
        assert_eq!(
            flatten(world.grouped_typed_snapshot()),
            world.typed_snapshot()
        );
        assert_eq!(detached["fixture:a"]["instance:a"].value["n"], 1);
        world.rollback_tick().unwrap();
        assert_eq!(world.grouped_typed_snapshot(), detached);
        world.begin_tick(0).unwrap();
        world.begin_system([target.clone()].into()).unwrap();
        world
            .write_batch(vec![FieldWrite {
                key: target,
                pointer: "/n".into(),
                value: json!(7),
            }])
            .unwrap();
        world.end_system().unwrap();
        world.commit_tick().unwrap();
        assert_eq!(
            world.grouped_typed_snapshot()["fixture:a"]["instance:a"].value["n"],
            7
        );
        assert_eq!(detached["fixture:a"]["instance:a"].value["n"], 1);
        world.close();
        let before = world.world_work();
        assert!(world.grouped_typed_snapshot().is_empty());
        let after = world.world_work();
        assert_eq!(after.full_world_snapshots, before.full_world_snapshots + 1);
        assert_eq!(
            after.full_world_snapshot_charge_bytes,
            before.full_world_snapshot_charge_bytes
        );
        assert!(world.typed_snapshot().is_empty());
        assert!(world.objects().is_empty());
    }

    #[test]
    fn grouped_snapshot_keeps_empty_object_membership_separate_from_component_groups() {
        for objects in [vec![], vec!["fixture:empty".into()]] {
            let world = ResidentComponents::open_typed(objects.clone(), vec![], Allow).unwrap();
            assert!(world.grouped_typed_snapshot().is_empty());
            assert_eq!(world.objects(), objects);
            assert_eq!(world.world_work().full_world_snapshots, 1);
            assert_eq!(world.world_work().full_world_snapshot_charge_bytes, 0);
            assert_eq!(
                flatten(world.grouped_typed_snapshot()),
                world.typed_snapshot()
            );
        }
    }
}
