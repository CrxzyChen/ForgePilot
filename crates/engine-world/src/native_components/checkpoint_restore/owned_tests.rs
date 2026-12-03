use super::*;
use crate::native_object_graph::ObjectRecord;
use serde_json::json;

#[derive(Debug)]
struct Validator;
impl ComponentValidator for Validator {
    fn schema_revision(&self) -> &str {
        "fixture:owned-restore/1"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
    fn validate_typed(
        &self,
        key: &ComponentKey,
        kind: Option<&str>,
        value: &Value,
    ) -> Result<(), String> {
        if matches!(
            kind,
            Some("fixture:record" | "core:transform3d" | "spatial:bounds3d")
        ) && value.is_object()
            && value.get("reject").is_none()
            && key.component != "fixture:denied"
        {
            Ok(())
        } else {
            Err("fixture schema rejection".into())
        }
    }
}
#[derive(Clone)]
struct Saved {
    objects: Vec<String>,
    components: Vec<(ComponentKey, ComponentData)>,
    metadata: Option<BTreeMap<String, ObjectRecord>>,
    tick: u64,
}
impl WorldRestoreSource for Saved {
    fn objects(&self) -> &Vec<String> {
        &self.objects
    }
    fn components(&self) -> &Vec<(ComponentKey, ComponentData)> {
        &self.components
    }
    fn object_metadata(&self) -> Option<&BTreeMap<String, ObjectRecord>> {
        self.metadata.as_ref()
    }
    fn tick(&self) -> u64 {
        self.tick
    }
}
impl Saved {
    fn owned(self) -> OwnedWorldRestore {
        OwnedWorldRestore {
            scene_instances: None,
            objects: self.objects,
            components: self.components,
            object_metadata: self.metadata,
            tick: self.tick,
        }
    }
}
fn key(object: &str, component: &str) -> ComponentKey {
    ComponentKey {
        object: object.into(),
        component: if component.contains(':') {
            component.into()
        } else {
            format!("fixture:{component}")
        },
    }
}
fn data(kind: &str, value: Value) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value,
    }
}
fn fixture() -> (ResidentComponents<Validator>, Saved) {
    let objects = vec![
        "fixture:root".into(),
        "fixture:child".into(),
        "fixture:empty".into(),
    ];
    let components = vec![
        (
            key("fixture:root", "transform"),
            data(
                "core:transform3d",
                json!({"position":{"x":3,"y":4,"z":0},"rotation":{"x":0,"y":0,"z":0},"scale":{"x":1,"y":1,"z":1}}),
            ),
        ),
        (
            key("fixture:child", "transform"),
            data(
                "core:transform3d",
                json!({"position":{"x":1,"y":0,"z":0},"rotation":{"x":0,"y":0,"z":0},"scale":{"x":1,"y":1,"z":1}}),
            ),
        ),
        (
            key("fixture:child", "bounds"),
            data(
                "spatial:bounds3d",
                json!({"min":{"x":-1,"y":-1,"z":-1},"max":{"x":1,"y":1,"z":1},"layers":1}),
            ),
        ),
        (
            key("fixture:child", "payload"),
            data(
                "fixture:record",
                json!({"text":"x".repeat(8192),"nested":[1,2,3]}),
            ),
        ),
    ];
    let metadata:BTreeMap<String,ObjectRecord>=serde_json::from_value(json!({
        "fixture:root":{"local":{"name":"Root","parent":null,"enabled":true,"visible":true,"order":0},"effective":{"enabled":true,"visible":true},"version":3},
        "fixture:child":{"local":{"name":"Child","parent":"fixture:root","enabled":true,"visible":true,"order":1},"effective":{"enabled":true,"visible":true},"version":7},
        "fixture:empty":{"local":{"name":"Empty","parent":null,"enabled":true,"visible":true,"order":2},"effective":{"enabled":true,"visible":true},"version":0}
    })).unwrap();
    let source = ResidentComponents::open_typed(objects.clone(), components.clone(), Validator)
        .unwrap()
        .with_object_records(metadata.clone())
        .unwrap()
        .with_transforms3d()
        .unwrap()
        .with_spatial_index3d()
        .unwrap();
    (
        source,
        Saved {
            objects,
            components,
            metadata: Some(metadata),
            tick: 12,
        },
    )
}

#[test]
fn owned_restore_moves_component_payload_and_matches_borrowed_derived_state() {
    let (source, saved) = fixture();
    let definition = source.restore_definition();
    let before = source.typed_snapshot();
    let borrowed = definition
        .restore_candidate_observed(&saved, &BTreeSet::new(), &mut |_| {})
        .unwrap();
    let payload_key = key("fixture:child", "payload");
    let original_ptr = saved
        .components
        .iter()
        .find(|(k, _)| k == &payload_key)
        .unwrap()
        .1
        .value["text"]
        .as_str()
        .unwrap()
        .as_ptr();
    let mut stages = Vec::new();
    let owned = definition
        .restore_owned_candidate_observed(saved.owned(), &BTreeSet::new(), &mut |s| stages.push(s))
        .unwrap();
    assert_eq!(
        owned.records[&payload_key].value["text"]
            .as_str()
            .unwrap()
            .as_ptr(),
        original_ptr,
        "decoded payload must move into its final record"
    );
    assert_ne!(
        borrowed.records[&payload_key].value["text"]
            .as_str()
            .unwrap()
            .as_ptr(),
        original_ptr,
        "borrowed checkpoint remains independent"
    );
    assert_eq!(owned.typed_snapshot(), borrowed.typed_snapshot());
    assert_eq!(owned.objects(), borrowed.objects());
    assert_eq!(owned.object_metadata(), borrowed.object_metadata());
    assert_eq!(
        owned.transforms2d_snapshot(),
        borrowed.transforms2d_snapshot()
    );
    assert_eq!(
        owned.transforms3d_snapshot(),
        borrowed.transforms3d_snapshot()
    );
    assert_eq!(owned.bytes, borrowed.bytes);
    assert_eq!(owned.tick(), 12);
    assert_eq!(owned.schema_revision(), borrowed.schema_revision());
    for point in [[0., 0., 0.], [4., 4., 0.], [100., 50., 0.]] {
        let objects = |world: &ResidentComponents<Validator>| {
            world
                .spatial_index()
                .unwrap()
                .nearest(
                    point,
                    1000.,
                    crate::native_spatial::SpatialFilter::default(),
                    256,
                )
                .unwrap()
                .hits
                .into_iter()
                .map(|h| h.object)
                .collect::<Vec<_>>()
        };
        assert_eq!(objects(&owned), objects(&borrowed));
    }
    assert_eq!(stages[0], "restore-world-object-transfer");
    assert_eq!(source.typed_snapshot(), before);
    assert_eq!(source.tick(), 0);
    assert_ne!(owned.identity, source.identity);
    assert_ne!(owned.identity, borrowed.identity);
}

#[test]
fn owned_restore_preserves_schema_membership_and_metadata_failure_order() {
    let (source, saved) = fixture();
    let definition = source.restore_definition();
    let original = source.typed_snapshot();
    for mutation in [
        "id",
        "orphan",
        "duplicate-object",
        "duplicate-component",
        "schema-before-metadata",
        "metadata-flags",
        "metadata-version",
        "missing-parent",
        "missing-member",
        "large-value",
        "transform",
    ] {
        let mut c = saved.clone();
        match mutation {
            "id" => c.components[0].0.component = "invalid id".into(),
            "orphan" => c.components[0].0.object = "fixture:absent".into(),
            "duplicate-object" => c.objects.push(c.objects[0].clone()),
            "duplicate-component" => c.components.push(c.components[0].clone()),
            "schema-before-metadata" => {
                c.components[0].1.value["reject"] = json!(true);
                c.metadata
                    .as_mut()
                    .unwrap()
                    .get_mut("fixture:child")
                    .unwrap()
                    .version = u64::MAX;
            }
            "metadata-flags" => {
                c.metadata
                    .as_mut()
                    .unwrap()
                    .get_mut("fixture:child")
                    .unwrap()
                    .effective
                    .visible = false
            }
            "metadata-version" => {
                c.metadata
                    .as_mut()
                    .unwrap()
                    .get_mut("fixture:child")
                    .unwrap()
                    .version = u64::MAX
            }
            "missing-parent" => {
                c.metadata
                    .as_mut()
                    .unwrap()
                    .get_mut("fixture:child")
                    .unwrap()
                    .local
                    .parent = Some("fixture:absent".into())
            }
            "missing-member" => {
                c.metadata.as_mut().unwrap().remove("fixture:empty");
            }
            "large-value" => c.components[0].1.value = json!({"text":"x".repeat(MAX_VALUE_BYTES)}),
            "transform" => {
                c.components[0].1.value["position"]["x"] = json!(1e308);
                c.components[1].1.value["position"]["x"] = json!(1e308);
            }
            _ => unreachable!(),
        }
        let expected = definition
            .restore_candidate_observed(&c, &BTreeSet::new(), &mut |_| {})
            .unwrap_err();
        let actual = definition
            .restore_owned_candidate_observed(c.owned(), &BTreeSet::new(), &mut |_| {})
            .unwrap_err();
        assert_eq!(
            (actual.code, actual.key, actual.detail),
            (expected.code, expected.key, expected.detail),
            "{mutation}"
        );
        assert_eq!(source.typed_snapshot(), original);
        assert_eq!(source.tick(), 0);
    }
}

#[test]
fn owned_restore_keeps_complete_world_budget() {
    let source =
        ResidentComponents::open_typed(vec!["fixture:object".into()], vec![], Validator).unwrap();
    let definition = source.restore_definition();
    let value = json!({"text":"x".repeat(5000)});
    let charge = value_charge(&value).unwrap();
    let count = MAX_WORLD_BYTES / charge;
    let make = |n| Saved {
        objects: vec!["fixture:object".into()],
        components: (0..n)
            .map(|i| {
                (
                    key("fixture:object", &format!("record:{i}")),
                    data("fixture:record", value.clone()),
                )
            })
            .collect(),
        metadata: None,
        tick: 12,
    };
    let owned = definition
        .restore_owned_candidate_observed(make(count).owned(), &BTreeSet::new(), &mut |_| {})
        .unwrap();
    assert_eq!(owned.bytes, count * charge);
    drop(owned);
    let saved = make(count + 1);
    let expected = definition
        .restore_candidate_observed(&saved, &BTreeSet::new(), &mut |_| {})
        .unwrap_err();
    let actual = definition
        .restore_owned_candidate_observed(saved.owned(), &BTreeSet::new(), &mut |_| {})
        .unwrap_err();
    assert_eq!(actual.code, "SDK_WORLD_LIMIT");
    assert_eq!((actual.code, actual.key), (expected.code, expected.key));
    assert!(source.records.is_empty());
    assert_eq!(source.tick(), 0);
}
